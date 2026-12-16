import { describe, expect, it } from "vitest";
import { fromLocalCss, monitorAt, rectsIntersect, toLocalCss } from "./coords";
import type { Layout, MonitorV } from "./types";

function mon(id: number, x: number, y: number, w: number, h: number, cssPerV: number): MonitorV {
  const r = { x, y, width: w, height: h };
  return {
    id, name: `M${id}`, bounds: r, workArea: r, scale: 1, cssPerV, isPrimary: id === 0,
    physicalX: 0, physicalY: 0, physicalWidth: 0, physicalHeight: 0,
  };
}

// Mesmo cenário do teste Rust `windows_mixed_dpi_monitors_stay_adjacent`:
// 4K a 150% (principal) + 1080p a 100% à direita.
const layout: Layout = {
  monitors: [mon(0, 0, 0, 2560, 1440, 1), mon(1, 2560, 0, 1280, 720, 1.5)],
  union: { x: 0, y: 0, width: 3840, height: 1440 },
  referenceScale: 1.5,
};

describe("coords", () => {
  it("converte v para CSS local e volta", () => {
    const m = layout.monitors[1];
    const css = toLocalCss(m, { x: 2660, y: 100 });
    expect(css).toEqual({ x: 150, y: 150 });
    expect(fromLocalCss(m, css)).toEqual({ x: 2660, y: 100 });
  });

  it("a borda entre monitores pertence ao da direita, sem buraco", () => {
    expect(monitorAt(layout, { x: 2559.999, y: 10 })?.id).toBe(0);
    expect(monitorAt(layout, { x: 2560, y: 10 })?.id).toBe(1);
    expect(monitorAt(layout, { x: 9999, y: 10 })).toBeUndefined();
  });

  it("um corpo em cima da fronteira cruza os dois monitores", () => {
    const corpo = { x: 2500, y: 600, width: 120, height: 160 };
    expect(rectsIntersect(corpo, layout.monitors[0].bounds)).toBe(true);
    expect(rectsIntersect(corpo, layout.monitors[1].bounds)).toBe(true);
  });
});
