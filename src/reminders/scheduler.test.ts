import { describe, expect, it } from "vitest";
import type { Config } from "../config/types";
import { dayKey, dueReminder, inWindow, markDailyDone, markShown, newSchedState, snooze } from "./scheduler";
import { fillTemplate } from "./template";

// Config mínima para o agendador (só os campos que ele lê).
function cfg(over: Partial<{ agua: Partial<Config["agua"]>; almoco: Partial<Config["almoco"]>; pausas: Partial<Config["pausas"]> }> = {}): Config {
  const all = [0, 1, 2, 3, 4, 5, 6];
  return {
    agua: { ativo: true, intervaloMin: 60, metaCopos: 8, inicio: "08:00", fim: "20:00", puxarCursor: true, mensagem: "", dias: all, sonecaMin: 15, ...over.agua },
    almoco: { ativo: false, hora: "12:00", mensagem: "", dias: all, ...over.almoco },
    pausas: {
      olhos2020: false, alongarMin: 0, postura: false, posturaMin: 45, inicio: "08:00", fim: "20:00", dias: all,
      dormir: false, horaDormir: "23:00", ...over.pausas,
    },
  } as Config;
}

/** Quarta-feira, 16/12/2026, no horário local. */
const at = (h: number, m = 0) => new Date(2026, 11, 16, h, m, 0, 0);
const MIN = 60_000;

describe("janela de horário", () => {
  it("normal e atravessando a meia-noite", () => {
    expect(inWindow(at(9), "08:00", "20:00", [3])).toBe(true);
    expect(inWindow(at(20), "08:00", "20:00", [3])).toBe(false);
    expect(inWindow(at(9), "08:00", "20:00", [1])).toBe(false); // quarta não está nos dias
    expect(inWindow(at(23), "22:00", "02:00", [3])).toBe(true);
    // 01:00 de quinta pertence à janela que começou na quarta.
    expect(inWindow(new Date(2026, 11, 17, 1), "22:00", "02:00", [3])).toBe(true);
    expect(inWindow(new Date(2026, 11, 17, 1), "22:00", "02:00", [4])).toBe(false);
  });
});

describe("água (intervalo)", () => {
  it("não dispara antes do intervalo nem nos primeiros 90 s", () => {
    const st = newSchedState(at(9).getTime());
    expect(dueReminder(at(9, 1), cfg(), st)).toBeNull();
    expect(dueReminder(at(9, 59), cfg(), st)).toBeNull();
    expect(dueReminder(at(10, 0), cfg(), st)).toBe("agua");
  });

  it("depois de mostrar, espera o intervalo de novo", () => {
    const st = newSchedState(at(9).getTime());
    markShown(st, "agua", at(10).getTime());
    expect(dueReminder(at(10, 30), cfg(), st)).toBeNull();
    expect(dueReminder(at(11), cfg(), st)).toBe("agua");
  });

  it("soneca: não dispara antes, dispara assim que vence", () => {
    const st = newSchedState(at(9).getTime());
    markShown(st, "agua", at(10).getTime());
    snooze(st, "agua", at(10).getTime(), 15);
    expect(dueReminder(at(10, 14), cfg(), st)).toBeNull();
    expect(dueReminder(at(10, 15), cfg(), st)).toBe("agua");
  });

  it("fora da janela de horário não dispara", () => {
    const st = newSchedState(at(19).getTime());
    expect(dueReminder(at(21), cfg(), st)).toBeNull();
  });

  it("'me deixa em paz' bloqueia tudo até o fim", () => {
    const st = newSchedState(at(9).getTime());
    st.silencioAte = at(10, 30).getTime();
    expect(dueReminder(at(10, 10), cfg(), st)).toBeNull();
    expect(dueReminder(at(10, 31), cfg(), st)).toBe("agua");
  });

  it("desligado não dispara", () => {
    const st = newSchedState(at(9).getTime());
    expect(dueReminder(at(12), cfg({ agua: { ativo: false } }), st)).toBeNull();
  });
});

describe("almoço (diário)", () => {
  const c = cfg({ almoco: { ativo: true }, agua: { ativo: false } });

  it("dispara a partir da hora, uma vez por dia", () => {
    const st = newSchedState(at(8).getTime());
    expect(dueReminder(at(11, 59), c, st)).toBeNull();
    expect(dueReminder(at(12, 0), c, st)).toBe("almoco");
    markShown(st, "almoco", at(12).getTime());
    markDailyDone(st, "almoco", at(12));
    expect(dueReminder(at(12, 30), c, st)).toBeNull();
    // No dia seguinte, de novo.
    expect(dueReminder(new Date(2026, 11, 17, 12, 5), c, st)).toBe("almoco");
  });

  it("não lembra do almoço se o app abriu muito depois", () => {
    const st = newSchedState(at(15).getTime());
    expect(dueReminder(at(15, 5), c, st)).toBeNull();
  });

  it("fim de semana fora dos dias padrão", () => {
    const st = newSchedState(at(8).getTime());
    const sabado = new Date(2026, 11, 19, 12, 10);
    expect(dueReminder(sabado, cfg({ almoco: { ativo: true, dias: [1, 2, 3, 4, 5] }, agua: { ativo: false } }), st)).toBeNull();
  });
});

describe("prioridade e intervalo mínimo", () => {
  it("almoço ganha da água; o seguinte espera 2 min", () => {
    const c = cfg({ almoco: { ativo: true } });
    const st = newSchedState(at(10).getTime());
    expect(dueReminder(at(12), c, st)).toBe("almoco");
    markShown(st, "almoco", at(12).getTime());
    markDailyDone(st, "almoco", at(12));
    expect(dueReminder(at(12, 1), c, st)).toBeNull();
    expect(dueReminder(at(12, 2), c, st)).toBe("agua");
  });

  it("20-20-20 a cada 20 min dentro da janela das pausas", () => {
    const c = cfg({ agua: { ativo: false }, pausas: { olhos2020: true } });
    const st = newSchedState(at(9).getTime());
    expect(dueReminder(at(9, 19), c, st)).toBeNull();
    expect(dueReminder(at(9, 20), c, st)).toBe("olhos");
  });
});

describe("modelos de texto", () => {
  it("troca as variáveis e mantém as desconhecidas", () => {
    expect(fillTemplate("Bebeu água, {nome}? {copos}/{meta} às {hora} {x}", { nome: "Alan", copos: 3, meta: 8, hora: "14:05" }))
      .toBe("Bebeu água, Alan? 3/8 às 14:05 {x}");
  });

  it("data local no formato do arquivo", () => {
    expect(dayKey(at(9))).toBe("2026-12-16");
    expect(MIN).toBe(60_000);
  });
});
