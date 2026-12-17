import { describe, expect, it } from "vitest";
import { Animator } from "./animator";
import { Behavior, type ActionKind } from "./behavior";
import { aimFor, blendPoses, idlePose, JOINTS, locomotionPose, sleepPose } from "./pose";

/** Gerador pseudoaleatório determinístico (mulberry32) para os testes. */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("poses", () => {
  it("mistura nas pontas devolve as próprias poses", () => {
    const a = idlePose(1);
    const b = sleepPose(1);
    expect(blendPoses(a, b, 0)).toEqual(a);
    expect(blendPoses(a, b, 1)).toEqual(b);
  });

  it("todas as juntas existem em todas as poses", () => {
    for (const p of [idlePose(0), locomotionPose(1, 0.5, 0), sleepPose(0)]) {
      for (const j of JOINTS) expect(p.joints[j]).toHaveLength(3);
    }
  });
});

describe("animador", () => {
  it("transição é contínua (sem salto de pose)", () => {
    const anim = new Animator();
    const params = { speedH: 0, landImpact: 0 };
    let prev = anim.update(1 / 60, params);
    anim.stateTime = 10;
    anim.request("sleep");
    let maxDelta = 0;
    for (let i = 0; i < 60; i++) {
      const p = anim.update(1 / 60, params);
      for (const j of JOINTS) {
        for (let k = 0; k < 3; k++) maxDelta = Math.max(maxDelta, Math.abs(p.joints[j][k] - prev.joints[j][k]));
      }
      prev = p;
    }
    expect(maxDelta).toBeLessThan(0.2); // radianos por quadro a 60 fps
  });

  it("respeita o tempo mínimo no estado", () => {
    const anim = new Animator();
    anim.request("land", true);
    expect(anim.request("idle")).toBe(false);
    anim.update(0.5, { speedH: 0, landImpact: 1 });
    expect(anim.request("idle")).toBe(true);
  });

  it("a fase dos passos avança com a velocidade, não com o tempo", () => {
    const anim = new Animator();
    anim.request("locomotion", true);
    anim.update(1, { speedH: 0, landImpact: 0 });
    expect(anim.phase).toBe(0);
    anim.update(0.1, { speedH: 0.5, landImpact: 0 });
    expect(anim.phase).toBeGreaterThan(0);
  });
});

describe("comportamento", () => {
  it("nunca repete a mesma ação três vezes seguidas", () => {
    const b = new Behavior(seeded(42));
    const seq: ActionKind[] = [];
    for (let i = 0; i < 500; i++) seq.push(b.next().kind);
    for (let i = 2; i < seq.length; i++) {
      expect(seq[i] === seq[i - 1] && seq[i] === seq[i - 2]).toBe(false);
    }
    // E usa todas as ações (parado, andar, correr, balançar, escalar, zip e dançar).
    expect(new Set(seq).size).toBe(7);
  });

  it("depois de bater numa borda, vai para o outro lado", () => {
    const b = new Behavior(seeded(7));
    for (let i = 0; i < 20; i++) {
      b.blocked(1);
      let a = b.next();
      while (a.kind === "idle" || a.kind === "dance") a = b.next();
      // A primeira ação com movimento depois do bloqueio vai para a esquerda.
      expect(a.dir).toBe(-1);
    }
  });
});

describe("mira da teia", () => {
  it("aponta o braço para o lado certo", () => {
    expect(aimFor(1, 0).angle).toBeCloseTo(Math.PI / 2); // direita
    expect(aimFor(1, 0).side).toBe("L");
    expect(Math.abs(aimFor(0, -1).angle)).toBeCloseTo(Math.PI); // para cima (y da tela para baixo)
    expect(aimFor(-1, 0).angle).toBeCloseTo(-Math.PI / 2); // esquerda
    expect(aimFor(-1, 0).side).toBe("R");
    expect(aimFor(0, 1).angle).toBeCloseTo(0); // para baixo
  });
});
