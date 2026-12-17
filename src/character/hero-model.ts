// Modelo do Teia, montado com primitivas do Three.js.
//
// Visual: trabalhador da AVB, a partir da imagem de referência que o dono do app
// mandou (16/12/2026): capacete cinza com "AVB", abafador vermelho, óculos de
// segurança, barba, camisa verde de manga longa com faixas refletivas, "AVB" no
// bolso e nas costas, bandeira do Brasil nas mangas, calça azul-marinho cargo com
// faixa refletiva e botina preta.
//
// O esqueleto é uma hierarquia de `Group`s (um por junta) com os mesmos nomes de
// `JOINTS` em pose.ts e as MESMAS posições do modelo anterior: as animações do
// Mixamo e as contas da mão (HandProbe) continuam valendo. O resto do app só
// depende de `HeroRig.applyPose`.

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { JOINTS, type JointName, type Pose } from "./pose";

/** Altura bruta do modelo antes de normalizar (topo da cabeça, sem o capacete). */
const RAW_HEIGHT = 1.065;

/** Objetos de cena que aparecem só em certas animações. */
export interface Props {
  cup: boolean;
}

export interface HeroRig {
  /** Raiz: posição = deslocamento da pose; a rotação Y (direção) é aplicada por fora. */
  root: THREE.Group;
  joints: Record<JointName, THREE.Group>;
  applyPose(p: Pose): void;
  setProps(p: Props): void;
  dispose(): void;
}

interface Palette {
  shirt: THREE.MeshStandardMaterial;
  shirtDark: THREE.MeshStandardMaterial;
  reflective: THREE.MeshStandardMaterial;
  pants: THREE.MeshStandardMaterial;
  pantsDark: THREE.MeshStandardMaterial;
  boot: THREE.MeshStandardMaterial;
  sole: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  hair: THREE.MeshStandardMaterial;
  helmet: THREE.MeshStandardMaterial;
  muff: THREE.MeshStandardMaterial;
  black: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  flagGreen: THREE.MeshStandardMaterial;
  flagYellow: THREE.MeshStandardMaterial;
  flagBlue: THREE.MeshStandardMaterial;
}

function makePalette(): Palette {
  const m = (color: number, roughness: number, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
  return {
    shirt: m(0x178a5a, 0.82),
    shirtDark: m(0x0f6f47, 0.85),
    reflective: m(0xd5dadf, 0.3, 0.35, { emissive: 0x9aa3ab, emissiveIntensity: 0.12 }),
    pants: m(0x1c2650, 0.85),
    pantsDark: m(0x141c3d, 0.9),
    boot: m(0x18181b, 0.45, 0.05),
    sole: m(0x0a0a0a, 0.7),
    skin: m(0xc48a64, 0.6),
    hair: m(0x2b1d15, 0.95),
    helmet: m(0x6b7380, 0.32, 0.12),
    muff: m(0xd4232b, 0.4),
    black: m(0x1f1f23, 0.5),
    white: m(0xf5f5f4, 0.5),
    glass: m(0xe6f4ff, 0.08, 0, { transparent: true, opacity: 0.35 }),
    flagGreen: m(0x009c3b, 0.6),
    flagYellow: m(0xffdf00, 0.5),
    flagBlue: m(0x002776, 0.6),
  };
}

function group(name: string, x = 0, y = 0, z = 0): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, y, z);
  return g;
}

function mesh(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  return m;
}

// ---- letras "AVB" (desenhadas aqui, sem fonte baixada), altura 1, base em y = 0

function letterA(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.42, 0);
  s.lineTo(-0.12, 1);
  s.lineTo(0.12, 1);
  s.lineTo(0.42, 0);
  s.lineTo(0.2, 0);
  s.lineTo(0.14, 0.2);
  s.lineTo(-0.14, 0.2);
  s.lineTo(-0.2, 0);
  s.closePath();
  const h = new THREE.Path();
  h.moveTo(-0.085, 0.38);
  h.lineTo(0.085, 0.38);
  h.lineTo(0, 0.7);
  h.closePath();
  s.holes.push(h);
  return s;
}

function letterV(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.42, 1);
  s.lineTo(-0.2, 1);
  s.lineTo(0, 0.3);
  s.lineTo(0.2, 1);
  s.lineTo(0.42, 1);
  s.lineTo(0.11, 0);
  s.lineTo(-0.11, 0);
  s.closePath();
  return s;
}

