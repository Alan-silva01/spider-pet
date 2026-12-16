// Máquina de estados de animação com transição suave (crossfade).
//
// Cada estado tem um gerador de pose e uma duração de transição de entrada.
// Ao trocar de estado, a pose que estava na tela é "congelada" e misturada com a
// pose do estado novo ao longo de `fade` segundos (smoothstep). Isso dá a mesma
// sensação do crossfade do AnimationMixer, e o personagem nunca "pula" de pose.

import * as THREE from "three";
import { clip, type ClipName, mirrorPose, sampleClip, THROW_RATE } from "./clips";
import {
  type Aim, blendPoses, celebratePose, climbPose, pullPose, swingPose, webShootPose, clonePose, drinkPose, fallPose, idlePose, landPose, locomotionPose, type Pose, sadPose,
  sleepPose, smoothstep, stretchPose, wavePose,
} from "./pose";

export type AnimState =
  | "idle" | "locomotion" | "fall" | "land" | "sleep"
  | "wave" | "drink" | "celebrate" | "sad" | "stretch"
  | "web_shoot" | "pull" | "swing" | "climb" | "dance";

/** Tempo de transição ao ENTRAR em cada estado (s). Faixa pedida: 0,1 a 0,4 s. */
export const FADE_IN: Record<AnimState, number> = {
  idle: 0.3,
  locomotion: 0.2,
  fall: 0.15,
  land: 0.1,
  sleep: 0.4,
  wave: 0.25,
  drink: 0.3,
  celebrate: 0.2,
  sad: 0.35,
  stretch: 0.4,
  web_shoot: 0.1,
  pull: 0.15,
  swing: 0.12,
  climb: 0.15,
  dance: 0.3,
};

/** Tempo mínimo em cada estado antes de aceitar outra troca (s). */
export const MIN_TIME: Record<AnimState, number> = {
  idle: 0.15,
  locomotion: 0.1,
  fall: 0,
  land: 0.35,
  sleep: 0.5,
  wave: 0.3,
  drink: 0.3,
  celebrate: 0.3,
  sad: 0.3,
  stretch: 0.3,
  web_shoot: 0.2,
  pull: 0.2,
  swing: 0.1,
  climb: 0.1,
  dance: 0.5,
};

const LEG_JOINTS = ["thighL", "shinL", "footL", "thighR", "shinR", "footR"] as const;

export interface AnimParams {
  /** Velocidade horizontal em alturas por segundo (|vx| / altura). */
  speedH: number;
  /** Intensidade do último pouso (0..1). */
  landImpact: number;
  /** Para onde apontar o braço (teia). */
  aim?: Aim;
  /** Ângulo da corda no balanço (rad). */
  ropeAngle?: number;
  /** Escalada: fase da passada, lado da parede e quanto olha para você. */
  climb?: { gait: number; dir: 1 | -1; look: number };
  /** Lançando a teia AGARRADO NA PAREDE (lado da parede e tempo até soltar). */
  wallThrow?: { dir: 1 | -1; windup: number };
}

/** Euler XYZ (como o Three aplica) → quatérnio. */
const quat = (e: readonly number[]) => new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2], "XYZ"));

/** Rotação (X e Z) que leva um osso que aponta para baixo até a direção `d` (no espaço do pai). */
function aimDown(d: THREE.Vector3): [number, number, number] {
  return [Math.atan2(-d.z, -d.y), 0, Math.asin(Math.max(-1, Math.min(1, d.x)))];
}

/**
 * Agarrado na parede (de frente para ela), olha para trás por cima do ombro e lança a
 * teia com o braço do lado da câmera; o outro braço e as pernas seguem segurando a parede.
 */
