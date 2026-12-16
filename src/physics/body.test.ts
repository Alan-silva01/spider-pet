import { describe, expect, it } from "vitest";
import type { Layout, MonitorV } from "../config/types";
import { type Body, defaultParams, FIXED_DT, Simulation, stepBody } from "./body";
import { World } from "./world";

function mon(id: number, x: number, y: number, w: number, h: number, floorOffset = 40): MonitorV {
  return {
    id, name: `M${id}`, scale: 1, cssPerV: 1, isPrimary: id === 0,
    bounds: { x, y, width: w, height: h },
    workArea: { x, y, width: w, height: h - floorOffset },
    physicalX: x, physicalY: y, physicalWidth: w, physicalHeight: h,
  };
}

function layout(...ms: MonitorV[]): Layout {
  return { monitors: ms, union: { x: 0, y: 0, width: 0, height: 0 }, referenceScale: 1 };
}

const H = 160;
const P = defaultParams(H, 1800);

function body(x: number, y: number, grounded = true): Body {
  return { x, y, vx: 0, vy: 0, grounded, dir: 1 };
}

function run(b: Body, world: World, targetVx: number, seconds: number) {
  const events = { blocked: 0, landed: [] as number[], left: 0 };
  for (let t = 0; t < seconds; t += FIXED_DT) {
    const ev = stepBody(b, { targetVx }, world, P);
    if (ev.blocked) events.blocked++;
    if (ev.landedSpeed !== null) events.landed.push(ev.landedSpeed);
    if (ev.leftGround) events.left++;
  }
  return events;
}

describe("física do corpo", () => {
  it("cai e pousa exatamente no chão, sem atravessar", () => {
    const w = new World(layout(mon(0, 0, 0, 1920, 1080)));
    const b = body(500, 100, false);
    const ev = run(b, w, 0, 3);
    expect(b.grounded).toBe(true);
    expect(b.y).toBe(1040);
    expect(ev.landed.length).toBe(1);
  });

  it("não atravessa o chão mesmo caindo muito rápido (varredura contínua)", () => {
    const w = new World(layout(mon(0, 0, 0, 1920, 1080)));
    const b = body(500, 1030, false);
    b.vy = 50_000; // limitado por maxFallSpeed, mas ainda maior que a distância até o chão
    stepBody(b, { targetVx: 0 }, w, P, 1 / 30);
    expect(b.y).toBe(1040);
    expect(b.grounded).toBe(true);
  });

  it("anda de um monitor para o vizinho de mesma altura sem salto", () => {
    const w = new World(layout(mon(0, 0, 0, 1920, 1080), mon(1, 1920, 0, 1920, 1080)));
    const b = body(1800, 1040);
    let maxJump = 0;
    let prev = b.x;
    for (let t = 0; t < 3; t += FIXED_DT) {
      stepBody(b, { targetVx: 120 }, w, P);
      maxJump = Math.max(maxJump, Math.abs(b.x - prev));
      prev = b.x;
    }
    expect(b.x).toBeGreaterThan(1920);
    expect(b.y).toBe(1040);
    expect(b.grounded).toBe(true);
    expect(maxJump).toBeLessThan(2); // 120 v/s × 1/120 s = 1 v por passo
  });

  it("cai ao passar para um monitor com chão mais baixo", () => {
    const w = new World(layout(mon(0, 0, 0, 1920, 1080), mon(1, 1920, 200, 1920, 1080)));
    const b = body(1880, 1040);
    const ev = run(b, w, 150, 3);
    expect(ev.left).toBe(1);
    expect(ev.landed.length).toBe(1);
    expect(b.y).toBe(1240);
  });

  it("trata degrau alto como parede", () => {
    const w = new World(layout(mon(0, 0, 200, 1920, 1080), mon(1, 1920, 0, 1920, 1080)));
    const b = body(1850, 1240);
    const ev = run(b, w, 150, 2);
    expect(ev.blocked).toBeGreaterThan(0);
    expect(b.x).toBeLessThan(1920);
    expect(b.y).toBe(1240);
  });

  it("para na borda externa da área de trabalho", () => {
    const w = new World(layout(mon(0, 0, 0, 1920, 1080)));
    const b = body(100, 1040);
    const ev = run(b, w, -200, 3);
    expect(ev.blocked).toBeGreaterThan(0);
    expect(b.x).toBeGreaterThan(0);
  });
});

describe("passo fixo", () => {
  it("o resultado não depende do FPS", () => {
    const w = new World(layout(mon(0, 0, 0, 1920, 1080)));
    const simulate = (fps: number) => {
      const sim = new Simulation();
      const b = body(500, 100, false);
      for (let i = 0; i < fps * 2; i++) sim.advance(1 / fps, (dt) => stepBody(b, { targetVx: 80 }, w, P, dt));
      return b;
    };
    const a = simulate(30);
    const c = simulate(60);
    expect(Math.abs(a.x - c.x)).toBeLessThan(1.5);
    expect(a.y).toBe(c.y);
  });

  it("limita quadros muito longos (app travado)", () => {
    const sim = new Simulation();
    expect(sim.advance(10, () => {})).toBe(30); // 0,25 s × 120 Hz
  });
});
