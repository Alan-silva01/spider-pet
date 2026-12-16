// "IA de movimento" simples (seção 8.3), sem nada externo: escolhe para onde balançar.
// Alvos interessantes: o meio de OUTRO monitor (preferido) e o lado oposto do monitor
// atual. Pesos favorecem alvos longe; um sorteio evita ficar previsível.

import type { Body } from "../physics/body";
import { World } from "../physics/world";
import type { Rng } from "./behavior";

export function swingCandidates(world: World, body: Body, h: number): { x: number; weight: number }[] {
  const out: { x: number; weight: number }[] = [];
  for (const m of world.layout.monitors) {
    const wa = m.workArea;
    const here = body.x >= m.bounds.x && body.x < m.bounds.x + m.bounds.width;
    const points = here ? [wa.x + wa.width * 0.15, wa.x + wa.width * 0.85] : [wa.x + wa.width * 0.5, wa.x + wa.width * 0.25, wa.x + wa.width * 0.75];
    for (const x of points) {
      const d = Math.abs(x - body.x);
      if (d < 3 * h) continue;
      out.push({ x, weight: (here ? 1 : 2.5) * Math.min(3, d / (4 * h)) });
    }
  }
  return out;
}

export function chooseSwingTarget(world: World, body: Body, h: number, rng: Rng = Math.random): number | null {
  const c = swingCandidates(world, body, h);
  if (c.length === 0) return null;
  const total = c.reduce((s, x) => s + x.weight, 0);
  let roll = rng() * total;
  for (const x of c) {
    roll -= x.weight;
    if (roll < 0) return x.x;
  }
  return c[c.length - 1].x;
}

// ------------------------------------------------------------------ marco 6

/** Chão contínuo a partir de x, na altura y, até onde dá para andar (no sentido dir). */
function walkableUntil(world: World, x: number, y: number, dir: 1 | -1, stepUp: number, maxDist: number): number {
  const step = 6;
  let cur = x;
  for (let d = step; d <= maxDist; d += step) {
    const nx = x + dir * d;
    const f = world.floorBelow(nx, y - stepUp);
    if (!world.isInside(nx, y - 1) || f === null || Math.abs(f - y) > stepUp) break;
    cur = nx;
  }
  return cur;
}

export interface ClimbTarget {
  wallX: number;
  dir: 1 | -1;
  windowId: number | null;
}

/**
 * Paredes que dá para escalar a partir de onde ele está, andando no mesmo chão:
 * as bordas da tela (onde a tela acaba) e as laterais de janelas que descem até perto
 * do chão, cujo topo tem lugar para ficar em pé.
 */
export function climbCandidates(world: World, b: Body, h: number, stepUp: number, maxDist = 1400): ClimbTarget[] {
  const out: ClimbTarget[] = [];
  const halfW = h * 0.18;
  const reach: Record<1 | -1, number> = {
    1: walkableUntil(world, b.x, b.y, 1, stepUp, maxDist),
    [-1]: walkableUntil(world, b.x, b.y, -1, stepUp, maxDist),
  } as Record<1 | -1, number>;

  // Bordas da tela: no fim do chão andável, a tela acaba (não é um buraco).
  for (const dir of [1, -1] as const) {
    const end = reach[dir];
    const beyond = end + dir * 8;
    if (!world.isInside(beyond, b.y - h * 0.5) && world.isInside(end, b.y - h)) {
      // A borda exata é a do monitor onde ele está.
      const m = world.layout.monitors.find((mm) => end >= mm.bounds.x && end < mm.bounds.x + mm.bounds.width);
      if (m) out.push({ wallX: dir === 1 ? m.bounds.x + m.bounds.width : m.bounds.x, dir, windowId: null });
    }
  }

  // Laterais de janelas.
  world.windows.forEach((w, i) => {
    const r = w.rect;
    const top = r.y;
    const bottom = r.y + r.height;
    if (top > b.y - h * 1.2 || bottom < b.y - h * 0.5) return; // não começa perto do pé ou é baixa demais
    for (const [wallX, dir] of [[r.x, 1], [r.x + r.width, -1]] as const) {
      const stand = wallX - dir * (halfW + 1);
      if (!(Math.min(reach[-1], reach[1]) <= stand && stand <= Math.max(reach[-1], reach[1]))) continue;
      // A lateral precisa estar visível (nenhuma janela da frente cobrindo no meio do caminho).
      const midY = (Math.max(top, b.y - h * 2) + b.y) / 2;
      const covered = world.windows.slice(0, i).some((f) =>
        f.rect.x <= wallX + 1 && f.rect.x + f.rect.width >= wallX - 1 && f.rect.y <= midY && f.rect.y + f.rect.height >= midY);
      if (covered) continue;
      // E precisa ter onde pisar no topo, logo depois da borda.
      const px = wallX + dir * halfW * 1.6;
      if (!world.platforms.some((p) => p.windowId === w.id && px >= p.x1 && px <= p.x2)) continue;
      out.push({ wallX, dir, windowId: w.id });
    }
  });
  return out;
}

/** Pontos no topo das janelas (mais altos que ele) para onde dá para dar um zip. */
export function zipCandidates(world: World, b: Body, h: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const p of world.platforms) {
    if (p.y > b.y - 1.2 * h) continue;
    const margin = Math.min(h * 0.4, (p.x2 - p.x1) / 2);
    const x = Math.min(p.x2 - margin, Math.max(p.x1 + margin, b.x));
    if (Math.hypot(x - b.x, p.y - b.y) > 9 * h) continue;
    out.push({ x, y: p.y });
  }
  return out;
}

export function pickRandom<T>(items: T[], rng: Rng = Math.random): T | null {
  return items.length ? items[Math.floor(rng() * items.length) % items.length] : null;
}