function letterB(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.32, 0);
  s.lineTo(-0.32, 1);
  s.lineTo(0.08, 1);
  s.bezierCurveTo(0.34, 1, 0.34, 0.56, 0.12, 0.53);
  s.bezierCurveTo(0.4, 0.5, 0.4, 0, 0.1, 0);
  s.closePath();
  const top = new THREE.Path();
  top.moveTo(-0.12, 0.62);
  top.lineTo(-0.12, 0.83);
  top.lineTo(0.06, 0.83);
  top.bezierCurveTo(0.15, 0.83, 0.15, 0.62, 0.06, 0.62);
  top.closePath();
  const bottom = new THREE.Path();
  bottom.moveTo(-0.12, 0.17);
  bottom.lineTo(-0.12, 0.43);
  bottom.lineTo(0.08, 0.43);
  bottom.bezierCurveTo(0.2, 0.43, 0.2, 0.17, 0.08, 0.17);
  bottom.closePath();
  s.holes.push(top, bottom);
  return s;
}

/** "AVB" em relevo: uma geometria só, centrada em x, altura `size`, frente para +z. */
function avbText(size: number): THREE.BufferGeometry {
  const parts = [letterA(), letterV(), letterB()].map((shape, i) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false, curveSegments: 6 });
    g.translate((i - 1) * 0.86, -0.5, 0);
    return g;
  });
  const merged = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  merged.scale(size, size, size);
  return merged;
}

/** Losango da bandeira. */
function rhombus(w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(0, h / 2);
  s.lineTo(w / 2, 0);
  s.lineTo(0, -h / 2);
  s.closePath();
  return s;
}

/** Caixa de cantos arredondados (camisa, calça, botina, mão): formas retas, nada de bola. */
function rbox(w: number, h: number, d: number, r: number): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2) * 0.999);
}

/** Afina a peça de baixo para cima: largura (x) e profundidade (z) multiplicadas por um fator que vai de `bottom` a `top`. */
function taper<T extends THREE.BufferGeometry>(g: T, bottomX: number, topX: number, bottomZ = 1, topZ = 1): T {
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - min.y) / (max.y - min.y || 1);
    pos.setX(i, pos.getX(i) * (bottomX + (topX - bottomX) * t));
    pos.setZ(i, pos.getZ(i) * (bottomZ + (topZ - bottomZ) * t));
  }
  pos.needsUpdate = true;
  return g;
}

/** Membro reto (manga ou perna da calça): cilindro afinado, de `top` (y = 0) até `-len`. */
function limb(rTop: number, rBottom: number, len: number): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, len, 22);
  g.translate(0, -len / 2, 0);
  return g;
}

