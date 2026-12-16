// Animações do Mixamo já transferidas para o esqueleto do Teia (tools/bake-mixamo.mjs).
// Só números: rotações das articulações e deslocamento da raiz, 30 quadros/s.
// Se o arquivo não tiver um clipe, o animador usa a pose procedural (pose.ts).

import data from "./clips/mixamo.json";
import { JOINTS, type Pose } from "./pose";

export interface Clip {
  name: string;
  fps: number;
  loop: boolean;
  duration: number;
  /** Andar/correr: quanto o corpo avança por ciclo (alturas). */
  strideH?: number;
  /** Escada: quanto sobe por segundo (alturas/s). */
  climbSpeedH?: number;
  /** Arremesso: segundos até a mão soltar (a teia sai nessa hora). */
  releaseS?: number;
  /** Por quadro: [offset x,y,z, depois x,y,z de cada articulação na ordem JOINTS]. */
  frames: number[][];
}

export type ClipName =
  | "idle" | "walk" | "run" | "fall" | "land_hard" | "land_soft" | "wave" | "drink" | "sleep"
  | "celebrate" | "sad" | "stretch" | "dance" | "climb" | "hang" | "throw";

const ALL = data as unknown as Partial<Record<ClipName, Clip>>;

export function clip(name: ClipName): Clip | undefined {
  const c = ALL[name];
  return c && c.frames.length > 1 ? c : undefined;
}

/** Diferença de ângulo pelo caminho mais curto (evita girar 360° entre quadros). */
function lerpAngle(a: number, b: number, k: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * k;
}

/**
 * Pose do clipe no tempo t (s). Em laço, o último quadro é igual ao primeiro.
 * Fora do laço, fica parado no último quadro.
 */
export function sampleClip(c: Clip, t: number, loop = c.loop): Pose {
  const n = c.frames.length;
  let f = t * c.fps;
  if (loop) {
    const span = n - 1;
    f = ((f % span) + span) % span;
  } else {
    f = Math.max(0, Math.min(n - 1, f));
  }
  const i0 = Math.floor(f);
  const i1 = Math.min(n - 1, i0 + 1);
  const k = f - i0;
  const a = c.frames[i0];
  const b = c.frames[i1];
  const pose: Pose = { offset: [0, 0, 0], joints: {} as Pose["joints"] };
  for (let i = 0; i < 3; i++) pose.offset[i] = a[i] + (b[i] - a[i]) * k;
  JOINTS.forEach((j, ji) => {
    const o = 3 + ji * 3;
    pose.joints[j] = [lerpAngle(a[o], b[o], k), lerpAngle(a[o + 1], b[o + 1], k), lerpAngle(a[o + 2], b[o + 2], k)];
  });
  return pose;
}

/** Espelha a pose (esquerda ↔ direita): o arremesso feito com a outra mão. */
export function mirrorPose(p: Pose): Pose {
  const out: Pose = { offset: [-p.offset[0], p.offset[1], p.offset[2]], joints: {} as Pose["joints"] };
  for (const j of JOINTS) {
    const other = (j.endsWith("L") ? `${j.slice(0, -1)}R` : j.endsWith("R") ? `${j.slice(0, -1)}L` : j) as typeof j;
    const e = p.joints[j];
    out.joints[other] = [e[0], -e[1], -e[2]];
  }
  return out;
}

/** O arremesso do Mixamo roda um pouco mais rápido que o original (fica mais "herói"). */
export const THROW_RATE = 1.3;

/**
 * Tempo até a teia sair da mão (s), já na velocidade do app. 0 sem o clipe: a pose
 * procedural lança na hora.
 */
export function throwWindup(): number {
  const c = clip("throw");
  return c?.releaseS ? c.releaseS / THROW_RATE : 0;
}
