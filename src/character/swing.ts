// Balanço na teia (marco 5): escolher âncora → lançar a teia → pular → pêndulo →
// soltar no ponto ideal → voo balístico → pouso.
//
// Pura (sem Tauri nem Three.js): o controlador chama `input()` antes de cada passo de
// física e `after()` depois. Os testes simulam balanços inteiros com ela.
//
// Soltar no ponto ideal: a cada passo calculamos onde ele cairia se soltasse agora
// (`predictLanding`). Solta quando esse ponto alcança o destino, ou quando o alcance
// para de crescer (passou do ângulo de maior alcance).

import { climbFacing } from "./climb";
import { throwWindup } from "./clips";
import type { Body, StepEvents, StepInput } from "../physics/body";
import { predictLanding, type Rope, ropeAngle } from "../physics/rope";
import type { World } from "../physics/world";
import type { WebLine } from "../renderer/frame";
import type { AnimParams } from "./animator";
import type { Maneuver } from "./maneuver";
import { type Aim, aimFor } from "./pose";

export interface SwingPlan {
  anchor: { x: number; y: number };
  targetX: number;
  /** Chão no destino (para prever o pouso). */
  targetFloor: number;
  /** Corda (âncora → pé) máxima para não raspar no chão embaixo da âncora. */
  maxLength: number;
}

export type SwingPhase = "shoot" | "swing" | "flight" | "done";

export const SHOOT_S = 0.25;
export const MAX_SWING_S = 5;
export const MAX_FLIGHT_S = 5;
const RETRACT_S = 0.25;

/**
 * Tamanho mínimo (v) usado para a FORÇA do balanço: pulo inicial e encurtar a corda.
 * A gravidade é fixa, então a altura de um pulo cresce com o quadrado da velocidade:
 * pequeno (escala 50%), ele subia só 1/4 do normal. Abaixo do tamanho padrão (160 v,
 * igual a BASE_HEIGHT_V do controlador), ele pula como se tivesse o tamanho padrão.
 */
export const MIN_SWING_FORCE_H = 160;

/** Altura das mãos (juntas acima da cabeça) em relação ao pé, pendurado (em alturas). */
export const HAND_H = 1.13;

/**
 * Escolhe a âncora: no meio do caminho, no topo da área útil daquela coluna.
 * `null` se não dá (destino perto demais, sem teto, tela baixa demais).
 */
export function planSwing(world: World, body: Body, h: number, targetX: number, floor?: number): SwingPlan | null {
  const dist = Math.abs(targetX - body.x);
  if (dist < 3 * h) return null;
  const targetFloor = floor ?? world.floorBelow(targetX, body.y - 4 * h, true);
  if (targetFloor === null) return null;

  const ax = body.x + (targetX - body.x) * 0.5;
  const ceil = world.ceilingAbove(ax, body.y - h);
  if (ceil === null) return null;
  const ay = ceil + h * 0.05;
  // O arco não pode descer abaixo do chão MAIS ALTO do caminho: entre monitores de
  // alturas diferentes, abaixo do fundo do mais baixo não existe tela.
  let lowestFloor = Infinity;
  for (let i = 0; i <= 16; i++) {
    const x = body.x + ((targetX - body.x) * i) / 16;
    const f = world.floorBelow(x, ay, true); // o arco passa na frente das janelas
    if (f !== null) lowestFloor = Math.min(lowestFloor, f);
  }
  if (!Number.isFinite(lowestFloor)) return null;
  // No ponto mais baixo, o pé precisa passar 0,25 h acima do chão.
  const maxLength = lowestFloor - ay - h * 0.25;
  if (maxLength < 2.2 * h) return null;
  return { anchor: { x: ax, y: ay }, targetX, targetFloor, maxLength };
}

