// Desenha o personagem numa janela de monitor.
//
// Em vez de um canvas do tamanho da tela, usamos um canvas pequeno (a caixa BOX
// em volta do corpo) e o movemos com CSS até a posição do personagem. A janela
// recorta o que passa da borda do monitor; a janela vizinha desenha o resto.
// Assim, na fronteira entre monitores, cada janela mostra a sua metade.
//
// Câmera ortográfica (sem perspectiva), fundo transparente, luz principal + luz de
// preenchimento + luz ambiente, reflexo leve (RoomEnvironment) e sombra de contato.

import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { frontendLog } from "../bridge";
import { toLocalCss } from "../config/coords";
import type { Config, MonitorV } from "../config/types";
import { buildHero, type HeroRig } from "../character/hero-model";
import { BOX, BOX_H, BOX_W, type PetFrame } from "./frame";

type Quality = Config["desempenho"]["qualidade"];

export class PetRenderer {
  private canvas: HTMLCanvasElement;
  private zzz: HTMLDivElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(BOX.left, BOX.right, BOX.top, BOX.bottom, -10, 10);
  private facingGroup = new THREE.Group();
  private hero: HeroRig | null = null;
  private shadow: THREE.Mesh | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private cssSize = { w: 0, h: 0 };
  private visible = false;
  /** O WebGL não abriu (placa de vídeo bloqueada, sem driver...): não tenta a cada quadro. */
  private glFailed = false;
  /** O Rust desenha o personagem (macOS): aqui só o "Zzz". */
  private native = false;

  constructor(
    container: HTMLElement,
    private monitor: MonitorV,
    private quality: Quality,
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "pet-canvas";
    this.canvas.style.display = "none";
    this.zzz = document.createElement("div");
    this.zzz.className = "pet-zzz";
    this.zzz.innerHTML = "<span>z</span><span>z</span><span>Z</span>";
    this.zzz.style.display = "none";
    container.append(this.canvas, this.zzz);
    this.camera.position.set(0, 0, 5);
    this.camera.lookAt(0, 0, 0);
  }

  setMonitor(m: MonitorV): void {
    this.monitor = m;
    this.cssSize = { w: 0, h: 0 }; // força recalcular o tamanho do canvas
  }

  /** Liga/desliga o desenho nativo. Desligado = volta a desenhar pelo WebGL. */
  setNative(on: boolean): void {
    if (on === this.native) return;
    this.native = on;
    if (on) {
      this.setVisible(false);
      if (this.renderer) this.teardownGl();
    }
  }

  setQuality(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    // Recria o renderizador com a nova qualidade na próxima vez que desenhar.
    this.teardownGl();
  }

