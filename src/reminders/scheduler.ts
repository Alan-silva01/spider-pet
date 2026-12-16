// Agendador de lembretes (funções puras, testadas com relógio simulado).
//
// Dois tipos:
// - de INTERVALO (água, olhos 20-20-20, alongar, postura): disparam quando passou
//   o intervalo desde o último disparo, dentro da janela de horário e dos dias ativos;
// - DIÁRIOS (almoço, hora de dormir): disparam uma vez por dia, a partir da hora
//   marcada, por até 2 h (se o app abrir às 18h, não lembra do almoço).
//
// Regras gerais: nada nos primeiros 90 s do app; "Me deixa em paz" bloqueia tudo; soneca bloqueia só aquele lembrete;
// entre dois lembretes quaisquer há pelo menos 2 min; um de cada vez, por prioridade.

import type { Config } from "../config/types";

export type ReminderId = "agua" | "almoco" | "olhos" | "alongar" | "postura" | "dormir";

/** Ordem de prioridade quando vários vencem juntos. */
export const PRIORITY: ReminderId[] = ["almoco", "dormir", "agua", "alongar", "olhos", "postura"];

export const MIN_GAP_MS = 2 * 60_000;
export const DAILY_WINDOW_MS = 2 * 60 * 60_000;
export const EYES_INTERVAL_MIN = 20;
/** Logo depois de abrir o app, espera um pouco antes do primeiro lembrete. */
export const STARTUP_GRACE_MS = 90_000;

export interface SchedState {
  /** Último disparo de cada lembrete de intervalo (ms). */
  agenda: Partial<Record<ReminderId, number>>;
  /** Data local em que cada lembrete diário foi concluído. */
  diarios: Partial<Record<ReminderId, string>>;
  /** Soneca: não disparar antes de (ms). */
  soneca: Partial<Record<ReminderId, number>>;
  /** "Me deixa em paz" até (ms). */
  silencioAte: number | null;
  /** Último lembrete mostrado, qualquer um (ms). */
  ultimo: number | null;
  /** Quando o app começou (base dos intervalos na primeira vez). */
  inicio: number;
}

export function newSchedState(now: number): SchedState {
  return { agenda: {}, diarios: {}, soneca: {}, silencioAte: null, ultimo: null, inicio: now };
}

/** Data local "AAAA-MM-DD". */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "HH:MM" → minutos desde 00:00. */
export function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/**
 * Está dentro da janela de horário e num dia ativo?
 * Se `fim` < `inicio`, a janela atravessa a meia-noite (ex.: 22:00 às 02:00).
 */
export function inWindow(d: Date, inicio: string, fim: string, dias: number[]): boolean {
  const now = d.getHours() * 60 + d.getMinutes();
  const a = minutesOf(inicio);
  const b = minutesOf(fim);
  if (a === b) return dias.includes(d.getDay()); // janela de 24 h
  if (a < b) return dias.includes(d.getDay()) && now >= a && now < b;
  // Atravessa a meia-noite: depois da meia-noite conta como o dia anterior.
  if (now >= a) return dias.includes(d.getDay());
  if (now < b) return dias.includes((d.getDay() + 6) % 7);
  return false;
}

interface IntervalRule {
  kind: "interval";
  on: boolean;
  minutes: number;
  window: [string, string, number[]];
}
interface DailyRule {
  kind: "daily";
  on: boolean;
  at: string;
  dias: number[];
}

export function rules(cfg: Config): Record<ReminderId, IntervalRule | DailyRule> {
  const p = cfg.pausas;
  const pw: [string, string, number[]] = [p.inicio, p.fim, p.dias];
  return {
    agua: { kind: "interval", on: cfg.agua.ativo, minutes: cfg.agua.intervaloMin, window: [cfg.agua.inicio, cfg.agua.fim, cfg.agua.dias] },
    olhos: { kind: "interval", on: p.olhos2020, minutes: EYES_INTERVAL_MIN, window: pw },
    alongar: { kind: "interval", on: p.alongarMin > 0, minutes: p.alongarMin, window: pw },
    postura: { kind: "interval", on: p.postura, minutes: p.posturaMin, window: pw },
    almoco: { kind: "daily", on: cfg.almoco.ativo, at: cfg.almoco.hora, dias: cfg.almoco.dias },
    dormir: { kind: "daily", on: p.dormir, at: p.horaDormir, dias: [0, 1, 2, 3, 4, 5, 6] },
  };
}

/** Qual lembrete deve aparecer agora (ou `null`). */
export function dueReminder(now: Date, cfg: Config, st: SchedState): ReminderId | null {
  const t = now.getTime();
  if (t - st.inicio < STARTUP_GRACE_MS) return null;
  if (st.silencioAte !== null && t < st.silencioAte) return null;
  if (st.ultimo !== null && t - st.ultimo < MIN_GAP_MS) return null;

  const all = rules(cfg);
  for (const id of PRIORITY) {
    const r = all[id];
    if (!r.on) continue;
    const snoozed = st.soneca[id];
    if (snoozed !== undefined && t < snoozed) continue;

    if (r.kind === "interval") {
      if (!inWindow(now, ...r.window)) continue;
      const base = st.agenda[id] ?? st.inicio;
      // Soneca vencida: dispara já, mesmo que o intervalo não tenha passado de novo.
      const snoozeDone = snoozed !== undefined && t >= snoozed;
      if (snoozeDone || t - base >= r.minutes * 60_000) return id;
    } else {
      if (!r.dias.includes(now.getDay())) continue;
      if (st.diarios[id] === dayKey(now)) continue;
      const at = new Date(now);
      at.setHours(Math.floor(minutesOf(r.at) / 60), minutesOf(r.at) % 60, 0, 0);
      const since = t - at.getTime();
      if (since >= 0 && since < DAILY_WINDOW_MS) return id;
    }
  }
  return null;
}

/** O lembrete apareceu na tela. */
export function markShown(st: SchedState, id: ReminderId, now: number): void {
  st.ultimo = now;
  delete st.soneca[id];
  if (id !== "almoco" && id !== "dormir") st.agenda[id] = now;
}

/** Lembrete diário concluído hoje. */
export function markDailyDone(st: SchedState, id: ReminderId, now: Date): void {
  st.diarios[id] = dayKey(now);
}

export function snooze(st: SchedState, id: ReminderId, now: number, minutes: number): void {
  st.soneca[id] = now + minutes * 60_000;
}
