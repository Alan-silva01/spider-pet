import { describe, expect, it } from "vitest";
import { POINT_HOLD_S, PULL_TIMEOUT_S, RELEASE_S, SHOOT_S, WebAction } from "./web";

const H = 160;
const run = (w: WebAction, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) w.update(1 / 60);
};

describe("teia", () => {
  it("modo puxar: lança, pede a puxada, segue o cursor e solta quando o Rust termina", () => {
    const w = new WebAction("pull", { x: 900, y: 300 }, { x: 400, y: 200 }, 0);
    expect(w.anim).toBe("web_shoot");
    run(w, SHOOT_S + 0.02);
    expect(w.phase).toBe("hold");
    expect(w.wantsPullStart).toBe(true);
    expect(w.anim).toBe("pull");

    // A ponta da teia acompanha o cursor real.
    w.cursor = { x: 650, y: 260 };
    w.update(1 / 60);
    const g = w.geometry(500, 1000, H);
    expect(g.line?.to).toEqual({ x: 650, y: 260 });
    expect(g.line?.pulling).toBe(true);

    w.pullFinished("done");
    expect(w.phase).toBe("release");
    run(w, RELEASE_S + 0.02);
    expect(w.phase).toBe("over");
    expect(w.outcome).toBe("done");
    expect(w.geometry(500, 1000, H).line).toBeNull();
  });

  it("a teia cresce da mão até o alvo ao ser lançada", () => {
    const w = new WebAction("point", { x: 900, y: 300 }, { x: 0, y: 0 }, 0);
    w.update(SHOOT_S * 0.1);
    const near = w.geometry(500, 1000, H).line!;
    w.update(SHOOT_S * 0.85);
    const far = w.geometry(500, 1000, H).line!;
    const d = (l: typeof near) => Math.hypot(l.to.x - l.from.x, l.to.y - l.from.y);
    expect(d(far)).toBeGreaterThan(d(near));
  });

  it("modo apontar: não pede puxada e solta sozinho", () => {
    const w = new WebAction("point", { x: 900, y: 300 }, { x: 0, y: 0 }, 0);
    run(w, SHOOT_S + POINT_HOLD_S + RELEASE_S + 0.1);
    expect(w.wantsPullStart).toBe(false);
    expect(w.phase).toBe("over");
    expect(w.outcome).toBe("point");
  });

  it("se o Rust recusar, vira apontar", () => {
    const w = new WebAction("pull", { x: 900, y: 300 }, { x: 400, y: 200 }, 0);
    run(w, SHOOT_S + 0.02);
    w.fallbackToPoint();
    run(w, POINT_HOLD_S + RELEASE_S + 0.1);
    expect(w.phase).toBe("over");
    expect(w.outcome).toBe("point");
  });

  it("solta sozinho se a puxada não responder", () => {
    const w = new WebAction("pull", { x: 900, y: 300 }, { x: 400, y: 200 }, 0);
    run(w, SHOOT_S + PULL_TIMEOUT_S + RELEASE_S + 0.1);
    expect(w.outcome).toBe("timeout");
    expect(w.phase).toBe("over");
  });

  it("mira para a direita usa o braço esquerdo (lado direito da tela)", () => {
    const w = new WebAction("point", { x: 900, y: 800 }, { x: 0, y: 0 }, 0);
    expect(w.geometry(500, 1000, H).aim.side).toBe("L");
    const v = new WebAction("point", { x: 100, y: 800 }, { x: 0, y: 0 }, 0);
    expect(v.geometry(500, 1000, H).aim.side).toBe("R");
  });
});

describe("arremesso antes da teia sair", () => {
  it("prepara o arremesso sem teia e só depois lança", () => {
    const w = new WebAction("point", { x: 900, y: 300 }, { x: 0, y: 0 }, 0.5);
    expect(w.phase).toBe("windup");
    expect(w.anim).toBe("web_shoot");
    w.update(0.3);
    expect(w.geometry(500, 800, 100).line).toBeNull();
    w.update(0.25);
    expect(w.phase).toBe("shoot");
    w.update(0.1);
    expect(w.geometry(500, 800, 100).line).not.toBeNull();
  });

  it("se você responder antes de ele soltar, a teia nem sai", () => {
    const w = new WebAction("pull", { x: 900, y: 300 }, { x: 400, y: 200 }, 0.5);
    w.update(0.2);
    w.abort();
    expect(w.phase).toBe("over");
    expect(w.geometry(500, 800, 100).line).toBeNull();
  });
});
