// Diretor dos lembretes: liga o agendador ao personagem e ao contador de copos.
//
// Fluxo de um lembrete:
//   1. o agendador diz que venceu → o personagem para, vira para você e acena;
//   2. o balão aparece com o texto (variáveis preenchidas a cada quadro, então mudar
//      o nome nas configurações muda a frase na hora) e os botões;
//   3. você clica → a resposta é registrada (água vai para o contador) e ele reage
//      (bebe e comemora, fica triste, alonga...);
//   4. sem resposta em 3 min → "ignorado", soneca e o balão some.
//
// Água (marco 4): depois do aceno, ele lança a teia no seu cursor e puxa o ponteiro
// até o botão "Sim" (se permitido). Quem clica é você.
//
// O app NUNCA clica sozinho: só o seu clique confirma.

import { frontendLog, getStats, type PointV, recordWater, saveSchedule } from "../bridge";
import type { Config, Stats, WaterAnswer } from "../config/types";
import type { AnimState } from "../character/animator";
import type { BubbleButton, BubbleData } from "../renderer/frame";
import {
  dayKey, dueReminder, markDailyDone, markShown, newSchedState, type ReminderId, rules, type SchedState, snooze,
} from "./scheduler";
import { clockText, fillTemplate } from "./template";

export const ANSWER_TIMEOUT_MS = 3 * 60_000;
const SUMMARY_MS = 12_000;
/** Lembretes só aparecem se você mexeu no computador nos últimos 2 min. */
const USER_PRESENT_S = 120;

export interface ScriptStep {
  anim: AnimState;
  seconds: number;
  cup?: boolean;
}

/** O que o diretor precisa do personagem. */
export interface PetHooks {
  /** Pode parar para mostrar um lembrete agora? (no chão, sem pouso em andamento) */
  canInterrupt(): boolean;
  /** Para de andar e fica de frente; acorda se estiver dormindo pela bandeja. */
  beginInteraction(): void;
  /** Toca uma sequência de animações e depois volta ao normal. */
  play(steps: ScriptStep[]): void;
  /** Encerra a interação (volta a passear). */
  endInteraction(): void;
  /** Segundos sem mouse/teclado (última leitura). */
  userIdleSeconds(): number;
  /** Teia no cursor → puxa até o alvo (ou só aponta). */
  webPull(target: PointV): Promise<string>;
}

/** Tempo do aceno antes de lançar a teia (ms). */
export const WAVE_BEFORE_WEB_MS = 1300;

type ButtonId = "sim" | "depois" | "ok" | "feito" | "bora";

interface Active {
  id: ReminderId | "resumo" | "fala";
  key: string;
  shownAt: number;
  /** Fala da IA (só em "fala"). */
  text?: string;
  /** Some sozinha, sem botão (comentário depois de beber: não pede outra confirmação). */
  auto?: boolean;
}

/** Tempo da animação de beber + comemorar (ms): o comentário da IA aparece depois. */
const DRINK_SHOW_MS = 6600;

const B = (id: ButtonId, label: string, primary = false): BubbleButton => ({ id, label, primary });

const FIXED_TEXT: Record<Exclude<ReminderId, "agua" | "almoco">, string> = {
  olhos: "Descansa a vista, {nome}: olha para algo bem longe por 20 segundos.",
  alongar: "Hora de alongar, {nome}! Levanta um pouquinho.",
  postura: "Postura, {nome}! Costas retas, ombros relaxados.",
  dormir: "Já são {hora}, {nome}. Que tal ir dormir?",
};

const BUTTONS: Record<ReminderId | "resumo" | "fala", BubbleButton[]> = {
  fala: [B("ok", "Ok", true)],
  agua: [B("sim", "Sim", true), B("depois", "Depois")],
  almoco: [B("bora", "Bora!", true), B("depois", "Depois")],
  olhos: [B("feito", "Feito", true)],
  alongar: [B("feito", "Feito", true), B("depois", "Depois")],
  postura: [B("ok", "Ok", true)],
  dormir: [B("ok", "Ok", true), B("depois", "Depois")],
  resumo: [B("ok", "Ok", true)],
};

export class ReminderDirector {
  private sched: SchedState;
  private stats: Stats;
  private active: Active | null = null;
  private seq = 0;
  private today: string;
  /** Centro do botão "Sim" do balão aberto (v), informado pela janela que o desenha. */
  private pullTarget: { key: string; p: PointV } | null = null;
  /** IA (opcional): comentário curto depois de beber água. `null` = sem comentário. */
  private aiComment: (() => Promise<string | null>) | null = null;

