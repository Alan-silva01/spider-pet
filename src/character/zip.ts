// Zip na teia (marco 6): lança a teia num ponto do topo de uma janela (ou de um
// chão mais alto) e é puxado até lá num arco curto, pousando em cima.
//
// Fases: lançar (0,25 s, parado) → puxado (corpo alinhado com a teia, mãos na frente)
// → pousar. O movimento é cinemático e contínuo (sem teleporte).

import type { Body, StepEvents, StepInput } from "../physics/body";
import { ropeAngle } from "../physics/rope";
import type { World } from "../physics/world";
import type { WebLine } from "../renderer/frame";
import type { AnimParams, AnimState } from "./animator";
import type { Maneuver } from "./maneuver";
import { throwWindup } from "./clips";
import { aimFor } from "./pose";
import { HAND_H } from "./swing";

export interface ZipPlan {
  /** Onde o pé vai pousar (em cima da plataforma). */
  to: { x: number; y: number };
}

export type ZipPhase = "shoot" | "zip" | "done";

const SHOOT_S = 0.25;

/** Zip só se o destino está no mínimo 1,2 h acima e a no máximo 9 h de distância, todo dentro da tela. */
export function planZip(world: World, b: Body, h: number, to: { x: number; y: number }): ZipPlan | null {
  const rise = b.y - to.y;
  const dist = Math.hypot(to.x - b.x, to.y - b.y);
  if (rise < 1.2 * h || dist > 9 * h) return null;
  for (let i = 1; i < 12; i++) {
    const k = i / 12;
    const x = b.x + (to.x - b.x) * k;
    const y = b.y + (to.y - b.y) * k - h * 0.5;
    if (!world.isInside(x, y)) return null;
  }
  return { to };
}

export class ZipAction implements Maneuver {
  readonly label = "zip";
  phase: ZipPhase = "shoot";
  t = 0;
  private from = { x: 0, y: 0 };
  private readonly duration: number;
  private readonly dir: 1 | -1;

  constructor(
    readonly plan: ZipPlan,
    b: Body,
    private readonly h: number,
    /** Arremesso antes da teia sair da mão (s); 0 = lança na hora. */
    private readonly windup = throwWindup(),
  ) {
    this.from = { x: b.x, y: b.y };
    this.dir = plan.to.x >= b.x ? 1 : -1;
    const dist = Math.hypot(plan.to.x - b.x, plan.to.y - b.y);
    this.duration = Math.min(1.1, Math.max(0.4, dist / (h * 6)));
  }

  get done(): boolean {
    return this.phase === "done";
  }

  kinematic(): boolean {
    return this.phase === "zip";
  }

  interruptible(): boolean {
    return false;
  }

  input(): StepInput {
    return { targetVx: 0 };
  }

  /** Ponto onde a teia gruda: a borda do topo, um pouco acima do pé de destino. */
  private get anchor(): { x: number; y: number } {
    return { x: this.plan.to.x, y: this.plan.to.y - this.h * 0.02 };
  }

  after(b: Body, _ev: StepEvents, dt: number): void {
    this.t += dt;
    if (this.phase === "shoot") {
      b.dir = this.dir;
      if (this.t >= this.windup + SHOOT_S) {
        this.phase = "zip";
        this.t = 0;
        this.from = { x: b.x, y: b.y };
        b.grounded = false;
      }
      return;
    }
    if (this.phase !== "zip") return;
    const k = Math.min(1, this.t / this.duration);
    // Começa rápido (puxão) e desacelera no fim.
    const e = 1 - (1 - k) ** 2.2;
    const px = b.x;
    const py = b.y;
    b.x = this.from.x + (this.plan.to.x - this.from.x) * e;
    b.y = this.from.y + (this.plan.to.y - this.from.y) * e - Math.sin(Math.PI * e) * this.h * 0.35;
    b.vx = (b.x - px) / Math.max(dt, 1e-6);
    b.vy = (b.y - py) / Math.max(dt, 1e-6);
    if (k >= 1) {
      b.x = this.plan.to.x;
      b.y = this.plan.to.y;
      b.vx = 0;
      b.vy = 0;
      b.grounded = true;
      this.phase = "done";
    }
  }

  anim(): AnimState {
    return this.phase === "shoot" ? "web_shoot" : "swing";
  }

  params(b: Body): Partial<AnimParams> {
    const sx = b.x + this.dir * this.h * 0.12;
    const sy = b.y - this.h * 0.79;
    const a = this.anchor;
    // No zip, o corpo fica alinhado com a teia (limitado para não deitar demais).
    const ang = ropeAngle(b.x, b.y, a.x, a.y);
    return { aim: aimFor(a.x - sx, a.y - sy), ropeAngle: Math.max(-1.1, Math.min(1.1, ang)) };
  }

  facing(b: Body): number | null {
    // Lançando: de perfil para o alvo (arremesso). Puxado pela teia: de frente.
    if (this.phase === "shoot" && this.windup > 0) return this.dir * (Math.PI / 2);
    return b.dir * 0.12;
  }

  line(b: Body): WebLine | null {
    const a = this.anchor;
    if (this.phase === "shoot") {
      const sx = b.x + this.dir * this.h * 0.12;
      const sy = b.y - this.h * 0.79;
      if (this.t < this.windup) return null; // ainda girando o braço
      const k = 1 - (1 - Math.min(1, (this.t - this.windup) / SHOOT_S)) ** 3;
      return { from: { x: sx, y: sy }, to: { x: sx + (a.x - sx) * k, y: sy + (a.y - sy) * k }, tension: 0.4, pulling: false };
    }
    if (this.phase === "zip") {
      const ang = Math.max(-1.1, Math.min(1.1, ropeAngle(b.x, b.y, a.x, a.y)));
      const hand = { x: b.x + Math.sin(ang) * this.h * HAND_H, y: b.y - Math.cos(ang) * this.h * HAND_H };
      // Quando as mãos passam do ponto (fim do arco), a teia some.
      if (hand.y <= a.y + 2) return null;
      return { from: hand, to: a, tension: 1, pulling: true };
    }
    return null;
  }
}
