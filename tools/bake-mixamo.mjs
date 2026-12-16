// Transfere ("retarget") animações do Mixamo para o esqueleto do Teia.
//
// Lê os .fbx baixados do Mixamo (qualquer personagem: só o ESQUELETO é usado), mede a
// direção de cada osso quadro a quadro e calcula as rotações equivalentes nas
// articulações do Teia. Gera src/character/clips/mixamo.json (pequeno: só números).
// O personagem do Mixamo NÃO é copiado nem distribuído.
//
// Uso:
//   node tools/bake-mixamo.mjs <pasta-dos-fbx>            gera o JSON
//   node tools/bake-mixamo.mjs <pasta-dos-fbx> --analisar mostra alturas das mãos/quadril
//
// Coordenadas do Mixamo: Y para cima, personagem olhando para +Z (igual ao Teia);
// "Left" = esquerda do personagem = lado L do Teia.

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";

/** Mesma ordem do pose.ts. */
const JOINTS = [
  "hips", "spine", "chest", "neck", "head",
  "upperArmL", "foreArmL", "handL", "upperArmR", "foreArmR", "handR",
  "thighL", "shinL", "footL", "thighR", "shinR", "footR",
];
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FPS = 30;
/** Altura do quadril do Teia em alturas (hero-model: 0,54 cru / 1,065). */
const OUR_HIP = 0.54 / 1.065;

/**
 * Clipes: arquivo, nome no app, laço, trecho [de, até] em s, e como tirar o
 * deslocamento: "xz" (fica no lugar, mantém o sobe-e-desce), "xyz" (tira também a
 * tendência vertical: escada) ou "none".
 */
const CLIPS = [
  { file: "Idle", name: "idle", loop: true, inPlace: "xz" },
  { file: "Walking", name: "walk", loop: true, inPlace: "xz", stride: true },
  { file: "Running", name: "run", loop: true, inPlace: "xz", stride: true },
  { file: "Falling Idle", name: "fall", loop: true, inPlace: "xz" },
  // Pouso de herói (agachado, mãos no chão) e levantar.
  { file: "Hard Landing", name: "land_hard", loop: false, inPlace: "xz", from: "contato", length: 1.7 },
  { file: "Swing To Land", name: "land_soft", loop: false, inPlace: "xz", from: "contato", length: 0.6 },
  { file: "Waving", name: "wave", loop: false, inPlace: "xz" },
  // Bebe com a mão esquerda no Mixamo; o copo do Teia fica na direita: espelha.
  { file: "Drinking", name: "drink", loop: false, inPlace: "xz", seg: [2.0, 6.0], mirror: true },
  { file: "Sleeping Idle", name: "sleep", loop: true, inPlace: "xz", seg: [0, 6.0] },
  { file: "Golf Putt Victory", name: "celebrate", loop: false, inPlace: "xz", seg: [3.2, 6.2] },
  { file: "Sad Idle", name: "sad", loop: true, inPlace: "xz" },
  { file: "Arm Stretching", name: "stretch", loop: false, inPlace: "xz", seg: [0.4, 5.6] },
  { file: "Dancing Twerk", name: "dance", loop: true, inPlace: "xz", seg: [0.2, 4.2] },
  // No Mixamo o boneco da escada está virado meia-volta (de frente para a escada, de
  // costas para a câmera). "turn" desfaz isso: o clipe fica olhando para +Z como os outros.
  { file: "Climbing Ladder", name: "climb", loop: true, inPlace: "xyz", climb: true, turn: true },
  // Pendurado: as mãos ficam onde a teia prende; o corpo não sobe (y do quadril zerado).
  { file: "Hanging Idle", name: "hang", loop: true, inPlace: "xyz0", seg: [0, 2.0] },
  // Lançar a teia: arremesso por cima do ombro com a mão direita. A mão solta (pico de
  // velocidade, acima da cabeça indo para a frente) em ~1,65 s do arquivo.
  { file: "Goalie Throw", name: "throw", loop: false, seg: [1.0, 2.3], release: 1.65 },
];

function load(dir, file) {
  const buf = readFileSync(join(dir, `${file}.fbx`));
  const group = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "");
  let skel = null;
  group.traverse((o) => {
    if (o.isSkinnedMesh && !skel) skel = o.skeleton;
  });
  if (!skel) throw new Error(`${file}: sem esqueleto`);
  const bones = {};
  for (const b of skel.bones) bones[b.name.replace(/^mixamorig:?/, "")] = b;
  const clip = group.animations.reduce((a, b) => (b.duration > a.duration ? b : a));
  return { group, bones, clip };
}

const v3 = () => new THREE.Vector3();
const q4 = () => new THREE.Quaternion();

function snapshot(group, bones) {
  group.updateMatrixWorld(true);
  const pos = {};
  const rot = {};
  for (const [n, b] of Object.entries(bones)) {
    pos[n] = b.getWorldPosition(v3());
    rot[n] = b.getWorldQuaternion(q4());
  }
  return { pos, rot };
}

