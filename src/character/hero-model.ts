// Modelo PROVISÓRIO do Teia, montado com primitivas do Three.js.
//
// Herói-aranha original: traje verde-petróleo, luvas e botas âmbar, cinto grafite,
// máscara com lentes angulares próprias e uma gota âmbar no peito.
// Não usa nenhum elemento do Homem-Aranha (sem teia no traje, sem aranha no peito).
//
// O esqueleto é uma hierarquia de `Group`s (um por junta) com os mesmos nomes de
// `JOINTS` em pose.ts. Quando houver um .glb com esqueleto do Mixamo (marco 7), ele
// substitui este arquivo; o resto do app só depende de `HeroRig.applyPose`.

import * as THREE from "three";
import { JOINTS, type JointName, type Pose } from "./pose";

/** Altura bruta do modelo antes de normalizar (topo da cabeça). */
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
  suit: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  amber: THREE.MeshStandardMaterial;
  lens: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
}

function makePalette(): Palette {
  return {
    suit: new THREE.MeshStandardMaterial({ color: 0x0e6b66, roughness: 0.42, metalness: 0.12 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.6, metalness: 0.1 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.32, metalness: 0.25 }),
    lens: new THREE.MeshStandardMaterial({
      color: 0xf8fafc, roughness: 0.15, metalness: 0, emissive: 0xccf5ff, emissiveIntensity: 0.25,
    }),
    rim: new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.5, metalness: 0.2 }),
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

/** Cápsula vertical centrada na origem, com comprimento total (incluindo as pontas). */
function capsule(radius: number, totalLength: number): THREE.CapsuleGeometry {
  return new THREE.CapsuleGeometry(radius, Math.max(0.001, totalLength - radius * 2), 6, 14);
}

/** Lente angular (formato próprio): uma folha inclinada, levemente arredondada. */
function lensShape(scale: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-0.018 * scale, -0.004 * scale);
  s.quadraticCurveTo(-0.004 * scale, -0.016 * scale, 0.02 * scale, -0.011 * scale);
  s.quadraticCurveTo(0.024 * scale, 0.004 * scale, 0.014 * scale, 0.015 * scale);
  s.quadraticCurveTo(-0.006 * scale, 0.016 * scale, -0.018 * scale, -0.004 * scale);
  return s;
}

