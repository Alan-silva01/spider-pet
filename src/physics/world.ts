// O "mundo" da física: os monitores, em unidades virtuais (v).
// No marco 2 só existem os chãos (fim da área útil de cada monitor) e as
// bordas externas da área de trabalho. Janelas abertas entram no marco 6.

import type { Layout, MonitorV } from "../config/types";

/** Tolerância para considerar que o pé está "no" chão (v). */
export const FLOOR_EPSILON = 0.5;

export class World {
  constructor(public layout: Layout) {}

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
  floorBelow(x: number, fromY: number): number | null {
    let best: number | null = null;
    for (const m of this.columnsAt(x)) {
      const f = World.floorOf(m);
      if (f >= fromY - FLOOR_EPSILON && (best === null || f < best)) best = f;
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
