import { describe, expect, it } from "vitest";
import type { Layout, MonitorV } from "../config/types";
import { type Body, defaultParams, FIXED_DT, stepBody } from "../physics/body";
import { applyRope, predictLanding } from "../physics/rope";
import { World } from "../physics/world";
import { planSwing, SwingAction } from "./swing";

function mon(id: number, x: number, y: number, w: number, h: number, top = 25, bottom = 80): MonitorV {
  return {
    id, name: `M${id}`, scale: 1, cssPerV: 1, isPrimary: id === 0,
    bounds: { x, y, width: w, height: h },
    workArea: { x, y: y + top, width: w, height: h - top - bottom },
    physicalX: x, physicalY: y, physicalWidth: w, physicalHeight: h,
  };
}
const layout = (...ms: MonitorV[]): Layout => ({ monitors: ms, union: { x: 0, y: 0, width: 0, height: 0 }, referenceScale: 1 });

const H = 160;
const G = 1800;
const P = defaultParams(H, G);

/** Simula um balanço inteiro. Devolve o corpo final e o maior deslocamento num passo. */
function simulate(world: World, start: { x: number; y: number }, targetX: number) {
  const b: Body = { x: start.x, y: start.y, vx: 0, vy: 0, grounded: true, dir: 1 };
  const plan = planSwing(world, b, H, targetX);
  if (!plan) return null;
  const s = new SwingAction(plan, b, H, G);
  let maxStep = 0;
  let minY = Infinity;
  const phases = new Set<string>();
  for (let i = 0; i < 120 * 12 && !s.done; i++) {
    const px = b.x;
    const py = b.y;
    const ev = stepBody(b, s.input(b), world, P, FIXED_DT);
    s.after(b, ev, FIXED_DT);
    phases.add(s.phase);
    maxStep = Math.max(maxStep, Math.hypot(b.x - px, b.y - py));
    minY = Math.min(minY, b.y);
  }
  // Termina de cair, se precisar.
  for (let i = 0; i < 120 * 3 && !b.grounded; i++) stepBody(b, { targetVx: b.vx }, world, P);
  return { b, plan, maxStep, minY, phases, done: s.done };
}

describe("corda", () => {
  it("não deixa passar do comprimento e tira só a velocidade que estica", () => {
    const r = applyRope(0, 120, 50, 80, { ax: 0, ay: 0, length: 100 }, 0);
    expect(Math.hypot(r.x, r.y)).toBeCloseTo(100);
    expect(r.vy).toBeCloseTo(0); // a parte radial (para baixo) foi removida
    expect(r.vx).toBeCloseTo(50);
    const slack = applyRope(0, 50, 10, 10, { ax: 0, ay: 0, length: 100 }, 0);
    expect(slack.taut).toBe(false);
  });

  it("pêndulo conserva energia de forma plausível", () => {
    const world = new World(layout(mon(0, 0, 0, 4000, 3000, 0, 0)));
    const b: Body = { x: 1000 + 300, y: 500, vx: 0, vy: 0, grounded: false, dir: 1 };
    const rope = { ax: 1000, ay: 100, length: 500 };
    const energy = () => 0.5 * (b.vx ** 2 + b.vy ** 2) - G * b.y;
    const e0 = energy();
    let minE = e0;
    let maxE = e0;
    for (let i = 0; i < 120 * 3; i++) {
      stepBody(b, { targetVx: b.vx, rope }, world, P);
      minE = Math.min(minE, energy());
      maxE = Math.max(maxE, energy());
    }
    // Não ganha energia do nada e perde pouco (amortecimento + projeção).
    expect(maxE - e0).toBeLessThan(Math.abs(e0) * 0.02);
    expect(e0 - minE).toBeLessThan(Math.abs(e0) * 0.15);
  });

  it("previsão de pouso balístico", () => {
    // Do chão (y = 0) para cima a 100 v/s com g = 100: volta ao chão em 2 s.
    expect(predictLanding(0, 0, 10, -100, 100, 0)).toBeCloseTo(20);
  });
});

describe("balanço completo", () => {
  // MacBook típico: 1440 × 900, barra de menus 25, Dock 80 → chão em 820.
  const single = new World(layout(mon(0, 0, 0, 1440, 900)));

  it("atravessa a tela e pousa perto do destino, sem atravessar o chão nem teleportar", () => {
    const r = simulate(single, { x: 1150, y: 820 }, 300)!;
    expect(r).not.toBeNull();
    expect(r.done).toBe(true);
    expect([...r.phases]).toEqual(expect.arrayContaining(["swing", "flight", "done"]));
    expect(r.b.grounded).toBe(true);
    expect(r.b.y).toBe(820);
    expect(Math.abs(r.b.x - 300)).toBeLessThan(250);
    expect(r.maxStep).toBeLessThan(25); // nada de saltos de posição
    expect(r.minY - H).toBeGreaterThanOrEqual(25 - 0.01); // cabeça não passa do topo da área útil
  });

  it("vai para a direita também", () => {
    const r = simulate(single, { x: 250, y: 820 }, 1100)!;
    expect(r.b.y).toBe(820);
    expect(Math.abs(r.b.x - 1100)).toBeLessThan(250);
  });

  it("balança de um monitor para o outro", () => {
    const two = new World(layout(mon(0, 0, 0, 1440, 900), mon(1, 1440, 0, 1920, 1080)));
    const r = simulate(two, { x: 1100, y: 820 }, 2100)!;
    expect(r).not.toBeNull();
    expect(r.b.x).toBeGreaterThan(1440); // chegou no monitor 2
    expect(r.b.y).toBe(1000); // chão do monitor 2
    expect(r.maxStep).toBeLessThan(25);
  });

  it("pequeno, pula tão alto quanto no tamanho padrão (a gravidade não muda com o tamanho)", () => {
    const launch = (h: number) => {
      const b: Body = { x: 1150, y: 820, vx: 0, vy: 0, grounded: true, dir: 1 };
      const s = new SwingAction(planSwing(single, b, h, 300)!, b, h, G, null, 0);
      for (let i = 0; i < 120 && s.phase === "shoot"; i++) s.after(b, { landedSpeed: null } as never, FIXED_DT);
      return b.vy;
    };
    expect(launch(80)).toBeCloseTo(launch(160));
    expect(launch(240)).toBeLessThan(launch(160)); // maior: mais forte, como antes
  });

  it("não planeja balanço curto demais", () => {
    const b: Body = { x: 700, y: 820, vx: 0, vy: 0, grounded: true, dir: 1 };
    expect(planSwing(single, b, H, 800)).toBeNull();
  });
});