/** Euler (x, 0, z) que leva (0,−1,0) até a direção d (igual ao aimBone do pose.ts). */
function aim(d) {
  const z = Math.asin(Math.max(-1, Math.min(1, d.x)));
  const x = Math.atan2(-d.z, -d.y);
  const e = new THREE.Euler(x, 0, z, "XYZ");
  return { e, q: new THREE.Quaternion().setFromEuler(e) };
}

const r3 = (n) => Math.round(n * 1000) / 1000;
const eul = (q) => {
  const e = new THREE.Euler().setFromQuaternion(q, "XYZ");
  return [r3(e.x), r3(e.y), r3(e.z)];
};

function retargetFrame(s, bind, hipScale, rootOff) {
  const delta = (n) => s.rot[n].clone().multiply(bind.rot[n].clone().invert());
  const W = {
    hips: delta("Hips"),
    spine: delta("Spine"),
    chest: delta("Spine2"),
    neck: delta("Neck"),
    head: delta("Head"),
  };
  const out = {};
  const inv = (q) => q.clone().invert();
  out.hips = eul(W.hips);
  out.spine = eul(inv(W.hips).multiply(W.spine));
  out.chest = eul(inv(W.spine).multiply(W.chest));
  out.neck = eul(inv(W.chest).multiply(W.neck));
  out.head = eul(inv(W.neck).multiply(W.head));

  const dir = (a, b) => s.pos[b].clone().sub(s.pos[a]).normalize();
  for (const [side, M] of [["L", "Left"], ["R", "Right"]]) {
    // Braço: direção ombro→cotovelo e cotovelo→mão, no espaço do peito.
    const up = aim(dir(`${M}Arm`, `${M}ForeArm`).applyQuaternion(inv(W.chest)));
    const upW = W.chest.clone().multiply(up.q);
    const lo = aim(dir(`${M}ForeArm`, `${M}Hand`).applyQuaternion(inv(upW)));
    out[`upperArm${side}`] = [r3(up.e.x), 0, r3(up.e.z)];
    out[`foreArm${side}`] = [r3(lo.e.x), 0, r3(lo.e.z)];
    out[`hand${side}`] = [0, 0, 0];
    // Perna: quadril→joelho e joelho→tornozelo, no espaço do quadril; pé pela rotação.
    const th = aim(dir(`${M}UpLeg`, `${M}Leg`).applyQuaternion(inv(W.hips)));
    const thW = W.hips.clone().multiply(th.q);
    const sh = aim(dir(`${M}Leg`, `${M}Foot`).applyQuaternion(inv(thW)));
    const shW = thW.clone().multiply(sh.q);
    out[`thigh${side}`] = [r3(th.e.x), 0, r3(th.e.z)];
    out[`shin${side}`] = [r3(sh.e.x), 0, r3(sh.e.z)];
    out[`foot${side}`] = eul(inv(shW).multiply(delta(`${M}Foot`)));
  }
  const hp = s.pos.Hips.clone().sub(bind.pos.Hips).multiplyScalar(hipScale);
  return { joints: out, offset: [r3(hp.x - rootOff[0]), r3(hp.y - rootOff[1]), r3(hp.z - rootOff[2])] };
}