/** Gota do emblema do peito. */
function dropShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0.03);
  s.bezierCurveTo(0.006, 0.016, 0.02, 0.004, 0.02, -0.01);
  s.absarc(0, -0.01, 0.02, 0, Math.PI, true);
  s.bezierCurveTo(-0.02, 0.004, -0.006, 0.016, 0, 0.03);
  return s;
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

  // ---- tronco
  j.hips = group("hips", 0, 0.54, 0);
  scaler.add(j.hips);
  const pelvis = mesh(track(capsule(0.075, 0.16)), pal.dark, 0, 0.0, 0);
  pelvis.scale.set(1.25, 0.7, 0.85);
  const belt = mesh(track(new THREE.CylinderGeometry(0.079, 0.079, 0.026, 24)), pal.dark, 0, 0.045, 0);
  belt.scale.set(1.22, 1, 0.86);
  const buckle = mesh(track(new THREE.BoxGeometry(0.035, 0.022, 0.01)), pal.amber, 0, 0.045, 0.069);
  j.hips.add(pelvis, belt, buckle);

  j.spine = group("spine", 0, 0.03, 0);
  j.hips.add(j.spine);
  const abdomen = mesh(track(capsule(0.068, 0.17)), pal.suit, 0, 0.07, 0);
  abdomen.scale.set(1.1, 1, 0.82);
  j.spine.add(abdomen);

  j.chest = group("chest", 0, 0.11, 0);
  j.spine.add(j.chest);
  const torso = mesh(track(capsule(0.095, 0.21)), pal.suit, 0, 0.075, 0);
  torso.scale.set(1.32, 1, 0.84);
  // Painéis laterais grafite (dão forma de "V" ao tronco).
  const sideL = mesh(track(capsule(0.04, 0.17)), pal.dark, 0.1, 0.06, 0);
  const sideR = mesh(track(capsule(0.04, 0.17)), pal.dark, -0.1, 0.06, 0);
  sideL.scale.set(0.6, 1, 0.9);
  sideR.scale.set(0.6, 1, 0.9);
  const emblem = mesh(
    track(new THREE.ExtrudeGeometry(dropShape(), { depth: 0.006, bevelEnabled: true, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 2 })),
    pal.amber, 0, 0.085, 0.077,
  );
  j.chest.add(torso, sideL, sideR, emblem);

  j.neck = group("neck", 0, 0.185, 0);
  j.chest.add(j.neck);
  j.neck.add(mesh(track(new THREE.CylinderGeometry(0.03, 0.034, 0.06, 14)), pal.suit, 0, 0.02, 0));

  // ---- cabeça e máscara
  j.head = group("head", 0, 0.045, 0);
  j.neck.add(j.head);
  const skull = mesh(track(new THREE.SphereGeometry(0.07, 28, 20)), pal.suit, 0, 0.07, 0);
  skull.scale.set(1, 1.2, 1.05);
  // Faixa grafite na testa, ao redor da cabeça.
  const band = mesh(track(new THREE.TorusGeometry(0.069, 0.007, 8, 32)), pal.dark, 0, 0.1, 0);
  band.rotation.x = Math.PI / 2;
  band.scale.set(1.02, 1.08, 1);
  j.head.add(skull, band);

  const lensGeo = track(new THREE.ShapeGeometry(lensShape(1), 6));
  const rimGeo = track(new THREE.ShapeGeometry(lensShape(1.25), 6));
  for (const side of [1, -1]) {
    const eye = group(`eye${side > 0 ? "L" : "R"}`, 0.03 * side, 0.078, 0.064);
    eye.rotation.set(-0.12, 0.45 * side, -0.18 * side);
    eye.scale.set(side, 1, 1); // espelha a lente do outro lado
    const rim = mesh(rimGeo, pal.rim, 0.001, -0.001, 0);
    const lens = mesh(lensGeo, pal.lens, 0, 0, 0.0015);
    eye.add(rim, lens);
    j.head.add(eye);
  }

  // ---- braços (L = lado +x)
  const armGeoU = track(capsule(0.036, 0.16));
  const armGeoF = track(capsule(0.031, 0.15));
  const shoulderGeo = track(new THREE.SphereGeometry(0.045, 16, 12));
  const cuffGeo = track(new THREE.CylinderGeometry(0.036, 0.032, 0.05, 16));
  const handGeo = track(new THREE.SphereGeometry(0.036, 16, 12));
  for (const [side, s] of [["L", 1], ["R", -1]] as const) {
    const upper = group(`upperArm${side}`, 0.135 * s, 0.135, 0);
    j.chest.add(upper);
    upper.add(mesh(shoulderGeo, pal.suit, 0, 0, 0));
    upper.add(mesh(armGeoU, pal.suit, 0, -0.085, 0));
    const fore = group(`foreArm${side}`, 0, -0.17, 0);
    upper.add(fore);
    fore.add(mesh(armGeoF, pal.suit, 0, -0.07, 0));
    fore.add(mesh(cuffGeo, pal.amber, 0, -0.13, 0)); // punho da luva
    const hand = group(`hand${side}`, 0, -0.16, 0);
    fore.add(hand);
    const glove = mesh(handGeo, pal.amber, 0, -0.03, 0.005);
    glove.scale.set(0.95, 1.3, 0.75);
    hand.add(glove);
    j[`upperArm${side}`] = upper;
    j[`foreArm${side}`] = fore;
    j[`hand${side}`] = hand;
  }

  // ---- pernas
  const thighGeo = track(capsule(0.052, 0.22));
  const shinGeo = track(capsule(0.041, 0.21));
  const bootGeo = track(new THREE.CylinderGeometry(0.046, 0.04, 0.11, 16));
  const footGeo = track(capsule(0.032, 0.11));
  for (const [side, s] of [["L", 1], ["R", -1]] as const) {
    const thigh = group(`thigh${side}`, 0.065 * s, -0.03, 0);
    j.hips.add(thigh);
    thigh.add(mesh(thighGeo, pal.suit, 0, -0.11, 0));
    const shin = group(`shin${side}`, 0, -0.24, 0);
    thigh.add(shin);
    shin.add(mesh(shinGeo, pal.suit, 0, -0.1, 0));
    shin.add(mesh(bootGeo, pal.amber, 0, -0.175, 0)); // cano da bota
    const foot = group(`foot${side}`, 0, -0.23, 0);
    shin.add(foot);
    const sole = mesh(footGeo, pal.amber, 0, -0.008, 0.028);
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(1.05, 1, 0.75);
    foot.add(sole);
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
