// Escalar (marco 6): andar até uma parede → subir → passar por cima (topo de janela,
// chão de um monitor mais alto) ou, numa borda da tela sem topo, ficar pendurado um
// pouco e pular de volta.
//
// Paredes: bordas da área de trabalho (onde a tela acaba) e laterais das janelas que
// chegam perto do chão onde ele está. Durante a subida o corpo é movido direto
// (sem gravidade). Ele confere a cada passo se do outro lado da parede, na altura do
// pé, já existe chão: se sim, passa por cima.

import type { Body, BodyParams, StepEvents, StepInput } from "../physics/body";
import type { World } from "../physics/world";
import type { AnimParams, AnimState } from "./animator";
import type { Maneuver } from "./maneuver";
import { clip } from "./clips";
import { CLIMB_FACING, CLIMB_GAIT_W, CLIMB_SPEED_H, CLIMB_WALL_DIST } from "./pose";

/**
 * Ritmo da subida. Com o clipe "Climbing Ladder" do Mixamo: a velocidade medida no
 * clipe (as mãos ficam paradas nos "degraus"); sem ele, a da pose procedural.
 */
function climbRhythm(): { speedH: number; gaitW: number; wallDist: number; facing: number } {
  const c = clip("climb");
  // Com a escada do Mixamo: de PERFIL, olhando para a parede (a borda da tela). As mãos
  // agarram ~0,22 altura à frente do corpo (medido no modelo); a luva encosta a 0,24.
  if (c?.climbSpeedH) return { speedH: c.climbSpeedH, gaitW: (2 * Math.PI) / c.duration, wallDist: 0.24, facing: Math.PI / 2 };
  // Sem o clipe: a pose procedural, de costas, em X.
  return { speedH: CLIMB_SPEED_H, gaitW: CLIMB_GAIT_W, wallDist: CLIMB_WALL_DIST, facing: CLIMB_FACING };
}
const RHYTHM = climbRhythm();

/** Para onde ele vira na parede (rad), conforme o lado da parede. */
export function climbFacing(dir: 1 | -1): number {
  return dir * RHYTHM.facing;
}

/** Como descer da parede depois de ficar pendurado. */
export type ClimbExit = "jump" | "rappel" | "swing";

export interface ClimbPlan {
  /** x da parede. */
  wallX: number;
  /** Lado da parede em relação a ele (1 = parede à direita). */
  dir: 1 | -1;
  /** Se não achar topo, para de subir aqui (y do pé) e fica pendurado. */
  hangY: number;
  /** Quanto tempo fica pendurado antes de pular (s). */
  hangS: number;
  /** Janela dona da parede (para logs/depuração), ou null se é a borda da tela. */
  windowId: number | null;
  /** Como descer se ficar pendurado (sorteado pelo controlador). */
  exit: ClimbExit;
}

export type ClimbPhase = "approach" | "climb" | "over" | "hang" | "drop" | "done";

const WALK_H = 0.55; // alturas por segundo, andando até a parede
const OVER_S = 0.4;
const MAX_APPROACH_S = 12;
const MAX_CLIMB_S = 14;

export class ClimbAction implements Maneuver {
  readonly label = "escalada";
  phase: ClimbPhase = "approach";
  t = 0;
  /** Fase da passada (mãos e pés); avança só subindo, casada com a velocidade. */
  private gait = 0;
  /** Pedido para o controlador continuar com outra manobra ao terminar. */
  followUp: Exclude<ClimbExit, "jump"> | null = null;
  private overFrom = { x: 0, y: 0 };
  private overTo = { x: 0, y: 0 };
  private startY = 0;
  private readonly halfW: number;

  constructor(
    readonly plan: ClimbPlan,
    private readonly h: number,
    private readonly p: BodyParams,
  ) {
    this.halfW = h * 0.18;
  }

  get done(): boolean {
    return this.phase === "done";
  }

  /** Onde fica o centro do corpo, de costas, com a mão do lado da borda na borda. */
  get wallStandX(): number {
    return this.plan.wallX - this.plan.dir * RHYTHM.wallDist * this.h;
  }

  kinematic(): boolean {
    return this.phase === "climb" || this.phase === "over" || this.phase === "hang";
  }

  interruptible(): boolean {
    return this.phase === "approach";
  }

  input(b: Body): StepInput {
    if (this.phase === "approach") {
      const d = this.wallStandX - b.x;
      return { targetVx: Math.abs(d) < 1 ? 0 : Math.sign(d) * WALK_H * this.h };
    }
    return { targetVx: b.vx }; // caindo depois de pular da parede: sem controle
  }