export class SwingAction implements Maneuver {
  readonly label = "balanço";
  phase: SwingPhase = "shoot";
  t = 0;
  rope: Rope | null = null;
  private readonly dir: 1 | -1;
  private readonly startX: number;
  private bestProgress = -Infinity;
  private releasedAt: { x: number; y: number } | null = null;
  private retractT = 0;

  constructor(
    readonly plan: SwingPlan,
    body: Body,
    private readonly h: number,
    private readonly gravity: number,
    /** Saindo de uma parede (lado da parede): não cai enquanto lança e sai empurrando a parede. */
    private readonly fromWall: 1 | -1 | null = null,
    /** Arremesso antes da teia sair da mão (s); 0 = lança na hora. */
    private readonly windup = throwWindup(),
  ) {
    this.dir = plan.targetX >= body.x ? 1 : -1;
    this.startX = body.x;
    this.force = Math.max(h, MIN_SWING_FORCE_H);
  }

  /** Tamanho usado na força (ver MIN_SWING_FORCE_H); `h` continua valendo para o desenho. */
  private readonly force: number;

  kinematic(): boolean {
    return this.fromWall !== null && this.phase === "shoot";
  }

  interruptible(): boolean {
    return false;
  }

  /** O que a física deve usar neste passo. */
  input(b: Body): StepInput {
    if (this.phase === "shoot") return { targetVx: 0 };
    // No ar, sem "controle": mantém a velocidade (só gravidade e corda atuam).
    // Pendurado, passa na frente das janelas; no voo, pode pousar em cima delas.
    return { targetVx: b.vx, rope: this.rope ?? undefined, ignorePlatforms: this.phase === "swing" };
  }

  params(b: Body): Partial<AnimParams> {
    const shooting = this.phase === "shoot";
    return {
      aim: shooting ? this.aim(b) : undefined,
      ropeAngle: this.angle(b),
      // Saindo da parede: lança agarrado nela, olhando para trás (não fica em pé).
      wallThrow: shooting && this.fromWall !== null && this.windup > 0 ? { dir: this.fromWall, windup: this.windup } : undefined,
    };
  }

  facing(b: Body): number | null {
    // Lançando: de perfil para a âncora (arremesso por cima do ombro). Pendurado: de frente.
    if (this.phase === "shoot" && this.fromWall !== null && this.windup > 0) return climbFacing(this.fromWall); // segue de frente para a parede
    if (this.phase === "shoot") return this.windup > 0 ? this.dir * (Math.PI / 2) : b.dir * 0.12;
    return this.phase === "swing" ? b.dir * 0.12 : null;
  }

  /** Depois do passo de física. */
  after(b: Body, ev: StepEvents, dt: number): void {
    this.t += dt;
    if (this.releasedAt) this.retractT += dt;

    switch (this.phase) {
      case "shoot":
        if (this.t >= this.windup + SHOOT_S) this.jump(b);
        break;

      case "swing": {
        if (b.grounded || ev.landedSpeed !== null) {
          // Encostou no chão no meio do balanço: solta e termina (pouso normal).
          this.release(b);
          this.phase = "done";
          break;
        }
        const r = this.rope!;
        // Encurta a corda: primeiro até não raspar no chão; depois, um pouco a cada
        // passagem pelo ponto mais baixo (ganha velocidade, como num balanço de parquinho).
        const angle = ropeAngle(b.x, b.y, r.ax, r.ay);
        if (r.length > this.plan.maxLength) r.length = Math.max(this.plan.maxLength, r.length - this.force * 1.6 * dt);
        else if (Math.abs(angle) < 0.3 && r.length > this.plan.maxLength * 0.65) r.length -= this.force * 0.6 * dt;

        // Soltar no ponto ideal.
        const landing = predictLanding(b.x, b.y, b.vx, b.vy, this.gravity, this.plan.targetFloor);
        const progress = this.dir * (landing - this.startX);
        const goal = this.dir * (this.plan.targetX - this.startX);
        const goingForward = this.dir * b.vx > 0;
        const pastBottom = this.dir * (b.x - r.ax) > 0;
        if (goingForward && pastBottom && progress >= goal) this.release(b);
        else if (goingForward && pastBottom && progress < this.bestProgress - 2) this.release(b); // alcance máximo
        else if (this.t > MAX_SWING_S || (this.t > 0.5 && !goingForward && pastBottom)) this.release(b);
        if (goingForward) this.bestProgress = Math.max(this.bestProgress, progress);
        break;
      }

      case "flight":
        if (b.grounded || this.t > MAX_FLIGHT_S) this.phase = "done";
        break;
    }
  }