  constructor(
    private readonly pet: PetHooks,
    private config: Config,
    stats: Stats,
    private readonly clock: () => Date = () => new Date(),
  ) {
    const now = this.clock();
    this.today = dayKey(now);
    this.stats = stats;
    this.sched = newSchedState(now.getTime());
    this.sched.agenda = { ...(stats.agenda as SchedState["agenda"]) };
    this.sched.diarios = { ...(stats.diarios as SchedState["diarios"]) };
    this.sched.silencioAte = stats.silencioAte;
    // Base dos intervalos salva: reiniciar o app não zera a contagem (antes, cada
    // reinício empurrava o primeiro lembrete de água mais 1 hora para frente).
    let fresh = false;
    for (const [id, rule] of Object.entries(rules(config))) {
      const key = id as ReminderId;
      if (rule.kind === "interval" && this.sched.agenda[key] === undefined) {
        this.sched.agenda[key] = now.getTime();
        fresh = true;
      }
    }
    if (fresh) this.persistSchedule();
  }

  /** Bandeja: mostra um lembrete agora (para testar ou lembrar na hora). */
  remindNow(id: ReminderId): void {
    if (this.active) this.close();
    this.show(id);
  }

  /** Liga o comentário da IA depois de beber água (só é chamado com a IA ligada). */
  setAiComment(fn: (() => Promise<string | null>) | null): void {
    this.aiComment = fn;
  }

  /**
   * O Teia fala um texto (resposta da IA) num balão com "Ok". Não passa por cima de
   * um lembrete aberto. Devolve se mostrou.
   */
  say(text: string, auto = false): boolean {
    const clean = text.trim().slice(0, 300);
    if (!clean) return false;
    if (this.active && this.active.id !== "fala" && this.active.id !== "resumo") return false;
    this.pet.beginInteraction();
    this.active = { id: "fala", key: `f${++this.seq}`, shownAt: this.clock().getTime(), text: clean, auto };
    this.pet.play([{ anim: "wave", seconds: 1.2 }, { anim: "idle", seconds: 600 }]);
    return true;
  }

  /** Depois de beber: se a IA estiver ligada, pede um comentário e mostra ao fim da animação. */
  private commentAfterDrink(): void {
    const fn = this.aiComment;
    if (!fn || !this.config.ia.ativa) return;
    const started = this.clock().getTime();
    void fn()
      .then((text) => {
        if (!text) return;
        const wait = Math.max(0, DRINK_SHOW_MS - (this.clock().getTime() - started));
        setTimeout(() => this.say(text, true), wait);
      })
      .catch(() => {});
  }

  setConfig(c: Config): void {
    this.config = c;
  }

  setStats(s: Stats): void {
    this.stats = s;
    this.sched.silencioAte = s.silencioAte;
  }

  get cupsToday(): number {
    return this.stats.dias[this.today]?.copos ?? 0;
  }

  /** Chamado ~1 vez por segundo pelo controlador. */
  tick(): void {
    const now = this.clock();
    const t = now.getTime();

    // Virou o dia: zera o contador mostrado na bandeja.
    const day = dayKey(now);
    if (day !== this.today) {
      this.today = day;
      void getStats(day).then((s) => this.setStats(s)).catch(() => {});
    }

    if (this.active) {
      const limit =
        this.active.id === "resumo"
          ? SUMMARY_MS
          : this.active.id === "fala"
            ? this.active.auto
              ? Math.min(12_000, 4_000 + (this.active.text?.length ?? 0) * 50)
              : Math.min(20_000, 8_000 + (this.active.text?.length ?? 0) * 60)
            : ANSWER_TIMEOUT_MS;
      if (t - this.active.shownAt > limit) this.timeout();
      return;
    }

    if (this.pet.userIdleSeconds() > USER_PRESENT_S) return; // você não está aí
    if (!this.pet.canInterrupt()) return;
    const id = dueReminder(now, this.config, this.sched);
    if (id) this.show(id);
  }

  /** Bandeja → "Beber água agora": conta um copo e ele bebe junto. */
  drinkNow(): void {
    this.close();
    markShown(this.sched, "agua", this.clock().getTime()); // reinicia o intervalo da água
    this.persistSchedule();
    this.record("agora");
    this.pet.beginInteraction();
    this.pet.play([
      { anim: "drink", seconds: 4, cup: true },
      { anim: "celebrate", seconds: 2.6 },
    ]);
    this.commentAfterDrink();
  }

  /** Bandeja → "Resumo do dia". */
  summary(): void {
    this.close();
    this.pet.beginInteraction();
    this.active = { id: "resumo", key: `r${++this.seq}`, shownAt: this.clock().getTime() };
    this.pet.play([{ anim: "wave", seconds: 1.8 }, { anim: "idle", seconds: 600 }]);
  }

  /** Balão atual, com o texto preenchido agora (nome, copos e hora sempre atuais). */
  bubble(): BubbleData | null {
    if (!this.active) return null;
    const { id, key } = this.active;
    // A fala da IA vai como veio (sem trocar {variáveis}).
    const buttons = this.active.auto ? [] : BUTTONS[id];
    return { key, text: id === "fala" ? (this.active.text ?? "") : this.text(id), buttons };
  }

  /** A janela que desenha o balão informa onde ficou o botão "Sim". */
  setPullTarget(key: string, p: PointV): void {
    this.pullTarget = { key, p };
  }

