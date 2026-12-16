// Conversões entre o espaço virtual (v) e os pixels CSS de cada janela.
// A física sempre trabalha em v; só a hora de desenhar converte.
// Mesma fórmula de `Layout::to_local_css` no Rust.

import type { Layout, MonitorV, RectV } from "./types";

export interface Point {
  x: number;
  y: number;
}

/** v → pixels CSS locais da janela do monitor `m`. */
export function toLocalCss(m: MonitorV, p: Point): Point {
  return { x: (p.x - m.bounds.x) * m.cssPerV, y: (p.y - m.bounds.y) * m.cssPerV };
}

/** Pixels CSS locais da janela do monitor `m` → v. */
export function fromLocalCss(m: MonitorV, p: Point): Point {
  return { x: p.x / m.cssPerV + m.bounds.x, y: p.y / m.cssPerV + m.bounds.y };
}

export function rectContains(r: RectV, p: Point): boolean {
  return p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
}

/** Monitor que contém o ponto (em v). */
export function monitorAt(layout: Layout, p: Point): MonitorV | undefined {
  return layout.monitors.find((m) => rectContains(m.bounds, p));
}

/** Retângulos se cruzam? Usado para decidir se uma janela precisa desenhar algo que encosta nela. */
export function rectsIntersect(a: RectV, b: RectV): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
