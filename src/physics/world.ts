// O "mundo" da física: os monitores, em unidades virtuais (v).
// Chãos (fim da área útil de cada monitor), bordas da área de trabalho e (marco 6)
// o TOPO das janelas abertas como plataformas de mão única: ele pousa e anda em cima,
// mas passa na frente delas andando no chão e as atravessa subindo.

import type { Layout, MonitorV, OsWindow } from "../config/types";

/** Pedaço visível do topo de uma janela onde dá para ficar em pé. */
export interface Platform {
  windowId: number;
  x1: number;
  x2: number;
  y: number;
}

/**
 * Topos visíveis das janelas (da frente para o fundo). Partes cobertas por janelas da
 * frente são removidas; só valem trechos com espaço para o corpo (`headroom`) abaixo
 * do topo da área útil e com pelo menos `minWidth` de largura.
 */
export function computePlatforms(windows: OsWindow[], layout: Layout, headroom: number, minWidth: number): Platform[] {
  const out: Platform[] = [];
  windows.forEach((w, i) => {
    const y = w.rect.y;
    // Trechos do topo dentro de monitores com espaço acima e acima do chão.
    let segs: [number, number][] = [];
    for (const m of layout.monitors) {
      const wa = m.workArea;
      if (y < wa.y + headroom || y > World.floorOf(m) - 2) continue;
      const a = Math.max(w.rect.x, m.bounds.x);
      const b = Math.min(w.rect.x + w.rect.width, m.bounds.x + m.bounds.width);
      if (b > a) segs.push([a, b]);
    }
    // Remove o que está coberto por janelas da frente.
    for (let j = 0; j < i && segs.length; j++) {
      const f = windows[j].rect;
      if (!(f.y <= y && f.y + f.height > y)) continue;
      segs = subtract(segs, f.x, f.x + f.width);
    }
    for (const [a, b] of segs) if (b - a >= minWidth) out.push({ windowId: w.id, x1: a, x2: b, y });
  });
  return out;
}

function subtract(segs: [number, number][], a: number, b: number): [number, number][] {
  const out: [number, number][] = [];
  for (const [s, e] of segs) {
    if (b <= s || a >= e) out.push([s, e]);
    else {
      if (a > s) out.push([s, a]);
      if (b < e) out.push([b, e]);
    }
  }
  return out;
}

/** Tolerância para considerar que o pé está "no" chão (v). */
export const FLOOR_EPSILON = 0.5;

export class World {
  /** Janelas da frente para o fundo (marco 6). */
  windows: OsWindow[] = [];
  platforms: Platform[] = [];

  constructor(public layout: Layout) {}

  /** Atualiza as janelas. `h` = altura do personagem (espaço mínimo acima do topo). */
  setWindows(windows: OsWindow[], h: number): void {
    this.windows = windows;
    this.platforms = computePlatforms(windows, this.layout, h * 1.05, h * 0.5);
  }

  /** Plataforma sob o pé (em pé nela), se houver. */
  platformAt(x: number, y: number): Platform | null {
    return this.platforms.find((p) => x >= p.x1 && x <= p.x2 && Math.abs(p.y - y) <= 1) ?? null;
  }

  /** Chão de um monitor: fim da área útil. */
  static floorOf(m: MonitorV): number {
    return m.workArea.y + m.workArea.height;
  }

  /** Monitores cuja faixa horizontal contém x. */
  private columnsAt(x: number): MonitorV[] {
    return this.layout.monitors.filter((m) => x >= m.bounds.x && x < m.bounds.x + m.bounds.width);
  }

  /**
   * Primeiro chão em x, a partir da altura `fromY` para baixo (y cresce para baixo).
   * Devolve `null` se não há monitor nessa coluna ou nenhum chão abaixo.
   */
  floorBelow(x: number, fromY: number, ignorePlatforms = false): number | null {
    let best: number | null = null;
    for (const m of this.columnsAt(x)) {
      const f = World.floorOf(m);
      if (f >= fromY - FLOOR_EPSILON && (best === null || f < best)) best = f;
    }
    if (!ignorePlatforms) {
      for (const p of this.platforms) {
        if (x >= p.x1 && x <= p.x2 && p.y >= fromY - FLOOR_EPSILON && (best === null || p.y < best)) best = p.y;
      }
    }
    return best;
  }

  /** O ponto (pé do personagem) está dentro de algum monitor? */
  isInside(x: number, y: number): boolean {
    // y - 1: o pé exatamente no fundo do monitor ainda conta como dentro.
    return this.columnsAt(x).some((m) => y - 1 >= m.bounds.y && y - 1 < m.bounds.y + m.bounds.height);
  }

  /**
   * Teto acima do ponto: topo da ÁREA ÚTIL do monitor (abaixo da barra de menus) mais
   * próximo acima de `y`, na coluna x. Usado como âncora da teia e como teto no voo.
   */
  ceilingAbove(x: number, y: number): number | null {
    let best: number | null = null;
    for (const m of this.columnsAt(x)) {
      const top = m.workArea.y;
      if (top < y && (best === null || top > best)) best = top;
    }
    return best;
  }

  /** Ponto de nascimento: chão do monitor principal, a 3/4 da largura. */
  spawnPoint(): { x: number; y: number } {
    const m = this.layout.monitors.find((mm) => mm.isPrimary) ?? this.layout.monitors[0];
    if (!m) return { x: 0, y: 0 };
    return { x: m.workArea.x + m.workArea.width * 0.75, y: World.floorOf(m) };
  }
}
