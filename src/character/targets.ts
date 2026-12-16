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
