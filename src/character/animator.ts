// Máquina de estados de animação com transição suave (crossfade).
//
// Cada estado tem um gerador de pose e uma duração de transição de entrada.
// Ao trocar de estado, a pose que estava na tela é "congelada" e misturada com a
// pose do estado novo ao longo de `fade` segundos (smoothstep). Isso dá a mesma
// sensação do crossfade do AnimationMixer, e o personagem nunca "pula" de pose.

import {
  type Aim, blendPoses, celebratePose, climbPose, pullPose, swingPose, webShootPose, clonePose, drinkPose, fallPose, idlePose, landPose, locomotionPose, type Pose, sadPose,
  sleepPose, smoothstep, stretchPose, wavePose,
} from "./pose";

export type AnimState =
  | "idle" | "locomotion" | "fall" | "land" | "sleep"
  | "wave" | "drink" | "celebrate" | "sad" | "stretch"
  | "web_shoot" | "pull" | "swing" | "climb";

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
};

export interface AnimParams {
  /** Velocidade horizontal em alturas por segundo (|vx| / altura). */
  speedH: number;
  /** Intensidade do último pouso (0..1). */
  landImpact: number;
  /** Para onde apontar o braço (teia). */
  aim?: Aim;
  /** Ângulo da corda no balanço (rad). */
  ropeAngle?: number;
  /** Velocidade do ciclo de escalada (0 = parado na parede). */
  climbRate?: number;
}

export class Animator {
  state: AnimState = "idle";
  /** Tempo no estado atual (s). */
  stateTime = 0;
  /** Relógio global (s), usado pelos geradores com movimento contínuo. */
  clock = 0;
  private climbPhase = 0;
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
    const stride = 0.7 + Math.min(1, params.speedH / 1.6) * 0.5;
    this.phase = (this.phase + (params.speedH * dt * Math.PI * 2) / stride) % (Math.PI * 2);
    this.climbPhase = (this.climbPhase + dt * 3.2 * (params.climbRate ?? 0)) % (Math.PI * 2);

    const target = this.poseFor(params);
    const fade = FADE_IN[this.state];
    const k = this.from && fade > 0 ? smoothstep(this.stateTime / fade) : 1;
    const out = this.from && k < 1 ? blendPoses(this.from, target, k) : target;
    if (k >= 1) this.from = null;
    this.last = out;
    return out;
  }

  private poseFor(params: AnimParams): Pose {
    switch (this.state) {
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
        return climbPose(this.climbPhase, this.clock);
    }
  }
}