export function buildHero(): HeroRig {
  const pal = makePalette();
  const geos: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };

  const root = group("root");
  // Normaliza para altura 1 (pés em y = 0).
  const scaler = group("scaler");
  scaler.scale.setScalar(1 / RAW_HEIGHT);
  root.add(scaler);

  const j = {} as Record<JointName, THREE.Group>;

  // ---- quadril: calça, com a barra da camisa por fora (camisa não vai para dentro)
  j.hips = group("hips", 0, 0.54, 0);
  scaler.add(j.hips);
  const pelvis = mesh(track(taper(rbox(0.2, 0.12, 0.125, 0.035), 0.95, 1)), pal.pants, 0, -0.025, 0);
  const hem = mesh(track(taper(rbox(0.218, 0.07, 0.134, 0.03), 1.02, 1)), pal.shirt, 0, 0.04, 0);
  j.hips.add(pelvis, hem);

  j.spine = group("spine", 0, 0.03, 0);
  j.hips.add(j.spine);
  const abdomen = mesh(track(taper(rbox(0.212, 0.14, 0.13, 0.035), 1, 1.03)), pal.shirt, 0, 0.065, 0);
  const placketLow = mesh(track(new THREE.BoxGeometry(0.012, 0.12, 0.004)), pal.shirtDark, 0, 0.065, 0.0655);
  j.spine.add(abdomen, placketLow);

  // ---- peito: camisa reta de ombro largo, faixa refletiva, bolso com "AVB", "AVB" nas costas
  j.chest = group("chest", 0, 0.11, 0);
  j.spine.add(j.chest);
  // Mais largo nos ombros que na cintura: de 0,22 (embaixo) a 0,3 (em cima).
  const torso = mesh(track(taper(rbox(0.3, 0.215, 0.14, 0.04), 0.74, 1, 0.97, 1)), pal.shirt, 0, 0.07, 0);
  const band = mesh(track(taper(rbox(0.3, 0.02, 0.146, 0.035), 0.8, 0.82)), pal.reflective, 0, 0.05, 0);
  const placket = mesh(track(new THREE.BoxGeometry(0.012, 0.19, 0.004)), pal.shirtDark, 0, 0.065, 0.0705);
  const pocket = mesh(track(new THREE.BoxGeometry(0.05, 0.052, 0.004)), pal.shirtDark, 0.055, 0.098, 0.0715);
  const pocketFlap = mesh(track(new THREE.BoxGeometry(0.052, 0.013, 0.006)), pal.shirtDark, 0.055, 0.124, 0.072);
  const chestText = mesh(track(avbText(0.018)), pal.white, 0.055, 0.145, 0.0705);
  const backText = mesh(track(avbText(0.052)), pal.white, 0, 0.118, -0.0705);
  backText.rotation.y = Math.PI;
  // Gola: pé da gola em volta do pescoço e as duas pontas viradas para baixo.
  const collarBand = mesh(track(new THREE.CylinderGeometry(0.043, 0.05, 0.03, 20)), pal.shirt, 0, 0.18, -0.004);
  j.chest.add(torso, band, placket, pocket, pocketFlap, chestText, backText, collarBand);
  for (const s of [1, -1]) {
    const tip = mesh(track(new THREE.BoxGeometry(0.042, 0.03, 0.005)), pal.shirtDark, 0.024 * s, 0.168, 0.05);
    tip.rotation.set(-0.35, 0.25 * s, 0.55 * s);
    j.chest.add(tip);
  }

  j.neck = group("neck", 0, 0.185, 0);
  j.chest.add(j.neck);
  j.neck.add(mesh(track(new THREE.CylinderGeometry(0.032, 0.036, 0.06, 16)), pal.skin, 0, 0.02, 0));

  // ---- cabeça (um pouco menor que antes): rosto, barba quadrada, óculos, capacete, abafadores
  j.head = group("head", 0, 0.045, 0);
  j.neck.add(j.head);
  const face = group("face", 0, 0, 0);
  face.scale.setScalar(0.9);
  j.head.add(face);
  const skull = mesh(track(new THREE.SphereGeometry(0.07, 28, 20)), pal.skin, 0, 0.078, -0.004);
  skull.scale.set(0.9, 1.12, 1.04);
  // Queixo quadrado coberto pela barba curta.
  const jaw = mesh(track(taper(rbox(0.11, 0.07, 0.1, 0.03), 0.82, 1)), pal.hair, 0, 0.038, 0.012);
  const cheeks = mesh(track(rbox(0.118, 0.04, 0.09, 0.02)), pal.skin, 0, 0.075, 0.012);
  const hairBack = mesh(track(new THREE.SphereGeometry(0.0715, 24, 10, Math.PI / 2 + 1.15, 2 * Math.PI - 2.3, 0.9, 1.05)), pal.hair, 0, 0.078, -0.004);
  hairBack.scale.set(0.92, 1.12, 1.05);
  const mustache = mesh(track(new THREE.BoxGeometry(0.04, 0.01, 0.01)), pal.hair, 0, 0.056, 0.064);
  const mouth = mesh(track(new THREE.BoxGeometry(0.022, 0.004, 0.004)), pal.black, 0, 0.046, 0.0645);
  const nose = mesh(track(taper(rbox(0.018, 0.03, 0.02, 0.008), 1.3, 0.7)), pal.skin, 0, 0.074, 0.068);
  face.add(skull, jaw, cheeks, hairBack, mustache, mouth, nose);
  for (const s of [1, -1]) {
    face.add(mesh(track(new THREE.SphereGeometry(0.0065, 10, 8)), pal.black, 0.022 * s, 0.09, 0.059));
    const brow = mesh(track(new THREE.BoxGeometry(0.024, 0.006, 0.008)), pal.hair, 0.023 * s, 0.103, 0.062);
    brow.rotation.z = -0.1 * s;
    face.add(brow);
  }
  // Óculos de segurança: armação fina + lente transparente única.
  face.add(mesh(track(new THREE.BoxGeometry(0.09, 0.005, 0.006)), pal.black, 0, 0.1, 0.071));
  face.add(mesh(track(new THREE.BoxGeometry(0.088, 0.026, 0.003)), pal.glass, 0, 0.087, 0.072));
  for (const s of [1, -1]) face.add(mesh(track(new THREE.BoxGeometry(0.004, 0.004, 0.065)), pal.black, 0.045 * s, 0.097, 0.038));
  // Capacete: casco cinza mais baixo, aba maior na frente, friso no topo e "AVB".
  const dome = mesh(track(new THREE.SphereGeometry(0.088, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2)), pal.helmet, 0, 0.112, -0.004);
  dome.scale.set(0.98, 0.82, 1.1);
  const brim = mesh(track(new THREE.CylinderGeometry(0.094, 0.098, 0.009, 32)), pal.helmet, 0, 0.112, 0.012);
  brim.scale.set(1.0, 1, 1.22);
  const ridge = mesh(track(new THREE.TorusGeometry(0.088, 0.006, 6, 24, Math.PI)), pal.helmet, 0, 0.112, -0.004);
  ridge.rotation.y = Math.PI / 2;
  ridge.scale.set(1.1, 0.83, 1);
  const helmetText = mesh(track(avbText(0.02)), pal.white, 0, 0.14, 0.083);
  helmetText.rotation.x = -0.55;
  face.add(dome, brim, ridge, helmetText);
  // Abafadores: conchas vermelhas ovais dos dois lados, presas ao capacete por hastes pretas.
  const cupGeo = track(new THREE.CylinderGeometry(0.03, 0.03, 0.026, 22));
  const capGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 0.008, 14));
  const armGeo = track(new THREE.BoxGeometry(0.008, 0.045, 0.012));
  for (const s of [1, -1]) {
    const cup = mesh(cupGeo, pal.muff, 0.074 * s, 0.078, -0.004);
    cup.rotation.z = Math.PI / 2;
    cup.scale.set(1, 1, 1.25);
    const cap = mesh(capGeo, pal.black, 0.089 * s, 0.078, -0.004);
    cap.rotation.z = Math.PI / 2;
    const arm = mesh(armGeo, pal.black, 0.08 * s, 0.11, -0.004);
    face.add(cup, cap, arm);
  }

  // ---- braços: manga reta com faixa refletiva, bandeira, punho e mão
  const shoulderGeo = track(new THREE.SphereGeometry(0.041, 16, 12));
  const upperGeo = track(limb(0.042, 0.037, 0.175));
  const elbowGeo = track(new THREE.SphereGeometry(0.036, 14, 10));
  const foreGeo = track(limb(0.036, 0.031, 0.135));
  const sleeveBandGeo = track(new THREE.CylinderGeometry(0.0415, 0.0405, 0.02, 22));
  const cuffGeo = track(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 18));
  const palmGeo = track(rbox(0.05, 0.05, 0.024, 0.01));
  const fingersGeo = track(rbox(0.048, 0.042, 0.02, 0.009));
  const thumbGeo = track(rbox(0.016, 0.036, 0.016, 0.007));
  const flagGeo = track(new THREE.BoxGeometry(0.036, 0.025, 0.002));
  const rhombusGeo = track(new THREE.ShapeGeometry(rhombus(0.03, 0.019)));
  const circleGeo = track(new THREE.CircleGeometry(0.006, 16));
  for (const [side, s] of [["L", 1], ["R", -1]] as const) {
    const upper = group(`upperArm${side}`, 0.135 * s, 0.135, 0);
    j.chest.add(upper);
    const shoulder = mesh(shoulderGeo, pal.shirt, 0, 0, 0);
    shoulder.scale.set(1, 0.75, 1);
    upper.add(shoulder);
    upper.add(mesh(upperGeo, pal.shirt, 0, 0.005, 0));
    upper.add(mesh(sleeveBandGeo, pal.reflective, 0, -0.085, 0));
    const flag = group(`flag${side}`, 0.0405 * s, -0.04, 0);
    flag.rotation.y = (Math.PI / 2) * s;
    flag.add(mesh(flagGeo, pal.flagGreen, 0, 0, 0));
    flag.add(mesh(rhombusGeo, pal.flagYellow, 0, 0, 0.0012));
    flag.add(mesh(circleGeo, pal.flagBlue, 0, 0, 0.0016));
    upper.add(flag);
    const fore = group(`foreArm${side}`, 0, -0.17, 0);
    upper.add(fore);
    fore.add(mesh(elbowGeo, pal.shirt, 0, 0, 0));
    fore.add(mesh(foreGeo, pal.shirt, 0, 0, 0));
    fore.add(mesh(cuffGeo, pal.shirtDark, 0, -0.13, 0)); // punho da manga
    const hand = group(`hand${side}`, 0, -0.16, 0);
    fore.add(hand);
    const palm = mesh(palmGeo, pal.skin, 0, -0.022, 0.002);
    const fingers = mesh(fingersGeo, pal.skin, 0, -0.06, 0.006);
    fingers.rotation.x = 0.3;
    const thumb = mesh(thumbGeo, pal.skin, 0.006 * s, -0.024, 0.02);
    thumb.rotation.set(0.5, 0, 0.25 * s);
    hand.add(palm, fingers, thumb);
    j[`upperArm${side}`] = upper;
    j[`foreArm${side}`] = fore;
    j[`hand${side}`] = hand;
  }

  // ---- pernas: calça cargo reta, faixa refletiva na canela, botina preta de bico
  const thighGeo = track(limb(0.064, 0.052, 0.26));
  const kneeGeo = track(new THREE.SphereGeometry(0.05, 16, 12));
  const shinGeo = track(limb(0.05, 0.047, 0.19));
  const cargoGeo = track(rbox(0.012, 0.075, 0.065, 0.005));
  const legBandGeo = track(new THREE.CylinderGeometry(0.0505, 0.0495, 0.022, 22));
  const bootGeo = track(new THREE.CylinderGeometry(0.05, 0.05, 0.085, 20));
  const shoeGeo = track(taper(rbox(0.086, 0.055, 0.15, 0.022), 1, 0.92));
  const soleGeo = track(rbox(0.09, 0.016, 0.156, 0.006));
  for (const [side, s] of [["L", 1], ["R", -1]] as const) {
    const thigh = group(`thigh${side}`, 0.065 * s, -0.03, 0);
    j.hips.add(thigh);
    thigh.add(mesh(thighGeo, pal.pants, 0, 0.02, 0));
    thigh.add(mesh(cargoGeo, pal.pantsDark, 0.058 * s, -0.13, 0)); // bolso cargo
    const shin = group(`shin${side}`, 0, -0.24, 0);
    thigh.add(shin);
    shin.add(mesh(kneeGeo, pal.pants, 0, 0, 0));
    shin.add(mesh(shinGeo, pal.pants, 0, 0, 0));
    shin.add(mesh(legBandGeo, pal.reflective, 0, -0.06, 0));
    shin.add(mesh(bootGeo, pal.boot, 0, -0.19, 0)); // cano da botina
    const foot = group(`foot${side}`, 0, -0.23, 0);
    shin.add(foot);
    foot.add(mesh(shoeGeo, pal.boot, 0, 0.001, 0.03));
    foot.add(mesh(soleGeo, pal.sole, 0, -0.027, 0.03));
    j[`thigh${side}`] = thigh;
    j[`shin${side}`] = shin;
    j[`foot${side}`] = foot;
  }

  // ---- copo d'água (só aparece ao beber), na mão direita
  const cupMat = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, roughness: 0.1, metalness: 0, transparent: true, opacity: 0.55 });
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.2, metalness: 0, transparent: true, opacity: 0.8 });
  const cup = group("cup", 0, -0.045, 0.04);
  cup.add(mesh(track(new THREE.CylinderGeometry(0.03, 0.024, 0.075, 18, 1, true)), cupMat, 0, 0, 0));
  cup.add(mesh(track(new THREE.CylinderGeometry(0.026, 0.022, 0.045, 18)), waterMat, 0, -0.012, 0));
  cup.rotation.x = Math.PI / 2; // de pé quando a mão está virada para a boca
  cup.visible = false;
  j.handR.add(cup);

  // Guarda as rotações de repouso: a pose é somada a elas.
  const rest = {} as Record<JointName, THREE.Euler>;
  for (const name of JOINTS) rest[name] = j[name].rotation.clone();

  return {
    root,
    joints: j,
    applyPose(p: Pose) {
      root.position.set(p.offset[0], p.offset[1], p.offset[2]);
      for (const name of JOINTS) {
        const r = p.joints[name];
        const b = rest[name];
        j[name].rotation.set(b.x + r[0], b.y + r[1], b.z + r[2]);
      }
    },
    setProps(p: Props) {
      cup.visible = p.cup;
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of Object.values(pal)) m.dispose();
      cupMat.dispose();
      waterMat.dispose();
    },
  };
}
