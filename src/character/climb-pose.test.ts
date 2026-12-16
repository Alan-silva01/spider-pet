// Confere com o MODELO 3D de verdade (Three.js, sem desenhar) a pose de escalada:
// de costas, em X, a mão e o pé apoiados do lado da borda encostando na borda da tela,
// e quem está apoiado sem escorregar enquanto o corpo sobe.

import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { buildHero } from "./hero-model";
import { CLIMB_FACING, CLIMB_GAIT_W, CLIMB_SPEED_H, CLIMB_WALL_DIST, climbPose } from "./pose";

/** Monta o modelo com a pose, como o renderizador faz (grupo de direção + pose). */
function posed(gait: number, dir: 1 | -1) {
  const hero = buildHero();
  const facing = new THREE.Group();
  facing.add(hero.root);
  facing.rotation.y = dir * CLIMB_FACING;
  hero.applyPose(climbPose(gait, 0, dir));
  facing.updateMatrixWorld(true);
  const at = (name: string) => hero.joints[name as keyof typeof hero.joints].getWorldPosition(new THREE.Vector3());
  return at;
}

describe("pose de escalada (de costas, em X)", () => {
  for (const dir of [1, -1] as const) {
    const where = dir === 1 ? "direita" : "esquerda";
    // De costas, o lado R do modelo fica à direita da tela.
    const wallSide = dir === 1 ? "R" : "L";
    const otherSide = dir === 1 ? "L" : "R";

    it(`mão e pé do lado da borda encostam na borda (borda à ${where})`, () => {
      // Mão R apoiada em gait ∈ (π, 2π)? Não: mão L apoia em 0..π, mão R em π..2π.
      const handGait = wallSide === "L" ? 0.5 * Math.PI : 1.5 * Math.PI;
      const footGait = wallSide === "L" ? 1.5 * Math.PI : 0.5 * Math.PI;
      const hx = posed(handGait, dir)(`hand${wallSide}`).x;
      const fx = posed(footGait, dir)(`foot${wallSide}`).x;
      expect(Math.abs(hx - dir * CLIMB_WALL_DIST), `mão em ${hx.toFixed(3)}`).toBeLessThan(0.015);
      expect(Math.abs(fx - dir * (CLIMB_WALL_DIST - 0.02 / 1.065)), `pé em ${fx.toFixed(3)}`).toBeLessThan(0.015);
    });

    it(`braços e pernas abertos em X, visíveis na tela (borda à ${where})`, () => {
      const at = posed(0.5 * Math.PI, dir);
      // Mãos acima dos ombros e bem abertas para os dois lados; pés abertos e abaixo do quadril.
      for (const side of ["L", "R"] as const) {
        expect(at(`hand${side}`).y).toBeGreaterThan(at(`upperArm${side}`).y);
        expect(Math.abs(at(`hand${side}`).x)).toBeGreaterThan(0.2);
        expect(Math.abs(at(`foot${side}`).x)).toBeGreaterThan(0.2);
        expect(at(`foot${side}`).y).toBeLessThan(at("hips").y);
        // Cotovelo e joelho para fora (mais longe do centro que o ombro / o quadril).
        expect(Math.abs(at(`foreArm${side}`).x)).toBeGreaterThan(Math.abs(at(`upperArm${side}`).x));
        expect(Math.abs(at(`shin${side}`).x)).toBeGreaterThan(Math.abs(at(`thigh${side}`).x) + 0.05);
      }
      // O outro lado abre igual (simétrico).
      expect(Math.abs(at(`hand${otherSide}`).x)).toBeGreaterThan(0.2);
    });
  }

  it("apoiado não escorrega: a mão desce no corpo o mesmo tanto que o corpo sobe", () => {
    const g0 = 0.2 * Math.PI;
    const g1 = 0.8 * Math.PI; // mão L apoiada nas duas
    const y0 = posed(g0, 1)("handL").y;
    const y1 = posed(g1, 1)("handL").y;
    const bodyRise = ((g1 - g0) / CLIMB_GAIT_W) * CLIMB_SPEED_H; // alturas
    expect(Math.abs(y0 - y1 - bodyRise)).toBeLessThan(0.01);
  });

  it("membro no ar desgruda da parede (vem para perto de você)", () => {
    const apoiada = posed(0.5 * Math.PI, 1)("handL").z;
    const noAr = posed(1.5 * Math.PI, 1)("handL").z;
    // De costas, "longe da parede" = mais perto da câmera (z maior).
    expect(noAr - apoiada).toBeGreaterThan(0.03);
  });
});
