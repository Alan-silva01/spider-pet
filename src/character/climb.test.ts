import { describe, expect, it } from "vitest";
import type { Layout, MonitorV, OsWindow } from "../config/types";
import { type Body, defaultParams, FIXED_DT, stepBody } from "../physics/body";
import { computePlatforms, World } from "../physics/world";
import { ClimbAction } from "./climb";
import { type Maneuver, NO_EVENTS } from "./maneuver";
import { planSwing, SwingAction } from "./swing";
import { climbCandidates, zipCandidates } from "./targets";
import { planZip, ZipAction } from "./zip";

function mon(id: number, x: number, y: number, w: number, h: number, top = 25, bottom = 80): MonitorV {
  return {
    id, name: `M${id}`, scale: 1, cssPerV: 1, isPrimary: id === 0,
    bounds: { x, y, width: w, height: h },
    workArea: { x, y: y + top, width: w, height: h - top - bottom },
    physicalX: x, physicalY: y, physicalWidth: w, physicalHeight: h,
  };
}
const layout = (...ms: MonitorV[]): Layout => ({ monitors: ms, union: { x: 0, y: 0, width: 0, height: 0 }, referenceScale: 1 });
const win = (id: number, x: number, y: number, w: number, h: number): OsWindow => ({ id, rect: { x, y, width: w, height: h } });

const H = 160;
const G = 1800;
const P = defaultParams(H, G);
const FLOOR = 820; // 900 − Dock 80

function run(world: World, b: Body, m: Maneuver, maxS = 20) {
  let maxStep = 0;
  const phases: string[] = [];
  for (let i = 0; i < maxS / FIXED_DT && !m.done; i++) {
    const px = b.x;
    const py = b.y;
    if (m.kinematic()) m.after(b, NO_EVENTS, FIXED_DT, world);
    else m.after(b, stepBody(b, m.input(b), world, P, FIXED_DT), FIXED_DT, world);
    const ph = (m as unknown as { phase: string }).phase;
    if (phases[phases.length - 1] !== ph) phases.push(ph);
    maxStep = Math.max(maxStep, Math.hypot(b.x - px, b.y - py));
  }
  return { maxStep, phases };
}

describe("plataformas (topo das janelas)", () => {
  const l = layout(mon(0, 0, 0, 1440, 900));

  it("topo visível vira plataforma; parte coberta por janela da frente sai", () => {
    // Janela 1 na frente cobre o meio do topo da janela 2.
    const ps = computePlatforms([win(1, 500, 300, 200, 300), win(2, 300, 400, 700, 300)], l, H * 1.05, H * 0.5);
    const of2 = ps.filter((p) => p.windowId === 2).map((p) => [p.x1, p.x2]);
    expect(of2).toEqual([[300, 500], [700, 1000]]);
    expect(ps.find((p) => p.windowId === 1)).toMatchObject({ x1: 500, x2: 700, y: 300 });
  });

  it("janela maximizada (topo colado na barra de menus) não vira plataforma", () => {
    expect(computePlatforms([win(1, 0, 25, 1440, 795)], l, H * 1.05, H * 0.5)).toEqual([]);
  });

  it("de mão única: anda no chão passando na frente, mas pousa em cima caindo", () => {
    const world = new World(l);
    world.setWindows([win(1, 400, 500, 500, 300)], H);
    // Andando no chão por baixo da janela: não bate.
    const walker: Body = { x: 200, y: FLOOR, vx: 0, vy: 0, grounded: true, dir: 1 };
    for (let i = 0; i < 120 * 4; i++) stepBody(walker, { targetVx: 200 }, world, P);
    expect(walker.x).toBeGreaterThan(900);
    expect(walker.y).toBe(FLOOR);
    // Caindo de cima: para no topo.
    const faller: Body = { x: 600, y: 300, vx: 0, vy: 0, grounded: false, dir: 1 };
    for (let i = 0; i < 120 * 2; i++) stepBody(faller, { targetVx: 0 }, world, P);
    expect(faller.y).toBe(500);
    expect(faller.grounded).toBe(true);
    // Andando em cima até a beira: cai no chão.
    for (let i = 0; i < 120 * 4; i++) stepBody(faller, { targetVx: 200 }, world, P);
    expect(faller.y).toBe(FLOOR);
  });
});

