// Desenho nativo (macOS): o Rust desenha o Teia direto na placa de vídeo.
//
// O WebView custa ~0,5% de CPU por quadro desenhado (medido em 16/12/2026), seja o
// que for. Aqui o JavaScript só calcula as matrizes das peças do boneco (as mesmas
// do Three.js, sem desenhar nada) e manda em binário para o Rust a cada quadro.
//
// - `native_model` (uma vez): malhas e materiais de todas as peças.
// - `native_frame` (cada quadro): posição, sombra e a matriz de cada peça.
//
// Só a janela principal (pet-0) manda; o Rust põe o desenho no monitor certo.

import * as THREE from "three";
import { invoke } from "@tauri-apps/api/core";
import { frontendLog } from "../bridge";
import type { Config } from "../config/types";
import { buildHero, type HeroRig } from "../character/hero-model";
import { BOX, type PetFrame } from "./frame";

type Quality = Config["desempenho"]["qualidade"];

/** Pixels por ponto de tela, por qualidade (igual ao pixel ratio do WebGL). */
const RENDER_SCALE: Record<Quality, number> = { baixa: 1, media: 1.5, alta: 3 };

export class NativePet {
  private facing = new THREE.Group();
  private hero: HeroRig;
  private meshes: THREE.Mesh[] = [];
  private buf: Float32Array;
  private inFlight = false;
  private pending: Uint8Array | null = null;
  private ready: Promise<void>;
  private failed = false;

  constructor(private quality: Quality) {
    this.hero = buildHero();
    this.facing.add(this.hero.root);
    this.ready = this.sendModel();
    this.buf = new Float32Array(8 + this.meshes.length * 16);
  }

  setQuality(q: Quality): void {
    this.quality = q;
  }

  /** Monta e manda as malhas (opacas primeiro, transparentes depois). */
  private sendModel(): Promise<void> {
    const all: THREE.Mesh[] = [];
    this.hero.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) all.push(o as THREE.Mesh);
    });
    const isTransparent = (m: THREE.Mesh) => (m.material as THREE.MeshStandardMaterial).transparent;
    this.meshes = [...all.filter((m) => !isTransparent(m)), ...all.filter(isTransparent)];

    const mats: number[] = [];
    const verts: number[] = [];
    const idx: number[] = [];
    let opaqueIdx = 0;
    this.meshes.forEach((mesh, k) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const e = mat.emissive.clone().multiplyScalar(mat.emissiveIntensity ?? 1);
      // Cores do Three.js já estão em linear (gestão de cor ligada).
      mats.push(mat.color.r, mat.color.g, mat.color.b, mat.transparent ? mat.opacity : 1, mat.roughness, mat.metalness, 0, 0, e.r, e.g, e.b, 0);
      const g = mesh.geometry;
      const pos = g.getAttribute("position");
      const nrm = g.getAttribute("normal");
      const base = verts.length / 7;
      for (let i = 0; i < pos.count; i++) {
        verts.push(pos.getX(i), pos.getY(i), pos.getZ(i), nrm.getX(i), nrm.getY(i), nrm.getZ(i), k);
      }
      if (g.index) {
        for (let i = 0; i < g.index.count; i++) idx.push(base + g.index.getX(i));
      } else {
        for (let i = 0; i < pos.count; i++) idx.push(base + i);
      }
      if (!isTransparent(mesh)) opaqueIdx = idx.length;
    });

    const head = new Uint32Array([this.meshes.length, verts.length / 7, idx.length, opaqueIdx]);
    const out = new Uint8Array(16 + mats.length * 4 + verts.length * 4 + idx.length * 4);
    out.set(new Uint8Array(head.buffer), 0);
    out.set(new Uint8Array(new Float32Array(mats).buffer), 16);
    out.set(new Uint8Array(new Float32Array(verts).buffer), 16 + mats.length * 4);
    out.set(new Uint8Array(new Uint32Array(idx).buffer), 16 + mats.length * 4 + verts.length * 4);
    return invoke<void>("native_model", out).then(
      () => void frontendLog("info", `desenho nativo: modelo enviado (${this.meshes.length} peças, ${idx.length / 3} triângulos)`),
      // Sem modelo, os quadros falham e o Rust desliga o desenho nativo e avisa as janelas.
      (e) => void frontendLog("warn", `desenho nativo: modelo recusado: ${String(e)}`),
    );
  }

  /** Um quadro. Calcula as matrizes e manda; se o anterior ainda não voltou, guarda só o mais novo. */
  draw(f: PetFrame): void {
    if (this.failed) return;
    this.facing.rotation.y = f.facing;
    this.hero.applyPose(f.pose);
    this.hero.setProps(f.props);
    this.facing.updateMatrixWorld(true);

    const b = this.buf;
    const distH = f.floorDist / f.heightV;
    const fade = Math.max(0, 1 - distH / 0.6);
    const shadowOn = this.quality !== "baixa" && fade > 0.02 && -distH > BOX.bottom;
    b[0] = f.x;
    b[1] = f.y;
    b[2] = f.heightV;
    b[3] = shadowOn ? 0.45 * fade : 0;
    b[4] = -distH;
    b[5] = f.sleeping ? 1.25 : 1 + distH * 0.5;
    b[6] = RENDER_SCALE[this.quality];
    b[7] = this.meshes.length;
    this.meshes.forEach((m, k) => {
      if (isShown(m)) b.set(m.matrixWorld.elements, 8 + k * 16);
      else b.fill(0, 8 + k * 16, 8 + (k + 1) * 16); // peça escondida (ex.: o copo)
    });
    const bytes = new Uint8Array(b.buffer.slice(0));
    if (this.inFlight) {
      this.pending = bytes;
      return;
    }
    this.send(bytes);
  }

  private send(bytes: Uint8Array): void {
    this.inFlight = true;
    void this.ready
      .then(() => (this.failed ? undefined : invoke<void>("native_frame", bytes)))
      .catch(() => {
        // Falhas isoladas são ignoradas; o Rust desliga e avisa se elas se repetirem.
      })
      .finally(() => {
        this.inFlight = false;
        const next = this.pending;
        this.pending = null;
        if (next && !this.failed) this.send(next);
      });
  }

  dispose(): void {
    this.failed = true;
    this.hero.dispose();
  }
}

/** A peça e todos os pais estão visíveis? */
function isShown(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}
