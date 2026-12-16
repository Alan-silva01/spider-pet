// Corpo físico do personagem: um ponto (o pé, no centro) com velocidade.
// O esqueleto animado é só visual e é desenhado em cima desta posição.
//
// Passo fixo: `Simulation.advance(dt)` acumula o tempo real e roda passos de
// exatamente 1/120 s. Assim o resultado não depende do FPS (ver docs/FISICA.md).

import { applyRope, type Rope } from "./rope";
import { World } from "./world";

export const FIXED_DT = 1 / 120;
/** Maior intervalo real aceito num quadro (evita "espiral da morte" após o app travar). */
export const MAX_FRAME_DT = 0.25;
/** Até onde o chão pode "descer" sem virar queda (ex.: diferença de 1 px entre monitores). */
const FLOOR_SNAP = 2;

export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
  /** Último sentido horizontal (1 = direita, -1 = esquerda). */
  dir: 1 | -1;
}

export interface BodyParams {
  gravity: number; // v/s²
  height: number; // altura do personagem em v
  accel: number; // aceleração horizontal no chão, v/s²
  airAccel: number; // controle no ar, v/s²
  maxFallSpeed: number; // v/s
  stepUp: number; // degrau máximo que ele sobe andando, v
}

export interface StepInput {
  /** Velocidade horizontal desejada (v/s), vinda do comportamento. */
  targetVx: number;
  /** Pendurado na teia (marco 5). */
  rope?: Rope;
  /** Atravessa o topo das janelas (pendurado na teia, por exemplo). */
  ignorePlatforms?: boolean;
}

export interface StepEvents {
  /** Bateu numa parede/borda horizontal neste passo. */
  blocked: boolean;
  /** Pousou neste passo, com a velocidade vertical do impacto (v/s). */
  landedSpeed: number | null;
  /** Saiu do chão neste passo (borda de um monitor mais baixo). */
  leftGround: boolean;
  /** A corda estava esticada neste passo. */
  ropeTaut: boolean;
}

export function defaultParams(height: number, gravity: number): BodyParams {
  return {
    gravity,
    height,
    accel: height * 6,
    airAccel: height * 1.5,
    maxFallSpeed: height * 12,
    stepUp: Math.max(4, height * 0.05),
  };
}

function approach(v: number, target: number, maxDelta: number): number {
  if (v < target) return Math.min(v + maxDelta, target);
  return Math.max(v - maxDelta, target);
}

/** Um passo fixo de física. Muda `b` e devolve o que aconteceu. */
export function stepBody(b: Body, input: StepInput, world: World, p: BodyParams, dt = FIXED_DT): StepEvents {
  const ev: StepEvents = { blocked: false, landedSpeed: null, leftGround: false, ropeTaut: false };
  const halfW = p.height * 0.18;

  // Horizontal: acelera em direção à velocidade desejada.
  b.vx = approach(b.vx, input.targetVx, (b.grounded ? p.accel : p.airAccel) * dt);
  if (Math.abs(b.vx) > 1e-3) b.dir = b.vx > 0 ? 1 : -1;

  const nx = b.x + b.vx * dt;
  const lead = nx + Math.sign(b.vx || b.dir) * halfW; // a frente do corpo
  let moveOk = world.isInside(lead, b.y);
  if (moveOk && b.grounded) {
    // Andando: se o chão à frente está mais alto que um degrau, é parede.
    const f = world.floorBelow(nx, b.y - p.stepUp, input.ignorePlatforms);
    if (f !== null && f < b.y - p.stepUp) moveOk = false;
  }
  if (moveOk) {
    b.x = nx;
  } else {
    b.vx = 0;
    ev.blocked = true;
  }

  // Vertical.
  if (b.grounded) {
    const f = world.floorBelow(b.x, b.y - p.stepUp, input.ignorePlatforms);
    if (f === null || f > b.y + FLOOR_SNAP) {
      // O chão sumiu (passou para um monitor mais baixo): começa a cair.
      b.grounded = false;
      ev.leftGround = true;
    } else {
      b.y = f; // acompanha degraus pequenos
      b.vy = 0;
    }
  }

  if (!b.grounded) {
    const prevY = b.y;
    b.vy = Math.min(b.vy + p.gravity * dt, p.maxFallSpeed);
    let ny = b.y + b.vy * dt;

    if (input.rope) {
      // Pêndulo: projeta de volta no círculo da corda.
      const r = applyRope(b.x, ny, b.vx, b.vy, input.rope, dt);
      const lead = r.x + Math.sign(r.vx || b.dir) * halfW;
      if (world.isInside(lead, Math.max(r.y, prevY))) b.x = r.x;
      else {
        b.vx = 0;
        ev.blocked = true;
      }
      b.vx = ev.blocked ? 0 : r.vx;
      b.vy = r.vy;
      ny = r.y;
      ev.ropeTaut = r.taut;
    }

    // Teto: a cabeça não passa do topo da área útil.
    const ceil = world.ceilingAbove(b.x, prevY);
    if (ceil !== null && ny - p.height < ceil) {
      ny = ceil + p.height;
      if (b.vy < 0) b.vy = 0;
    }

    // Varredura contínua: procura chão entre a altura anterior e a nova (sem atravessar).
    const f = world.floorBelow(b.x, prevY, input.ignorePlatforms);
    if (b.vy >= 0 && f !== null && f <= ny) {
      b.y = f;
      ev.landedSpeed = b.vy;
      b.vy = 0;
      b.grounded = true;
    } else {
      b.y = ny;
    }
  }

  return ev;
}

/** Acumulador de passo fixo. */
export class Simulation {
  private acc = 0;

  /** Roda quantos passos fixos couberem em `dt` e chama `step` para cada um. Devolve o número de passos. */
  advance(dt: number, step: (fixedDt: number) => void): number {
    this.acc += Math.min(Math.max(dt, 0), MAX_FRAME_DT);
    let n = 0;
    while (this.acc >= FIXED_DT) {
      step(FIXED_DT);
      this.acc -= FIXED_DT;
      n++;
    }
    return n;
  }

  /** Fração do próximo passo (0..1), para interpolar o desenho se precisar. */
  get alpha(): number {
    return this.acc / FIXED_DT;
  }
}
