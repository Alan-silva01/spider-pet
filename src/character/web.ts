// Teia até o cursor (marco 4): lançar → grudar → puxar (ou só apontar) → soltar.
//
// Modos:
// - "pull": a teia gruda no cursor REAL e o Rust puxa o ponteiro até o botão
//   (src-tauri/src/cursor_pull.rs). A ponta da teia segue o ponteiro de verdade.
// - "point": quando não pode puxar (opção desligada, sem permissão de Acessibilidade,
//   você digitando), a teia só vai até perto do botão, sem mexer no mouse.
//
// Esta classe é pura (sem Tauri): o controlador passa a posição do cursor e o
// resultado da puxada. Isso permite testar as fases sem abrir janelas.

import { throwWindup } from "./clips";
import { aimFor, type Aim } from "./pose";
import type { WebLine } from "../renderer/frame";

export type WebMode = "pull" | "point";
/** windup = preparando o arremesso (a teia ainda não saiu da mão). */
export type WebPhase = "windup" | "shoot" | "hold" | "release" | "over";
export type WebOutcome = "done" | "cancelled" | "point" | "error" | "timeout";

export interface P {
  x: number;
  y: number;
}

export const SHOOT_S = 0.28;
export const RELEASE_S = 0.22;
export const POINT_HOLD_S = 0.8;
export const PULL_TIMEOUT_S = 3;

const easeOut = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

export class WebAction {
  phase: WebPhase;
  t = 0;
  outcome: WebOutcome | null = null;
  /** O controlador deve chamar `pull_cursor` (uma vez) quando isto virar true. */
  wantsPullStart = false;
  private end: P;
  private releaseFrom: P | null = null;

  constructor(
    public mode: WebMode,
    /** Centro do botão "Sim" (v). */
    readonly target: P,
    /** Posição do cursor (atualizada a cada quadro no modo "pull"). */
    public cursor: P,
    /** Tempo do arremesso até a mão soltar (s). */
    readonly windup = throwWindup(),
  ) {
    this.end = mode === "pull" ? cursor : target;
    this.phase = windup > 0 ? "windup" : "shoot";
  }

  /** Resultado da puxada vindo do Rust. */
  pullFinished(status: "done" | "cancelled" | "error"): void {
    if (this.phase !== "hold" || this.mode !== "pull") return;
    this.outcome = status;
    this.startRelease();
  }

  /** Não deu para puxar (Rust recusou): vira modo "apontar". */
  fallbackToPoint(): void {
    this.mode = "point";
    this.t = 0;
    this.outcome = "point";
  }

  /** Interrompe (ex.: você respondeu no meio). */
  abort(): void {
    if (this.phase === "release" || this.phase === "over") return;
    this.outcome ??= "cancelled";
    if (this.phase === "windup") {
      this.phase = "over"; // a teia nem saiu
      return;
    }
    this.startRelease();
  }

  update(dt: number): void {
    this.t += dt;
    if (this.mode === "pull" && this.phase !== "release") this.end = this.cursor;
    else if (this.phase !== "release") this.end = this.target;

    switch (this.phase) {
      case "windup":
        if (this.t >= this.windup) {
          this.phase = "shoot";
          this.t = 0;
        }
        break;
      case "shoot":
        if (this.t >= SHOOT_S) {
          this.phase = "hold";
          this.t = 0;
          if (this.mode === "pull") this.wantsPullStart = true;
        }
        break;
      case "hold":
        if (this.mode === "point" && this.t >= POINT_HOLD_S) {
          this.outcome ??= "point";
          this.startRelease();
        } else if (this.mode === "pull" && this.t >= PULL_TIMEOUT_S) {
          this.outcome = "timeout";
          this.startRelease();
        }
        break;
      case "release":
        if (this.t >= RELEASE_S) this.phase = "over";
        break;
    }
  }

  /** Estado de animação do personagem. */
  get anim(): "web_shoot" | "pull" | "idle" {
    if (this.phase === "hold" && this.mode === "pull") return "pull";
    if (this.phase === "over") return "idle";
    return "web_shoot";
  }

  /** Mira e fio, dado o pé do personagem (x, y) e a altura h (v). */
  geometry(x: number, y: number, h: number): { aim: Aim; line: WebLine | null } {
    const end = this.releaseFrom ?? this.end;
    const aim0 = aimFor(end.x - x, end.y - (y - h * 0.79));
    const side = aim0.side === "L" ? 1 : -1;
    const shoulder = { x: x + side * h * 0.12, y: y - h * 0.79 };
    const aim = aimFor(end.x - shoulder.x, end.y - shoulder.y);
    const dx = end.x - shoulder.x;
    const dy = end.y - shoulder.y;
    const len = Math.hypot(dx, dy) || 1;
    const arm = this.anim === "pull" ? h * 0.3 : h * 0.37;
    const hand = { x: shoulder.x + (dx / len) * Math.min(arm, len), y: shoulder.y + (dy / len) * Math.min(arm, len) };

    let k = 1;
    if (this.phase === "windup") k = 0;
    else if (this.phase === "shoot") k = easeOut(this.t / SHOOT_S);
    else if (this.phase === "release") k = 1 - easeOut(this.t / RELEASE_S);
    else if (this.phase === "over") k = 0;
    if (k <= 0.001) return { aim, line: null };

    const to = { x: hand.x + (end.x - hand.x) * k, y: hand.y + (end.y - hand.y) * k };
    const tension = this.phase === "hold" ? (this.mode === "pull" ? 1 : 0.6) : this.phase === "shoot" ? 0.35 : 0.15;
    return { aim, line: { from: hand, to, tension, pulling: this.phase === "hold" && this.mode === "pull" } };
  }

  private startRelease(): void {
    this.releaseFrom = { ...this.end };
    this.phase = "release";
    this.t = 0;
  }
}