  get done(): boolean {
    return this.phase === "done";
  }

  /** Estado de animação. */
  anim(): "web_shoot" | "swing" | "fall" {
    if (this.phase === "shoot") return "web_shoot";
    if (this.phase === "swing") return "swing";
    return "fall";
  }

  /** Ângulo da corda (para a pose de balanço). */
  angle(b: Body): number {
    return ropeAngle(b.x, b.y, this.plan.anchor.x, this.plan.anchor.y);
  }

  /** Mira do braço na fase de lançar. */
  aim(b: Body): Aim {
    const sx = b.x + this.dir * this.h * 0.12;
    const sy = b.y - this.h * 0.79;
    return aimFor(this.plan.anchor.x - sx, this.plan.anchor.y - sy);
  }

  /** Fio da teia para desenhar. */
  line(b: Body): WebLine | null {
    const a = this.plan.anchor;
    if (this.phase === "shoot") {
      const sx = b.x + this.dir * this.h * 0.12;
      const sy = b.y - this.h * 0.79;
      const dx = a.x - sx;
      const dy = a.y - sy;
      const len = Math.hypot(dx, dy) || 1;
      const hand = { x: sx + (dx / len) * this.h * 0.37, y: sy + (dy / len) * this.h * 0.37 };
      if (this.t < this.windup) return null; // ainda girando o braço
      const k = 1 - (1 - Math.min(1, (this.t - this.windup) / SHOOT_S)) ** 3;
      return { from: hand, to: { x: hand.x + (a.x - hand.x) * k, y: hand.y + (a.y - hand.y) * k }, tension: 0.4, pulling: false };
    }
    if (this.phase === "swing") {
      const ang = this.angle(b);
      const hand = { x: b.x + Math.sin(ang) * this.h * HAND_H, y: b.y - Math.cos(ang) * this.h * HAND_H };
      return { from: hand, to: a, tension: 1, pulling: false };
    }
    // Depois de soltar: a ponta solta volta para a âncora.
    if (this.releasedAt && this.retractT < RETRACT_S) {
      const k = this.retractT / RETRACT_S;
      const p = this.releasedAt;
      return { from: { x: p.x + (a.x - p.x) * k, y: p.y + (a.y - p.y) * k }, to: a, tension: 0.1, pulling: false };
    }
    return null;
  }

  /** Pulo inicial: para cima e na direção do destino; a corda prende no ar. */
  private jump(b: Body): void {
    b.grounded = false;
    if (this.fromWall !== null) {
      // Empurra a parede com os pés para o lado de dentro da tela.
      b.vy = -this.force * 0.8;
      b.vx = -this.fromWall * this.force * 1.8;
    } else {
      b.vy = -this.force * 3.8;
      b.vx = this.dir * this.force * 2.2;
    }
    const a = this.plan.anchor;
    this.rope = { ax: a.x, ay: a.y, length: Math.hypot(b.x - a.x, b.y - a.y) };
    this.phase = "swing";
    this.t = 0;
  }

  private release(b: Body): void {
    const ang = this.angle(b);
    this.releasedAt = { x: b.x + Math.sin(ang) * this.h * HAND_H, y: b.y - Math.cos(ang) * this.h * HAND_H };
    this.rope = null;
    this.phase = "flight";
    this.t = 0;
  }
}
