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