  /** Desenha um quadro. Se o personagem não encosta neste monitor, esconde o canvas e não gasta GPU. */
  draw(f: PetFrame): void {
    const m = this.monitor;
    const hCss = f.heightV * m.cssPerV;
    const feet = toLocalCss(m, { x: f.x, y: f.y });
    const left = Math.round(feet.x + BOX.left * hCss);
    const top = Math.round(feet.y - BOX.top * hCss);
    const w = Math.round(BOX_W * hCss);
    const h = Math.round(BOX_H * hCss);

    if (this.native) {
      this.drawZzz(f, feet, hCss);
      return;
    }
    const onScreen = left < window.innerWidth && left + w > 0 && top < window.innerHeight && top + h > 0;
    if (!onScreen) {
      this.setVisible(false);
      this.zzz.style.display = "none";
      return;
    }
    if (this.glFailed) return;
    this.setVisible(true);
    if (!this.ensureGl()) return;

    if (w !== this.cssSize.w || h !== this.cssSize.h) {
      this.cssSize = { w, h };
      this.renderer!.setSize(w, h, true);
    }
    this.canvas.style.transform = `translate(${left}px, ${top}px)`;

    // Personagem: direção + pose.
    this.facingGroup.rotation.y = f.facing;
    this.hero!.applyPose(f.pose);

    // Sombra de contato: fica no chão, some com a altura.
    const distH = f.floorDist / f.heightV;
    if (this.shadow) {
      const fade = Math.max(0, 1 - distH / 0.6);
      this.shadow.visible = fade > 0.02 && -distH > BOX.bottom;
      this.shadow.position.y = -distH;
      (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.45 * fade;
      const spread = f.sleeping ? 1.25 : 1 + distH * 0.5;
      this.shadow.scale.set(spread, 1, 1);
    }

    this.drawZzz(f, feet, hCss);
    this.renderer!.render(this.scene, this.camera);
  }

  /** "Zzz" sobre a cabeça quando dorme. Só mexe no DOM quando algo muda. */
  private zzzKey = "";
  private drawZzz(f: PetFrame, feet: { x: number; y: number }, hCss: number): void {
    const key = f.sleeping ? `${Math.round(feet.x + hCss * 0.15)},${Math.round(feet.y - hCss * 0.85)},${Math.max(10, hCss * 0.12)}` : "";
    if (key === this.zzzKey) return;
    this.zzzKey = key;
    this.zzz.style.display = f.sleeping ? "block" : "none";
    if (f.sleeping) {
      this.zzz.style.transform = `translate(${Math.round(feet.x + hCss * 0.15)}px, ${Math.round(feet.y - hCss * 0.85)}px)`;
      this.zzz.style.fontSize = `${Math.max(10, hCss * 0.12)}px`;
    }
  }

  private setVisible(v: boolean): void {
    if (v === this.visible) return;
    this.visible = v;
    this.canvas.style.display = v ? "block" : "none";
  }

  /** Cria o WebGL só quando o personagem aparece neste monitor pela primeira vez. */
  private ensureGl(): boolean {
    if (this.renderer) return true;
    const q = this.quality;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        alpha: true,
        premultipliedAlpha: true,
        antialias: q !== "baixa",
        powerPreference: "low-power",
      });
    } catch (e) {
      this.glFailed = true;
      this.setVisible(false);
      const probe = document.createElement("canvas");
      const has = { webgl2: !!probe.getContext("webgl2"), webgl: !!probe.getContext("webgl") };
      void frontendLog("error", `WebGL indisponível, o personagem não pode ser desenhado (webgl2=${has.webgl2}, webgl=${has.webgl}): ${String(e)}`);
      return false;
    }
    renderer.setClearColor(0x000000, 0);
    const dpr = window.devicePixelRatio || 1;
    // Média: 1,5× (num personagem deste tamanho quase não dá diferença e são ~44% menos pixels que 2×).
    renderer.setPixelRatio(q === "baixa" ? 1 : Math.min(dpr, q === "alta" ? 3 : 1.5));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    this.renderer = renderer;
    this.cssSize = { w: 0, h: 0 };
    void frontendLog("info", `WebGL pronto (qualidade ${q}, pixel ratio ${renderer.getPixelRatio()})`);

    if (!this.hero) this.buildScene();

    if (q !== "baixa") {
      // Reflexo leve no traje: ambiente de "estúdio" gerado localmente (sem download).
      const pmrem = new THREE.PMREMGenerator(renderer);
      this.envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envTarget.texture;
      this.scene.environmentIntensity = 0.35;
      pmrem.dispose();
    } else {
      this.scene.environment = null;
    }
    if (this.shadow) this.shadow.visible = q !== "baixa";
    return true;
  }

  private buildScene(): void {
    this.hero = buildHero();
    this.facingGroup.add(this.hero.root);
    this.scene.add(this.facingGroup);

    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(1.5, 2.5, 3);
    const fill = new THREE.DirectionalLight(0xbfe9ff, 0.8);
    fill.position.set(-2, 1, 2);
    const rimLight = new THREE.DirectionalLight(0xffe2b0, 0.9);
    rimLight.position.set(0, 2, -3);
    const ambient = new THREE.HemisphereLight(0xeaf6ff, 0x30333a, 0.7);
    this.scene.add(key, fill, rimLight, ambient);

    // Sombra de contato: elipse borrada, de frente para a câmera, atrás dos pés.
    const tex = radialShadowTexture();
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.45 });
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.09), mat);
    this.shadow.position.set(0, 0, -0.6);
    this.shadow.renderOrder = -1;
    this.scene.add(this.shadow);
  }

  private teardownGl(): void {
    this.envTarget?.dispose();
    this.envTarget = null;
    this.renderer?.dispose();
    this.renderer = null;
    // Um canvas que já teve contexto WebGL não aceita outro: troca por um novo.
    const fresh = document.createElement("canvas");
    fresh.className = "pet-canvas";
    fresh.style.display = this.visible ? "block" : "none";
    this.canvas.replaceWith(fresh);
    this.canvas = fresh;
  }
}

/** Textura de sombra: gradiente radial quadrado; esticado no plano, vira uma elipse. */
function radialShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  grad.addColorStop(0, "rgba(0,0,0,0.9)");
  grad.addColorStop(0.5, "rgba(0,0,0,0.4)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