function bake(dir, spec, analyze) {
  const { group, bones, clip } = load(dir, spec.file);
  const bind = snapshot(group, bones);
  const hipScale = OUR_HIP / bind.pos.Hips.y; // cm do Mixamo → alturas do Teia
  const mixer = new THREE.AnimationMixer(group);
  // Uma vez só: em laço, setTime(duração) voltaria ao primeiro quadro.
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();

  const n = Math.max(2, Math.round(clip.duration * FPS) + 1);
  const snaps = [];
  for (let i = 0; i < n; i++) {
    mixer.setTime(Math.min(clip.duration, i / FPS));
    snaps.push(snapshot(group, bones));
  }
  const H = bind.pos.Head.y; // escala de altura para a análise

  if (analyze) {
    const rows = [];
    const step = process.env.PASSO ? Number(process.env.PASSO) : 6;
    for (let i = 0; i < n; i += step) {
      const s = snaps[i];
      const q = snaps[Math.min(n - 1, i + 1)];
      // Velocidade das mãos (alturas/s): o pico mostra a hora de soltar no arremesso.
      const v = (k) => (q.pos[k].distanceTo(s.pos[k]) * FPS) / H;
      const rel = (k) => `${((s.pos[k].x - s.pos.Hips.x) / H).toFixed(2)},${(s.pos[k].y / H).toFixed(2)},${((s.pos[k].z - s.pos.Hips.z) / H).toFixed(2)}`;
      rows.push(`${(i / FPS).toFixed(2)}s quadril ${(s.pos.Hips.y / H).toFixed(2)} mãoE ${rel("LeftHand")} v${v("LeftHand").toFixed(1)} mãoD ${rel("RightHand")} v${v("RightHand").toFixed(1)} cabeça ${(s.pos.Head.y / H).toFixed(2)}`);
    }
    console.log(`\n== ${spec.file} (${clip.duration.toFixed(2)} s)\n${rows.join("\n")}`);
    return null;
  }

  // Trecho.
  let i0 = 0;
  let i1 = n - 1;
  if (spec.from === "contato") {
    // Primeiro quadro depois do ponto mais alto em que o quadril desce abaixo da altura de pé.
    let top = 0;
    for (let i = 0; i < n; i++) if (snaps[i].pos.Hips.y > snaps[top].pos.Hips.y) top = i;
    i0 = top;
    while (i0 < n - 1 && snaps[i0].pos.Hips.y > bind.pos.Hips.y) i0++;
    i1 = Math.min(n - 1, i0 + Math.round((spec.length ?? 1) * FPS));
  }
  if (spec.seg) {
    i0 = Math.round(spec.seg[0] * FPS);
    i1 = Math.min(n - 1, Math.round(spec.seg[1] * FPS));
  }
  const seg = snaps.slice(i0, i1 + 1);

  // Deslocamento a tirar (fica no lugar).
  const frames = seg.map((s) => retargetFrame(s, bind, hipScale, [0, 0, 0]));
  const first = [...frames[0].offset];
  const last = [...frames[frames.length - 1].offset];
  const len = Math.max(1, frames.length - 1);
  let rise = 0;
  frames.forEach((f, i) => {
    const k = i / len;
    if (spec.inPlace !== "none") {
      f.offset[0] = 0;
      f.offset[2] = 0;
    }
    if (spec.inPlace === "xyz0") f.offset[1] = 0;
    if (spec.inPlace === "xyz") {
      // Escada: tira a subida (vira velocidade) e centraliza na altura de pé.
      f.offset[1] = r3(f.offset[1] - (first[1] + (last[1] - first[1]) * k));
    }
  });
  if (spec.inPlace === "xyz") {
    rise = last[1] - first[1];
    const mean = frames.reduce((a, f) => a + f.offset[1], 0) / frames.length;
    for (const f of frames) f.offset[1] = r3(f.offset[1] - mean);
  }
  // Desfaz uma meia-volta do clipe inteiro (gira o quadril π em torno de Y).
  if (spec.turn) {
    const ry = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    for (const f of frames) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...f.joints.hips, "XYZ"));
      f.joints.hips = eul(ry.clone().multiply(q));
    }
  }
  // Espelhar (esquerda ↔ direita): troca os lados e inverte as rotações em Y e Z.
  if (spec.mirror) {
    for (const f of frames) {
      const j = {};
      for (const [k, e] of Object.entries(f.joints)) {
        const other = k.endsWith("L") ? `${k.slice(0, -1)}R` : k.endsWith("R") ? `${k.slice(0, -1)}L` : k;
        j[other] = [e[0], r3(-e[1]), r3(-e[2])];
      }
      f.joints = j;
      f.offset[0] = r3(-f.offset[0]);
    }
  }
  // Passada (andar/correr): quanto o corpo avançaria por ciclo, em alturas.
  const strideH = spec.stride ? r3(Math.hypot(last[0] - first[0], last[2] - first[2])) : undefined;

  const duration = (frames.length - 1) / FPS;
  // Formato compacto: por quadro, [offset x,y,z, depois 3 números por articulação na ordem JOINTS].
  const packed = frames.map((f) => [...f.offset, ...JOINTS.flatMap((j) => f.joints[j])]);
  return {
    name: spec.name,
    fps: FPS,
    loop: spec.loop,
    duration: r3(duration),
    ...(strideH ? { strideH } : {}),
    ...(spec.climb ? { climbSpeedH: r3(rise / duration) } : {}),
    ...(spec.release ? { releaseS: r3(spec.release - (spec.seg ? spec.seg[0] : 0)) } : {}),
    frames: packed,
  };
}

const [dir, flag] = process.argv.slice(2);
if (!dir) {
  console.error("uso: node tools/bake-mixamo.mjs <pasta-dos-fbx> [--analisar]");
  process.exit(1);
}
const analyze = flag === "--analisar";
const out = {};
for (const spec of CLIPS) {
  try {
    const c = bake(dir, spec, analyze);
    if (c) {
      out[c.name] = c;
      console.log(`${spec.file} → ${c.name}: ${c.frames.length} quadros, ${c.duration}s${c.strideH ? `, passada ${c.strideH} h` : ""}${c.climbSpeedH ? `, sobe ${c.climbSpeedH} h/s` : ""}`);
    }
  } catch (e) {
    console.error(`${spec.file}: ${e.message}`);
  }
}
if (!analyze) {
  const target = join(ROOT, "src/character/clips/mixamo.json");
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(out));
  console.log(`\nsalvo em ${target}`);
}