function wallThrowPose(t: number, aim: Aim, w: { dir: 1 | -1; windup: number }): Pose | null {
  const c = clip("climb");
  if (!c) return null;
  const p = sampleClip(c, 0);
  const side = w.dir === 1 ? "R" : "L"; // de frente para a parede, este é o lado que você vê
  const ease = (x: number) => smoothstep(Math.max(0, Math.min(1, x)));
  // Olha para trás (para onde vai lançar).
  const look = ease(t / Math.max(0.15, w.windup * 0.6));
  const yaw = -w.dir * 1.25 * look;
  p.joints.neck = [p.joints.neck[0], p.joints.neck[1] + yaw * 0.45, p.joints.neck[2]];
  p.joints.head = [p.joints.head[0] * (1 - look), p.joints.head[1] + yaw * 0.55, p.joints.head[2]];
  p.joints.chest = [p.joints.chest[0], p.joints.chest[1] + yaw * 0.25, p.joints.chest[2]];

  // Direção do alvo no corpo: de frente para a parede, o eixo da tela vira o eixo Z do corpo.
  const wx = Math.sin(aim.angle);
  const wy = -Math.cos(aim.angle);
  const target = new THREE.Vector3(0, wy, wx * w.dir).normalize();
  // Espaço do ombro = quadril · coluna · peito.
  const toChest = quat(p.joints.hips).multiply(quat(p.joints.spine)).multiply(quat(p.joints.chest)).invert();
  const aimed = aimDown(target.clone().applyQuaternion(toChest));
  // Armado: braço para cima e para trás da cabeça, cotovelo dobrado.
  const cocked = aimDown(new THREE.Vector3(0, 0.85, 0.5).normalize().applyQuaternion(toChest));
  const grip = p.joints[`upperArm${side}`];
  const gripFore = p.joints[`foreArm${side}`];
  const k1 = ease((t - w.windup * 0.35) / (w.windup * 0.55)); // solta da parede e arma
  const k2 = ease((t - w.windup) / 0.09); // estica na direção do alvo
  const lerp3 = (a: readonly number[], b: readonly number[], k: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k,
  ];
  const armed = lerp3(grip, cocked, k1);
  const foreArmed = lerp3(gripFore, [-1.5, 0, 0], k1);
  p.joints[`upperArm${side}`] = lerp3(armed, aimed, k2);
  p.joints[`foreArm${side}`] = lerp3(foreArmed, [0, 0, 0], k2);
  p.joints[`hand${side}`] = [0, 0, 0];
  return p;
}

export class Animator {
  state: AnimState = "idle";
  /** Tempo no estado atual (s). */
  stateTime = 0;
  /** Relógio global (s), usado pelos geradores com movimento contínuo. */
  clock = 0;
  /** Fase do ciclo de passos (rad). Avança com a distância, não com o tempo. */
  phase = 0;
  private from: Pose | null = null;
  private last: Pose = idlePose(0);

  /** Pede uma troca de estado. Devolve false se ainda não cumpriu o tempo mínimo. */
  request(next: AnimState, force = false): boolean {
    if (next === this.state) return true;
    if (!force && this.stateTime < MIN_TIME[this.state]) return false;
    this.from = clonePose(this.last);
    this.state = next;
    this.stateTime = 0;
    return true;
  }

  /** Avança o tempo e devolve a pose misturada. */
  update(dt: number, params: AnimParams): Pose {
    this.clock += dt;
    this.stateTime += dt;
    // Passada ≈ 0,7 altura por ciclo (2π) andando; um pouco maior correndo.
    const w = clip("walk");
    const r = clip("run");
    const stride =
      w?.strideH && r?.strideH
        ? w.strideH + (r.strideH - w.strideH) * smoothstep((params.speedH - 0.6) / 0.9)
        : 0.7 + Math.min(1, params.speedH / 1.6) * 0.5;
    this.phase = (this.phase + (params.speedH * dt * Math.PI * 2) / stride) % (Math.PI * 2);

    const target = this.poseFor(params);
    const fade = FADE_IN[this.state];
    const k = this.from && fade > 0 ? smoothstep(this.stateTime / fade) : 1;
    const out = this.from && k < 1 ? blendPoses(this.from, target, k) : target;
    if (k >= 1) this.from = null;
    this.last = out;
    return out;
  }

  /** O pouso atual já terminou? (o forte, do Mixamo, é mais longo). */
  landDone(): boolean {
    if (this.state !== "land") return true;
    return this.stateTime >= this.landLength;
  }

  private landLength = 0.45;

