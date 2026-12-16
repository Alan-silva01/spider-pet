// Corda da teia: restrição de distância máxima (pêndulo) e previsão de pouso.
//
// A corda prende o PÉ do corpo físico a uma âncora, com comprimento `length`
// (= comprimento da teia + altura do personagem, porque a mão fica ~1 h acima do pé
// quando ele está pendurado). Corda não empurra: só puxa quando esticada.
//
// Projeção de posição + correção de velocidade (sem mola): a energia se conserva
// de forma plausível; um amortecimento pequeno evita balançar para sempre.

export interface Rope {
  ax: number;
  ay: number;
  /** Distância máxima âncora → pé (v). */
  length: number;
}

/** Amortecimento por segundo da velocidade enquanto pendurado. */
export const ROPE_DAMPING = 0.04;

/**
 * Aplica a corda à posição (x, y) e velocidade (vx, vy). Devolve os valores corrigidos.
 * Se o pé está mais longe que `length`, volta para o círculo e tira a parte da
 * velocidade que esticaria a corda.
 */
export function applyRope(
  x: number, y: number, vx: number, vy: number, rope: Rope, dt: number,
): { x: number; y: number; vx: number; vy: number; taut: boolean } {
  const dx = x - rope.ax;
  const dy = y - rope.ay;
  const dist = Math.hypot(dx, dy);
  const damp = 1 - ROPE_DAMPING * dt;
  if (dist <= rope.length || dist < 1e-6) return { x, y, vx: vx * damp, vy: vy * damp, taut: false };
  const nx = dx / dist;
  const ny = dy / dist;
  const px = rope.ax + nx * rope.length;
  const py = rope.ay + ny * rope.length;
  const vn = vx * nx + vy * ny;
  // Só remove a componente que afasta da âncora (corda não empurra).
  const cvx = vn > 0 ? vx - vn * nx : vx;
  const cvy = vn > 0 ? vy - vn * ny : vy;
  return { x: px, y: py, vx: cvx * damp, vy: cvy * damp, taut: true };
}

/** Ângulo da corda em relação à vertical (0 = pendurado reto; positivo = âncora à direita do pé). */
export function ropeAngle(x: number, y: number, ax: number, ay: number): number {
  return Math.atan2(ax - x, y - ay);
}

/**
 * Onde o corpo tocaria `floorY` se soltasse agora (voo balístico, sem resistência do ar).
 * Se já está abaixo do chão, devolve o x atual.
 */
export function predictLanding(x: number, y: number, vx: number, vy: number, g: number, floorY: number): number {
  const dyToFloor = floorY - y;
  if (dyToFloor <= 0 && vy >= 0) return x;
  const disc = vy * vy + 2 * g * dyToFloor;
  if (disc < 0) return x;
  const t = (-vy + Math.sqrt(disc)) / g;
  return x + vx * Math.max(0, t);
}
