// Descer da parede num fio de teia (marco 6): pendurado na parede, prende a teia um
// pouco acima, solta da parede e desce devagar pendurado pelas mãos, como uma aranha
// descendo no fio. Perto do chão, solta e pousa.

import type { Body, StepEvents, StepInput } from "../physics/body";
import { ropeAngle } from "../physics/rope";
import type { World } from "../physics/world";
import type { WebLine } from "../renderer/frame";
import type { AnimParams, AnimState } from "./animator";
import type { Maneuver } from "./maneuver";
import { climbFacing } from "./climb";
import { HAND_H } from "./swing";

export type RappelPhase = "shoot" | "out" | "lower" | "drop" | "done";

const SHOOT_S = 0.3;
const OUT_S = 0.45;
const LOWER_H = 0.9; // alturas por segundo

export class RappelAction implements Maneuver {
  readonly label = "descida no fio";
  phase: RappelPhase = "shoot";
  t = 0;
  readonly anchor: { x: number; y: number };
  private readonly from: { x: number; y: number };
  private readonly hangX: number;

  constructor(
    b: Body,
    /** Lado da parede (1 = direita). */
    private readonly wallDir: 1 | -1,
    private readonly h: number,
    world: World,
  ) {
    this.from = { x: b.x, y: b.y };
    // Fio preso na parede, acima da cabeça; ele fica pendurado um pouco afastado dela.
    this.hangX = b.x - wallDir * h * 0.25;
    const ceil = world.ceilingAbove(b.x, b.y) ?? b.y - h * 3;
    this.anchor = { x: this.hangX, y: Math.max(ceil + 2, b.y - h * 1.7) };
  }

  get done(): boolean {
    return this.phase === "done";
  }

  kinematic(): boolean {
    return this.phase !== "drop";
  }

  interruptible(): boolean {
    return false;
  }

  input(b: Body): StepInput {
    return { targetVx: b.vx };
  }

  after(b: Body, _ev: StepEvents, dt: number, world: World): void {
    this.t += dt;
    switch (this.phase) {
      case "shoot":
        if (this.t >= SHOOT_S) {
          this.phase = "out";
          this.t = 0;
        }
        break;
      case "out": {
        // Solta da parede e balança para baixo do ponto do fio.
        const k = Math.min(1, this.t / OUT_S);
        const e = k * k * (3 - 2 * k);
        b.x = this.from.x + (this.hangX - this.from.x) * e;
        b.y = this.from.y + Math.sin(Math.PI * k) * this.h * 0.12;
        if (k >= 1) {
          this.phase = "lower";
          this.t = 0;
        }
        break;
      }
      case "lower": {
        // Desce devagar, começando suave; um leve balanço lateral.
        const floor = world.floorBelow(b.x, b.y, true) ?? b.y + this.h;
        const speed = LOWER_H * this.h * Math.min(1, 0.3 + this.t * 1.5);
        b.y = Math.min(floor, b.y + speed * dt);
        b.x = this.hangX + Math.sin(this.t * 2.4) * this.h * 0.04;
        b.vx = 0;
        b.vy = speed;
        if (floor - b.y <= this.h * 0.2) {
          // Solta o fio: cai o restinho e pousa.
          b.vy = this.h * 0.5;
          b.grounded = false;
          this.phase = "drop";
          this.t = 0;
        }
        break;
      }
      case "drop":
        if (b.grounded || this.t > 3) this.phase = "done";
        break;
    }
  }

  anim(): AnimState {
    if (this.phase === "shoot") return "climb";
    if (this.phase === "drop") return "fall";
    return "swing";
  }

  params(b: Body): Partial<AnimParams> {
    return {
      climb: { gait: 0, dir: this.wallDir, look: 1 },
      ropeAngle: Math.max(-0.5, Math.min(0.5, ropeAngle(b.x, b.y, this.anchor.x, this.anchor.y))),
    };
  }

  facing(): number | null {
    if (this.phase === "shoot") return climbFacing(this.wallDir);
    // Pendurado no fio, vira de frente para você.
    return this.phase === "drop" ? null : -this.wallDir * 0.15;
  }

  line(b: Body): WebLine | null {
    const a = this.anchor;
    if (this.phase === "shoot") {
      // Da mão de cima até o ponto, crescendo.
      const hand = { x: b.x + this.wallDir * this.h * 0.2, y: b.y - this.h * 0.95 };
      const k = 1 - (1 - Math.min(1, this.t / SHOOT_S)) ** 3;
      return { from: hand, to: { x: hand.x + (a.x - hand.x) * k, y: hand.y + (a.y - hand.y) * k }, tension: 0.4, pulling: false };
    }
    if (this.phase === "out" || this.phase === "lower") {
      const ang = Math.max(-0.5, Math.min(0.5, ropeAngle(b.x, b.y, a.x, a.y)));
      const hand = { x: b.x + Math.sin(ang) * this.h * HAND_H, y: b.y - Math.cos(ang) * this.h * HAND_H };
      return { from: hand, to: a, tension: 1, pulling: false };
    }
    return null;
  }
}