describe("escalada", () => {
  it("sobe pela lateral de uma janela e fica em pé no topo", () => {
    const world = new World(layout(mon(0, 0, 0, 1440, 900)));
    world.setWindows([win(7, 700, 400, 500, FLOOR - 400)], H);
    const b: Body = { x: 300, y: FLOOR, vx: 0, vy: 0, grounded: true, dir: 1 };
    const cands = climbCandidates(world, b, H, P.stepUp);
    const left = cands.find((c) => c.windowId === 7 && c.dir === 1)!;
    expect(left).toBeDefined();
    const m = new ClimbAction({ ...left, hangY: -Infinity, hangS: 1, exit: "jump" }, H, P);
    const r = run(world, b, m);
    expect(r.phases).toEqual(["approach", "climb", "over", "done"]);
    expect(b.grounded).toBe(true);
    expect(b.y).toBe(400);
    expect(b.x).toBeGreaterThan(700);
    expect(r.maxStep).toBeLessThan(10);
  });

  it("na borda da tela sobe, fica pendurado e pula de volta para o chão", () => {
    const world = new World(layout(mon(0, 0, 0, 1440, 900)));
    const b: Body = { x: 1200, y: FLOOR, vx: 0, vy: 0, grounded: true, dir: 1 };
    const edge = climbCandidates(world, b, H, P.stepUp).find((c) => c.windowId === null && c.dir === 1)!;
    expect(edge.wallX).toBe(1440);
    const m = new ClimbAction({ ...edge, hangY: 450, hangS: 0.5, exit: "jump" }, H, P);
    const r = run(world, b, m);
    expect(r.phases).toEqual(["approach", "climb", "hang", "drop", "done"]);
    expect(b.y).toBe(FLOOR);
    expect(b.x).toBeLessThan(1440);
  });

  it("degrau entre monitores: sobe do mais baixo para o chão do mais alto", () => {
    // Esquerda: 1440×900 (chão 820). Direita: 1920×1080 (chão 1000).
    const world = new World(layout(mon(0, 0, 0, 1440, 900), mon(1, 1440, 0, 1920, 1080)));
    const b: Body = { x: 1700, y: 1000, vx: 0, vy: 0, grounded: true, dir: -1 };
    const wall = climbCandidates(world, b, H, P.stepUp).find((c) => c.dir === -1)!;
    expect(wall.wallX).toBe(1440);
    const m = new ClimbAction({ ...wall, hangY: -Infinity, hangS: 1, exit: "jump" }, H, P);
    run(world, b, m);
    expect(b.x).toBeLessThan(1440);
    expect(b.y).toBe(820);
    expect(b.grounded).toBe(true);
  });

  it("não escala janela que não desce até perto do chão", () => {
    const world = new World(layout(mon(0, 0, 0, 1440, 900)));
    world.setWindows([win(3, 700, 200, 400, 300)], H); // termina em 500, bem acima do pé (820)
    const b: Body = { x: 300, y: FLOOR, vx: 0, vy: 0, grounded: true, dir: 1 };
    expect(climbCandidates(world, b, H, P.stepUp).some((c) => c.windowId === 3)).toBe(false);
  });
});

describe("zip", () => {
  it("lança a teia e é puxado até o topo da janela, sem teleporte", () => {
    const world = new World(layout(mon(0, 0, 0, 1440, 900)));
    world.setWindows([win(5, 600, 380, 600, 300)], H);
    const b: Body = { x: 300, y: FLOOR, vx: 0, vy: 0, grounded: true, dir: 1 };
    const to = zipCandidates(world, b, H)[0];
    expect(to.y).toBe(380);
    const plan = planZip(world, b, H, to)!;
    const r = run(world, b, new ZipAction(plan, b, H));
    expect(r.phases).toEqual(["shoot", "zip", "done"]);
    expect(b.y).toBe(380);
    expect(b.grounded).toBe(true);
    expect(world.platformAt(b.x, b.y)?.windowId).toBe(5);
    expect(r.maxStep).toBeLessThan(25);
  });

  it("não dá zip para baixo nem longe demais", () => {
    const world = new World(layout(mon(0, 0, 0, 1440, 900)));
    const b: Body = { x: 300, y: 400, vx: 0, vy: 0, grounded: true, dir: 1 };
    expect(planZip(world, b, H, { x: 500, y: 700 })).toBeNull();
    expect(planZip(world, { ...b, y: FLOOR }, H, { x: 300 + 9 * H + 200, y: 300 })).toBeNull();
  });
});

describe("balanço com janelas", () => {
  it("passa na frente das janelas pendurado (não engancha no topo delas)", () => {
    const world = new World(layout(mon(0, 0, 0, 1440, 900)));
    world.setWindows([win(1, 500, 600, 400, 200)], H);
    const b: Body = { x: 1150, y: FLOOR, vx: 0, vy: 0, grounded: true, dir: -1 };
    const plan = planSwing(world, b, H, 250)!;
    const s = new SwingAction(plan, b, H, G);
    const r = run(world, b, s);
    expect(r.phases).toContain("flight");
    expect(b.grounded).toBe(true);
  });
});

describe("descer da parede", () => {
  it("desce num fio de teia até perto do chão e pousa", async () => {
    const { RappelAction } = await import("./rappel");
    const world = new World(layout(mon(0, 0, 0, 1440, 900)));
    const b: Body = { x: 1440 - 0.28 * H, y: 400, vx: 0, vy: 0, grounded: false, dir: 1 };
    const m = new RappelAction(b, 1, H, world);
    expect(m.anchor.y).toBeLessThan(400 - H); // fio preso acima da cabeça
    const r = run(world, b, m);
    expect(r.phases).toEqual(["shoot", "out", "lower", "drop", "done"]);
    expect(b.grounded).toBe(true);
    expect(b.y).toBe(FLOOR);
    expect(b.x).toBeLessThan(1440 - 0.28 * H); // afastou da parede
    expect(r.maxStep).toBeLessThan(10);
  });

  it("sai balançando da parede para dentro da tela", () => {
    const world = new World(layout(mon(0, 0, 0, 1440, 900)));
    const b: Body = { x: 1440 - 0.28 * H, y: 450, vx: 0, vy: 0, grounded: false, dir: 1 };
    const plan = planSwing(world, b, H, 1440 - 6 * H)!;
    expect(plan).not.toBeNull();
    const s = new SwingAction(plan, b, H, G, 1);
    const y0 = b.y;
    // Lançando: não cai da parede.
    for (let i = 0; i < 10; i++) {
      if (s.kinematic()) s.after(b, NO_EVENTS, FIXED_DT, world);
    }
    expect(b.y).toBe(y0);
    run(world, b, s);
    expect(b.grounded).toBe(true);
    expect(b.x).toBeLessThan(1440 - 2 * H);
  });
});
