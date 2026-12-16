// Confere, no MODELO 3D do Teia, que as animações do Mixamo transferidas fazem sentido:
// pés no chão, mão na boca ao beber, mãos para cima ao acenar, deitado ao dormir...

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { clip, type ClipName, sampleClip } from "./clips";
import { buildHero } from "./hero-model";
import { HAND_H } from "./swing";

const hero = buildHero();
const holder = new THREE.Group();
holder.add(hero.root);

function at(name: ClipName, t: number) {
  const c = clip(name)!;
  hero.applyPose(sampleClip(c, t));
  holder.updateMatrixWorld(true);
  const p = (j: keyof typeof hero.joints) => hero.joints[j].getWorldPosition(new THREE.Vector3());
  return p;
}

describe("animações do Mixamo no Teia", () => {
  it("todas as animações esperadas existem", () => {
    for (const n of ["idle", "walk", "run", "fall", "land_hard", "land_soft", "wave", "drink", "sleep", "celebrate", "sad", "stretch", "dance", "climb", "hang"] as ClipName[]) {
      expect(clip(n), n).toBeDefined();
    }
  });

  it("em pé (parado, andando, correndo, acenando...): um pé sempre no chão e a cabeça em cima", () => {
    for (const n of ["idle", "walk", "run", "wave", "drink", "sad", "stretch"] as ClipName[]) {
      const c = clip(n)!;
      for (let i = 0; i <= 8; i++) {
        const p = at(n, (c.duration * i) / 8);
        const low = Math.min(p("footL").y, p("footR").y);
        // Tornozelo fica ~0,04 acima do chão.
        expect(low, `${n} t=${i}/8 pé em ${low.toFixed(3)}`).toBeGreaterThan(-0.05);
        expect(low, `${n} t=${i}/8 pé em ${low.toFixed(3)}`).toBeLessThan(0.12);
        expect(p("head").y, n).toBeGreaterThan(p("hips").y + 0.2);
      }
    }
  });

  it("andando, os pés se alternam (cada um vai à frente)", () => {
    const c = clip("walk")!;
    let maxDiff = -1;
    let minDiff = 1;
    for (let i = 0; i < 16; i++) {
      const p = at("walk", (c.duration * i) / 16);
      const d = p("footL").z - p("footR").z;
      maxDiff = Math.max(maxDiff, d);
      minDiff = Math.min(minDiff, d);
    }
    expect(maxDiff).toBeGreaterThan(0.1);
    expect(minDiff).toBeLessThan(-0.1);
  });

  it("acenando, as mãos sobem acima da cabeça", () => {
    const p = at("wave", 1.2);
    expect(Math.max(p("handL").y, p("handR").y)).toBeGreaterThan(p("head").y);
  });

  it("bebendo, a mão DIREITA (a do copo) chega perto da boca", () => {
    const c = clip("drink")!;
    let best = 9;
    for (let i = 0; i <= 20; i++) {
      const p = at("drink", (c.duration * i) / 20);
      best = Math.min(best, p("handR").distanceTo(p("head")));
    }
    expect(best).toBeLessThan(0.2);
  });

  it("dormindo, está deitado", () => {
    const p = at("sleep", 1);
    expect(p("head").y).toBeLessThan(0.3);
  });

  it("pendurado, as mãos ficam acima da cabeça, onde a teia prende", () => {
    const p = at("hang", 0.5);
    const hand = (p("handL").y + p("handR").y) / 2;
    expect(hand).toBeGreaterThan(p("head").y);
    expect(Math.abs(hand - HAND_H)).toBeLessThan(0.15);
  });

  it("escada: no lugar (sem subir sozinho) e com velocidade de subida medida", () => {
    const c = clip("climb")!;
    expect(c.climbSpeedH).toBeGreaterThan(0.1);
    const ys = [0, 0.25, 0.5, 0.75].map((k) => at("climb", c.duration * k)("hips").y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.15);
  });

  it("andar e correr têm a passada medida (pés não patinam)", () => {
    expect(clip("walk")!.strideH).toBeGreaterThan(0.5);
    expect(clip("run")!.strideH).toBeGreaterThan(clip("walk")!.strideH!);
  });
});

describe("escalada com a escada do Mixamo", () => {
  for (const dir of [1, -1] as const) {
    it(`olha para a parede e a mão chega na borda (parede à ${dir === 1 ? "direita" : "esquerda"})`, async () => {
      const { climbFacing } = await import("./climb");
      const c = clip("climb")!;
      const facing = new THREE.Group();
      facing.add(hero.root);
      facing.rotation.y = climbFacing(dir);
      let reach = 0;
      for (let i = 0; i < 12; i++) {
        hero.applyPose(sampleClip(c, (c.duration * i) / 12));
        facing.updateMatrixWorld(true);
        // Para onde o peito aponta (eixo +Z do peito) na tela.
        const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(hero.joints.chest.getWorldQuaternion(new THREE.Quaternion()));
        expect(Math.sign(fwd.x), "peito virado para a parede").toBe(dir);
        expect(Math.abs(fwd.z), "de perfil (não de frente nem de costas)").toBeLessThan(0.5);
        for (const h of ["handL", "handR"] as const) reach = Math.max(reach, dir * hero.joints[h].getWorldPosition(new THREE.Vector3()).x);
      }
      // Centro da mão a ~0,21–0,24 da linha do corpo; a parede fica a 0,24 (a luva encosta).
      expect(reach).toBeGreaterThan(0.2);
      expect(reach).toBeLessThan(0.26);
      holder.add(hero.root);
    });
  }
});

