import { beforeEach, describe, expect, it, vi } from "vitest";

// Ponte falsa: grava o que seria enviado ao Rust.
const calls: { record: [string, number, string][] } = { record: [] };
vi.mock("../bridge", () => ({
  recordWater: (day: string, ts: number, r: string) => {
    calls.record.push([day, ts, r]);
    return Promise.reject(new Error("sem Rust no teste"));
  },
  saveSchedule: () => Promise.resolve(),
  frontendLog: () => Promise.resolve(),
  getStats: () => Promise.reject(new Error("sem Rust no teste")),
}));

import type { Config, Stats } from "../config/types";
import { ANSWER_TIMEOUT_MS, type PetHooks, ReminderDirector, type ScriptStep } from "./director";

const all = [0, 1, 2, 3, 4, 5, 6];
const config = {
  usuario: { nome: "Alan", idioma: "pt-BR" },
  agua: { ativo: true, intervaloMin: 60, metaCopos: 8, inicio: "08:00", fim: "20:00", puxarCursor: true, mensagem: "Bebeu água, {nome}? ({copos}/{meta})", dias: all, sonecaMin: 15 },
  almoco: { ativo: false, hora: "12:00", mensagem: "Almoço!", dias: all },
  pausas: { olhos2020: false, alongarMin: 0, postura: false, posturaMin: 45, inicio: "08:00", fim: "20:00", dias: all, dormir: false, horaDormir: "23:00" },
  ia: { ativa: false },
} as unknown as Config;

function setup() {
  let now = new Date(2026, 11, 16, 9, 0, 0).getTime();
  const played: ScriptStep[][] = [];
  const hooks: PetHooks = {
    canInterrupt: () => true,
    beginInteraction: () => {},
    play: (s) => played.push(s),
    endInteraction: () => played.push([]),
    userIdleSeconds: () => 0,
    webPull: () => Promise.resolve("skipped"),
  };
  const stats: Stats = { dias: {}, agenda: {}, diarios: {}, silencioAte: null };
  const d = new ReminderDirector(hooks, config, stats, () => new Date(now));
  return { d, played, advance: (ms: number) => (now += ms) };
}

beforeEach(() => {
  calls.record = [];
});

describe("diretor de lembretes", () => {
  it("mostra a água no horário, com nome e copos no texto", () => {
    const { d, advance } = setup();
    d.tick();
    expect(d.bubble()).toBeNull();
    advance(60 * 60_000);
    d.tick();
    expect(d.bubble()?.text).toBe("Bebeu água, Alan? (0/8)");
    expect(d.bubble()?.buttons.map((b) => b.label)).toEqual(["Sim", "Depois"]);
  });

  it("mudar o nome na config muda a frase na hora", () => {
    const { d, advance } = setup();
    advance(60 * 60_000);
    d.tick();
    d.setConfig({ ...config, usuario: { nome: "Bia", idioma: "pt-BR" } });
    expect(d.bubble()?.text).toContain("Bia");
  });

  it("Sim conta um copo e ele bebe com o copo na mão", () => {
    const { d, played, advance } = setup();
    advance(60 * 60_000);
    d.tick();
    d.answer(d.bubble()!.key, "sim");
    expect(d.bubble()).toBeNull();
    expect(d.cupsToday).toBe(1);
    expect(calls.record[0][2]).toBe("sim");
    expect(played.at(-1)?.[0]).toMatchObject({ anim: "drink", cup: true });
  });

  it("Depois não conta copo e adia pela soneca", () => {
    const { d, advance } = setup();
    advance(60 * 60_000);
    d.tick();
    d.answer(d.bubble()!.key, "depois");
    expect(d.cupsToday).toBe(0);
    advance(14 * 60_000);
    d.tick();
    expect(d.bubble()).toBeNull();
    advance(60_000);
    d.tick();
    expect(d.bubble()).not.toBeNull();
  });

  it("sem resposta em 3 min fecha como 'ignorado'", () => {
    const { d, played, advance } = setup();
    advance(60 * 60_000);
    d.tick();
    advance(ANSWER_TIMEOUT_MS + 1000);
    d.tick();
    expect(d.bubble()).toBeNull();
    expect(calls.record[0][2]).toBe("ignorado");
    expect(played.at(-1)).toEqual([]); // endInteraction
  });

  it("resposta a um balão velho é ignorada", () => {
    const { d, advance } = setup();
    advance(60 * 60_000);
    d.tick();
    d.answer("chave-velha", "sim");
    expect(d.cupsToday).toBe(0);
    expect(d.bubble()).not.toBeNull();
  });

  it("'Beber água agora' conta copo e reinicia o intervalo", () => {
    const { d, advance } = setup();
    advance(50 * 60_000);
    d.drinkNow();
    expect(d.cupsToday).toBe(1);
    advance(20 * 60_000); // 70 min desde o início, mas só 20 desde o copo
    d.tick();
    expect(d.bubble()).toBeNull();
  });

  it("resumo do dia mostra os copos", () => {
    const { d } = setup();
    d.drinkNow();
    d.summary();
    expect(d.bubble()?.text).toMatch(/^Hoje: 1 de 8 copos de água, Alan\. O último foi às 09:00\./);
  });
});

describe("IA opcional (marco 8)", () => {
  it("a fala da IA aparece num balão com Ok, sem trocar {variáveis}, e some sozinha", () => {
    const { d, advance } = setup();
    expect(d.say("Que tal uma salada, {nome}?")).toBe(true);
    expect(d.bubble()?.text).toBe("Que tal uma salada, {nome}?");
    expect(d.bubble()?.buttons.map((b) => b.label)).toEqual(["Ok"]);
    advance(21_000);
    d.tick();
    expect(d.bubble()).toBeNull();
  });

  it("não passa por cima de um lembrete aberto", () => {
    const { d, advance } = setup();
    advance(60 * 60_000);
    d.tick();
    expect(d.say("oi")).toBe(false);
    expect(d.bubble()?.buttons.map((b) => b.label)).toEqual(["Sim", "Depois"]);
  });

  it("comenta depois de beber só com a IA ligada", async () => {
    vi.useFakeTimers();
    try {
      const { d, advance: advanceClock } = setup();
      const ask = vi.fn(() => Promise.resolve("Mandou bem!"));
      d.setAiComment(ask);
      d.drinkNow();
      expect(ask).not.toHaveBeenCalled(); // IA desligada (padrão)

      d.setConfig({ ...config, ia: { ativa: true } } as unknown as Config);
      d.drinkNow();
      expect(ask).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(7000);
      expect(d.bubble()?.text).toBe("Mandou bem!");
      // Depois de beber não pede outra confirmação: sem botão, e some sozinho.
      expect(d.bubble()?.buttons).toEqual([]);
      advanceClock(13_000);
      d.tick();
      expect(d.bubble()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