  /** Pose do clipe do Mixamo para o estado, se houver (senão, null → procedural). */
  private clipPose(params: AnimParams): Pose | null {
    const t = this.stateTime;
    const play = (name: ClipName, time = t) => {
      const c = clip(name);
      return c ? sampleClip(c, time) : null;
    };
    switch (this.state) {
      case "idle":
        return play("idle", this.clock);
      case "locomotion": {
        const w = clip("walk");
        const r = clip("run");
        if (!w || !r) return null;
        // Mesma fase (0..1 do ciclo) nos dois, misturados pela velocidade.
        const u = this.phase / (Math.PI * 2);
        const k = smoothstep((params.speedH - 0.6) / 0.9);
        return blendPoses(sampleClip(w, u * w.duration), sampleClip(r, u * r.duration), k);
      }
      case "fall":
        return play("fall", this.clock);
      case "land": {
        const hard = params.landImpact > 0.5;
        const c = clip(hard ? "land_hard" : "land_soft");
        if (!c) return null;
        this.landLength = hard ? c.duration - 0.15 : Math.min(0.45, c.duration);
        return sampleClip(c, t);
      }
      case "sleep":
        return play("sleep", this.clock);
      case "wave":
      case "drink":
      case "celebrate":
      case "sad":
      case "stretch":
      case "dance":
        return play(this.state);
      case "swing": {
        // Braços: as DUAS mãos juntas no fio, acima da cabeça (pose calculada, alinhada
        // com a corda). Pernas: soltas, do "Hanging Idle" do Mixamo.
        const p = swingPose(this.clock, params.ropeAngle ?? 0);
        const legs = play("hang", this.clock);
        if (legs) for (const j of LEG_JOINTS) p.joints[j] = legs.joints[j];
        return p;
      }
      case "climb": {
        const c = clip("climb");
        if (!c || !params.climb) return null;
        const p = sampleClip(c, (params.climb.gait / (Math.PI * 2)) * c.duration);
        // Pendurado na parede: vira a cabeça para olhar você. De perfil para a parede,
        // a câmera fica do lado direito do corpo se a parede está à direita (e vice-versa).
        const look = params.climb.look;
        if (look > 0) {
          const turn = -params.climb.dir * look;
          p.joints.neck = [p.joints.neck[0], p.joints.neck[1] + 0.5 * turn, p.joints.neck[2]];
          p.joints.head = [p.joints.head[0] * (1 - look), p.joints.head[1] + 0.8 * turn, p.joints.head[2]];
        }
        return p;
      }
      case "web_shoot": {
        if (params.wallThrow) return wallThrowPose(t, params.aim ?? { angle: 2.4, side: "L" }, params.wallThrow);
        // Arremesso por cima do ombro (Goalie Throw). O corpo fica de perfil para o alvo
        // (o controlador vira); alvo à esquerda → espelha, para lançar com a mão da frente.
        const c = clip("throw");
        if (!c) return null;
        const aim = params.aim ?? { angle: 2.4, side: "L" as const };
        const raw = sampleClip(c, t * THROW_RATE);
        const p = aim.side === "L" ? raw : mirrorPose(raw);
        // Alvo alto: inclina o tronco para trás (no perfil, o eixo X do corpo é o da tela).
        const up = Math.max(-0.5, Math.min(1.1, Math.abs(aim.angle) - Math.PI / 2));
        p.joints.spine = [p.joints.spine[0] + 0.18 * up, p.joints.spine[1], p.joints.spine[2]];
        p.joints.chest = [p.joints.chest[0] + 0.18 * up, p.joints.chest[1], p.joints.chest[2]];
        p.joints.neck = [p.joints.neck[0] + 0.2 * up, p.joints.neck[1], p.joints.neck[2]];
        return p;
      }
      default:
        return null; // pull: segura e puxa mirando no cursor (procedural)
    }
  }

  private poseFor(params: AnimParams): Pose {
    const fromClip = this.clipPose(params);
    if (fromClip) return fromClip;
    switch (this.state) {
      case "dance":
        return celebratePose(this.stateTime);
      case "idle":
        return idlePose(this.clock);
      case "locomotion": {
        // Mistura andar/correr pela velocidade: 0,5 alt/s = andar, 1,6 alt/s = correr.
        const run = (params.speedH - 0.5) / 1.1;
        return locomotionPose(this.phase, run, this.clock);
      }
      case "fall":
        return fallPose(this.clock);
      case "land": {
        // Agacha rápido e volta devagar.
        const k = params.landImpact * (1 - smoothstep((this.stateTime - 0.08) / 0.3));
        return landPose(k);
      }
      case "sleep":
        return sleepPose(this.clock);
      // Reações usam o tempo no estado, para começarem sempre do mesmo jeito.
      case "wave":
        return wavePose(this.stateTime);
      case "drink":
        return drinkPose(this.stateTime);
      case "celebrate":
        return celebratePose(this.stateTime);
      case "sad":
        return sadPose(this.stateTime);
      case "stretch":
        return stretchPose(this.stateTime);
      case "web_shoot":
        return webShootPose(this.stateTime, params.aim ?? { angle: 2.4, side: "L" });
      case "pull":
        return pullPose(this.stateTime, params.aim ?? { angle: 2.4, side: "L" });
      case "swing":
        return swingPose(this.clock, params.ropeAngle ?? 0);
      case "climb":
        return climbPose(params.climb?.gait ?? 0, this.clock, params.climb?.dir ?? 1, params.climb?.look ?? 0);
    }
  }
}