describe("lançar a teia (Goalie Throw)", () => {
  for (const side of [1, -1] as const) {
    it(`gira o braço por trás e solta na frente, acima do ombro (alvo à ${side === 1 ? "direita" : "esquerda"})`, async () => {
      const { mirrorPose, THROW_RATE, throwWindup } = await import("./clips");
      const { HandProbe } = await import("./hand-probe");
      const c = clip("throw")!;
      const probe = new HandProbe();
      // Como no app: de perfil para o alvo; alvo à esquerda → espelhado, lança com a outra mão.
      const handAt = (t: number) => {
        const raw = sampleClip(c, t * THROW_RATE);
        const hands = probe.hands(0, 0, 1, side * (Math.PI / 2), side === 1 ? raw : mirrorPose(raw));
        const h = side === 1 ? hands.R : hands.L;
        return { fwd: side * h.x, up: -h.y };
      };
      const rel = throwWindup();
      expect(rel).toBeGreaterThan(0.3);
      expect(rel).toBeLessThan(0.7);
      // Preparando: a mão do arremesso vai para trás do corpo.
      const back = Math.min(...[0.1, 0.2, 0.3].map((k) => handAt(rel * k * 2).fwd));
      expect(back).toBeLessThan(-0.15);
      // Soltando: mão acima do ombro (~0,8) e indo para a frente, na direção do alvo.
      const at = handAt(rel);
      const after = handAt(rel + 0.08);
      expect(at.up).toBeGreaterThan(0.75);
      expect(after.fwd).toBeGreaterThan(at.fwd);
      expect(after.fwd).toBeGreaterThan(0);
      probe.dispose();
    });
  }

  it("pendurado, as duas mãos medidas ficam perto do ponto da corda (HAND_H)", async () => {
    const { HandProbe } = await import("./hand-probe");
    const probe = new HandProbe();
    const hands = probe.hands(0, 0, 1, 0, sampleClip(clip("hang")!, 0.5));
    const mid = -(hands.L.y + hands.R.y) / 2;
    expect(Math.abs(mid - HAND_H)).toBeLessThan(0.15);
    probe.dispose();
  });
});

describe("segurando a teia", () => {
  it("balançando, as DUAS mãos ficam juntas no fio, em qualquer ângulo da corda", async () => {
    const { Animator } = await import("./animator");
    const { HandProbe } = await import("./hand-probe");
    const probe = new HandProbe();
    for (const ang of [-0.9, -0.4, 0, 0.4, 0.9]) {
      const a = new Animator();
      a.request("swing", true);
      let pose = a.update(0.5, { speedH: 0, landImpact: 0, ropeAngle: ang });
      pose = a.update(0.5, { speedH: 0, landImpact: 0, ropeAngle: ang });
      const hands = probe.hands(0, 0, 1, 0.12, pose);
      // Onde a física prende a corda: HAND_H na direção da âncora.
      const rope = { x: Math.sin(ang) * HAND_H, y: -Math.cos(ang) * HAND_H };
      expect(Math.hypot(hands.L.x - hands.R.x, hands.L.y - hands.R.y), `mãos juntas, ângulo ${ang}`).toBeLessThan(0.12);
      const mid = { x: (hands.L.x + hands.R.x) / 2, y: (hands.L.y + hands.R.y) / 2 };
      expect(Math.hypot(mid.x - rope.x, mid.y - rope.y), `mãos no fio, ângulo ${ang}`).toBeLessThan(0.1);
    }
    probe.dispose();
  });

  for (const dir of [1, -1] as const) {
    it(`saindo da parede (${dir === 1 ? "direita" : "esquerda"}): fica agarrado, olha para trás e lança com um braço`, async () => {
      const { Animator } = await import("./animator");
      const { HandProbe } = await import("./hand-probe");
      const { climbFacing } = await import("./climb");
      const { aimFor } = await import("./pose");
      const probe = new HandProbe();
      const windup = 0.5;
      // Âncora para dentro da tela e para cima (lado oposto à parede).
      const aim = aimFor(-dir * 4, -3);
      const a = new Animator();
      a.request("web_shoot", true);
      const params = { speedH: 0, landImpact: 0, aim, wallThrow: { dir, windup } };
      let pose = a.update(0.2, params);
      for (let i = 0; i < 4; i++) pose = a.update(0.1, params); // t = 0,6 s: já soltou
      const facing = climbFacing(dir);
      const hands = probe.hands(0, 0, 1, facing, pose);
      const thrower = dir === 1 ? hands.R : hands.L;
      const holder = dir === 1 ? hands.L : hands.R;
      // O braço que lança aponta para a âncora (para dentro da tela e para cima)...
      expect(-dir * thrower.x, "mão que lança vai para dentro da tela").toBeGreaterThan(0.1);
      expect(-thrower.y, "acima do ombro").toBeGreaterThan(0.8);
      // ...e a outra mão continua na parede.
      expect(dir * holder.x, "outra mão na parede").toBeGreaterThan(0.15);
      probe.dispose();
    });
  }
});