  after(b: Body, ev: StepEvents, dt: number, world: World): void {
    this.t += dt;
    switch (this.phase) {
      case "approach": {
        if (!b.grounded || this.t > MAX_APPROACH_S) {
          this.phase = "done";
          break;
        }
        const d = this.wallStandX - b.x;
        // Chegou (ou a borda da tela o parou um pouquinho antes).
        if (Math.abs(d) < 2 || (ev.blocked && Math.abs(d) < this.halfW + 6)) {
          b.dir = this.plan.dir;
          b.vx = 0;
          b.vy = 0;
          b.grounded = false;
          this.startY = b.y;
          this.phase = "climb";
          this.t = 0;
        }
        break;
      }

      case "climb": {
        // Velocidade constante casada com a passada: quem está apoiado não escorrega.
        this.gait += RHYTHM.gaitW * dt;
        b.x = this.wallStandX;
        b.y -= RHYTHM.speedH * this.h * dt;
        b.vx = 0;
        b.vy = 0;

        // Do outro lado já tem chão na altura do pé? Passa por cima.
        const px = this.plan.wallX + this.plan.dir * (this.halfW * 1.6);
        const f = world.floorBelow(px, b.y - this.p.stepUp);
        // (Só depois de subir: no começo, o chão do outro lado é o mesmo de onde saiu.)
        const risen = b.y < this.startY - this.p.stepUp * 2;
        if (risen && world.isInside(px, b.y - 1) && f !== null && Math.abs(f - b.y) <= this.p.stepUp) {
          this.overFrom = { x: b.x, y: b.y };
          this.overTo = { x: px, y: f };
          this.phase = "over";
          this.t = 0;
          break;
        }
        const ceil = world.ceilingAbove(b.x, b.y);
        const atCeiling = ceil !== null && b.y - this.h * 1.1 <= ceil;
        if (atCeiling || b.y <= this.plan.hangY || this.t > MAX_CLIMB_S) {
          this.phase = "hang";
          this.t = 0;
        }
        break;
      }

      case "over": {
        // Sobe o corpo por cima da borda num arco curto.
        const k = Math.min(1, this.t / OVER_S);
        const e = k * k * (3 - 2 * k);
        b.x = this.overFrom.x + (this.overTo.x - this.overFrom.x) * e;
        b.y = this.overFrom.y + (this.overTo.y - this.overFrom.y) * e - Math.sin(Math.PI * k) * this.h * 0.25;
        if (k >= 1) {
          b.x = this.overTo.x;
          b.y = this.overTo.y;
          b.grounded = true;
          b.vx = 0;
          b.vy = 0;
          this.phase = "done";
        }
        break;
      }

      case "hang":
        b.x = this.wallStandX;
        if (this.t >= this.plan.hangS) {
          if (this.plan.exit !== "jump") {
            // Desce na teia (fio ou balanço): o controlador continua com a outra manobra.
            this.followUp = this.plan.exit;
            this.phase = "done";
            break;
          }
          // Pula para longe da parede.
          b.vx = -this.plan.dir * this.h * 1.1;
          b.vy = -this.h * 1.2;
          b.dir = this.plan.dir === 1 ? -1 : 1;
          b.grounded = false;
          this.phase = "drop";
          this.t = 0;
        }
        break;

      case "drop":
        if (b.grounded || this.t > 6) this.phase = "done";
        break;
    }
  }

  anim(b: Body): AnimState {
    switch (this.phase) {
      case "approach":
        return Math.abs(b.vx) > this.h * 0.05 ? "locomotion" : "idle";
      case "climb":
      case "hang":
      case "over":
        return "climb";
      default:
        return "fall";
    }
  }

  params(b: Body): Partial<AnimParams> {
    // Pendurado, vira a cabeça aos poucos para olhar você por cima do ombro.
    const look = this.phase === "hang" ? Math.min(1, this.t / 0.6) : 0;
    return { speedH: Math.abs(b.vx) / this.h, climb: { gait: this.gait, dir: this.plan.dir, look } };
  }

  facing(): number | null {
    // Virado para a parede (de perfil com a escada do Mixamo; de costas na procedural).
    const on = this.phase === "climb" || this.phase === "hang" || this.phase === "over";
    return on ? climbFacing(this.plan.dir) : null;
  }

  line(): null {
    return null;
  }
}
