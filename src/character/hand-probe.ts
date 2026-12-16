// Onde estão as mãos do Teia neste quadro, na tela.
//
// A pose vem de animações (Mixamo) e de cálculos; em vez de adivinhar onde fica a mão,
// montamos uma cópia do esqueleto (sem desenhar nada), aplicamos a mesma pose e a mesma
// direção do corpo e medimos. Assim a teia sai sempre da mão de verdade.

import * as THREE from "three";
import { buildHero, type HeroRig } from "./hero-model";
import type { Pose } from "./pose";

export interface HandsV {
  L: { x: number; y: number };
  R: { x: number; y: number };
}

export class HandProbe {
  private rig: HeroRig = buildHero();
  private holder = new THREE.Group();
  private v = new THREE.Vector3();

  constructor() {
    this.holder.add(this.rig.root);
  }

  /** Mãos em v, dados o pé (x, y em v), a altura (v), a direção do corpo e a pose. */
  hands(x: number, y: number, h: number, facing: number, pose: Pose): HandsV {
    this.holder.rotation.y = facing;
    this.rig.applyPose(pose);
    this.holder.updateMatrixWorld(true);
    const at = (j: "handL" | "handR") => {
      // Centro da palma: um pouco além do punho, na direção do antebraço.
      const wrist = this.rig.joints[j].getWorldPosition(this.v.set(0, 0, 0));
      const wx = wrist.x;
      const wy = wrist.y;
      const elbow = this.rig.joints[j === "handL" ? "foreArmL" : "foreArmR"].getWorldPosition(this.v.set(0, 0, 0));
      const dx = wx - elbow.x;
      const dy = wy - elbow.y;
      const len = Math.hypot(dx, dy) || 1;
      const k = Math.min(0.045, len) / len;
      return { x: x + (wx + dx * k) * h, y: y - (wy + dy * k) * h };
    };
    return { L: at("handL"), R: at("handR") };
  }

  dispose(): void {
    this.rig.dispose();
  }
}
