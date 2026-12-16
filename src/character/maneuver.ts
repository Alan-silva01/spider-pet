// Manobra: algo que assume o controle do corpo por um tempo (balançar, escalar, zip).
// O controlador chama `input()` antes do passo de física (ou pula a física se
// `kinematic`), depois `after()`. Pura: os testes simulam manobras inteiras.

import type { Body, StepEvents, StepInput } from "../physics/body";
import type { World } from "../physics/world";
import type { WebLine } from "../renderer/frame";
import type { AnimParams, AnimState } from "./animator";

export interface Maneuver {
  readonly label: string;
  readonly done: boolean;
  /** Se verdadeiro, a manobra move o corpo sozinha neste passo (sem gravidade). */
  kinematic(): boolean;
  input(b: Body): StepInput;
  after(b: Body, ev: StepEvents, dt: number, world: World): void;
  anim(b: Body): AnimState;
  params(b: Body): Partial<AnimParams>;
  /** Para onde virar (rad); `null` = regra normal. */
  facing(b: Body): number | null;
  line(b: Body): WebLine | null;
  /** Dá para interromper agora (lembrete, dormir)? */
  interruptible(): boolean;
}

export const NO_EVENTS: StepEvents = { blocked: false, landedSpeed: null, leftGround: false, ropeTaut: false };