  /** Clique num botão do balão (`key` evita responder a um balão que já fechou). */
  answer(key: string, button: string): void {
    const a = this.active;
    if (!a || a.key !== key) return;
    const now = this.clock();
    const t = now.getTime();
    this.active = null;

    switch (a.id) {
      case "agua":
        if (button === "sim") {
          this.record("sim");
          this.pet.play([{ anim: "drink", seconds: 4, cup: true }, { anim: "celebrate", seconds: 2.6 }]);
          this.commentAfterDrink();
        } else {
          this.record("depois");
          snooze(this.sched, "agua", t, this.config.agua.sonecaMin);
          this.pet.play([{ anim: "sad", seconds: 1.6 }]);
        }
        break;
      case "almoco":
      case "dormir":
        if (button === "depois") {
          snooze(this.sched, a.id, t, 15);
          this.pet.play([{ anim: "sad", seconds: 1.2 }]);
        } else {
          markDailyDone(this.sched, a.id, now);
          this.pet.play([{ anim: a.id === "almoco" ? "celebrate" : "wave", seconds: 1.5 }]);
        }
        break;
      case "alongar":
        if (button === "depois") {
          snooze(this.sched, "alongar", t, 10);
          this.pet.play([{ anim: "sad", seconds: 1.2 }]);
        } else {
          this.pet.play([{ anim: "stretch", seconds: 5.2 }]);
        }
        break;
      default:
        this.pet.play([{ anim: "wave", seconds: 0.8 }]);
    }
    this.persistSchedule();
  }

  private show(id: ReminderId): void {
    const t = this.clock().getTime();
    markShown(this.sched, id, t);
    this.persistSchedule();
    const key = `${id}-${++this.seq}`;
    this.active = { id, key, shownAt: t };
    this.pet.beginInteraction();
    if (id === "agua") {
      // Acena e depois lança a teia no cursor (marco 4).
      this.pet.play([{ anim: "wave", seconds: WAVE_BEFORE_WEB_MS / 1000 }]);
      setTimeout(() => void this.startWeb(key), WAVE_BEFORE_WEB_MS);
    } else {
      // Acena para chamar a atenção e fica olhando para você até a resposta.
      this.pet.play([{ anim: "wave", seconds: 2.4 }, { anim: "idle", seconds: ANSWER_TIMEOUT_MS / 1000 }]);
    }
  }

  /** Espera a posição do botão "Sim" (até 2 s) e lança a teia. */
  private async startWeb(key: string): Promise<void> {
    for (let i = 0; i < 20 && this.active?.key === key && this.pullTarget?.key !== key; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (this.active?.key !== key || this.pullTarget?.key !== key) return;
    const outcome = await this.pet.webPull(this.pullTarget.p);
    void frontendLog("info", `teia: ${outcome}`);
  }

  private timeout(): void {
    const a = this.active!;
    const t = this.clock().getTime();
    this.active = null;
    if (a.id === "agua") {
      this.record("ignorado");
      snooze(this.sched, "agua", t, this.config.agua.sonecaMin);
    } else if (a.id === "almoco" || a.id === "dormir") {
      snooze(this.sched, a.id, t, 15);
    }
    this.persistSchedule();
    this.pet.endInteraction();
  }

  /** Fecha o balão aberto sem resposta (usado por ações da bandeja). */
  private close(): void {
    if (this.active && this.active.id !== "resumo" && this.active.id !== "fala") {
      // Lembrete interrompido pela bandeja: volta a valer daqui a pouco.
      if (this.active.id !== "agua") snooze(this.sched, this.active.id, this.clock().getTime(), 5);
    }
    this.active = null;
  }

  private text(id: ReminderId | "resumo"): string {
    const now = this.clock();
    const vars = { nome: this.config.usuario.nome, copos: this.cupsToday, meta: this.config.agua.metaCopos, hora: clockText(now) };
    switch (id) {
      case "agua":
        return fillTemplate(this.config.agua.mensagem, vars);
      case "almoco":
        return fillTemplate(this.config.almoco.mensagem, vars);
      case "resumo": {
        const last = [...(this.stats.dias[this.today]?.respostas ?? [])].reverse().find((r) => r.resposta === "sim" || r.resposta === "agora");
        const tail = last ? ` O último foi às ${clockText(new Date(last.ts))}.` : "";
        return fillTemplate(`Hoje: {copos} de {meta} copos de água, {nome}.${tail}`, vars);
      }
      default:
        return fillTemplate(FIXED_TEXT[id], vars);
    }
  }

  private record(resposta: WaterAnswer): void {
    const now = this.clock();
    // Atualiza na hora (otimista) e confirma com o que o Rust gravou.
    const day = dayKey(now);
    const d = (this.stats.dias[day] ??= { copos: 0, respostas: [] });
    if (resposta === "sim" || resposta === "agora") d.copos++;
    d.respostas.push({ ts: now.getTime(), resposta });
    void recordWater(day, now.getTime(), resposta).then((s) => this.setStats(s)).catch(() => {});
  }

  private persistSchedule(): void {
    void saveSchedule(this.sched.agenda, this.sched.diarios).catch(() => {});
  }
}
