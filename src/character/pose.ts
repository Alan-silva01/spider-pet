// Poses do personagem: rotações (radianos, ordem XYZ) de cada junta + deslocamento da raiz.
//
// Convenções do modelo (personagem de pé, olhando para +z, altura 1, pés em y = 0):
// - coxa/braço com rotação X NEGATIVA balança para a FRENTE;
// - canela com rotação X POSITIVA dobra o joelho (pé vai para trás);
// - antebraço com rotação X NEGATIVA dobra o cotovelo (mão vai para a frente);
// - braço do lado +x ("L") abre para fora com Z positivo; o do lado −x ("R"), com Z negativo.
//
// Estas funções são puras e determinísticas: dado o tempo e a fase, a pose é sempre a mesma.
// A animação é procedural no modelo provisório; com o modelo do Mixamo (marco 7), o
// AnimationMixer passa a gerar as poses e este arquivo continua servindo de reserva.

export const JOINTS = [
  "hips", "spine", "chest", "neck", "head",
  "upperArmL", "foreArmL", "handL", "upperArmR", "foreArmR", "handR",
  "thighL", "shinL", "footL", "thighR", "shinR", "footR",
] as const;

export type JointName = (typeof JOINTS)[number];
export type Vec3 = [number, number, number];

export interface Pose {
  /** Deslocamento da raiz em unidades do modelo (altura do personagem = 1). */
  offset: Vec3;
  joints: Record<JointName, Vec3>;
}

export function zeroPose(): Pose {
  const joints = {} as Record<JointName, Vec3>;
  for (const j of JOINTS) joints[j] = [0, 0, 0];
  return { offset: [0, 0, 0], joints };
}

export function clonePose(p: Pose): Pose {
  const joints = {} as Record<JointName, Vec3>;
  for (const j of JOINTS) joints[j] = [...p.joints[j]];
  return { offset: [...p.offset], joints };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Mistura duas poses (t = 0 → a, t = 1 → b). */
export function blendPoses(a: Pose, b: Pose, t: number): Pose {
  const k = Math.min(1, Math.max(0, t));
  const out = zeroPose();
  for (let i = 0; i < 3; i++) out.offset[i] = lerp(a.offset[i], b.offset[i], k);
  for (const j of JOINTS) {
    const ja = a.joints[j];
    const jb = b.joints[j];
    out.joints[j] = [lerp(ja[0], jb[0], k), lerp(ja[1], jb[1], k), lerp(ja[2], jb[2], k)];
  }
  return out;
}

export const smoothstep = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

// ------------------------------------------------------------------ geradores

/** Parado, respirando, olhando em volta. `t` em segundos. */
export function idlePose(t: number): Pose {
  const p = zeroPose();
  const breath = Math.sin(t * 2.1);
  const sway = Math.sin(t * 0.7);
  // Olhar em volta: duas senoides lentas que de vez em quando se somam.
  const look = Math.sin(t * 0.37) * 0.55 + Math.sin(t * 0.13 + 1) * 0.25;

  p.offset[1] = breath * 0.002;
  p.joints.hips = [0, 0, sway * 0.025];
  p.joints.spine = [0.02 + breath * 0.01, 0, -sway * 0.02];
  p.joints.chest = [breath * 0.02, 0, 0];
  p.joints.neck = [0, look * 0.4, 0];
  p.joints.head = [0.05 + Math.sin(t * 0.5) * 0.05, look * 0.4, 0];

  // Postura de herói: pernas um pouco abertas, braços soltos e levemente abertos.
  p.joints.thighL = [0, 0, 0.07];
  p.joints.thighR = [0, 0, -0.07];
  p.joints.footL = [0, 0, -0.07];
  p.joints.footR = [0, 0, 0.07];
  p.joints.upperArmL = [0.05 + breath * 0.02, 0, 0.16 + breath * 0.015];
  p.joints.upperArmR = [0.05 + breath * 0.02, 0, -0.16 - breath * 0.015];
  p.joints.foreArmL = [-0.25, 0, 0];
  p.joints.foreArmR = [-0.25, 0, 0];
  return p;
}

/**
 * Andar/correr. `phase` avança com a distância percorrida (o pé não escorrega);
 * `run` vai de 0 (andar) a 1 (correr) e mistura as duas amplitudes.
 */
export function locomotionPose(phase: number, run: number, t: number): Pose {
  const p = zeroPose();
  const r = Math.min(1, Math.max(0, run));
  const s = Math.sin(phase);
  const c = Math.cos(phase);

  const legAmp = lerp(0.45, 0.85, r);
  const kneeAmp = lerp(0.75, 1.5, r);
  const armAmp = lerp(0.35, 0.9, r);
  const lean = lerp(0.04, 0.28, r);

  // Quique: mais baixo quando as pernas estão abertas (sin = ±1).
  p.offset[1] = -Math.abs(s) * lerp(0.012, 0.03, r) + (r > 0.5 ? Math.abs(c) * 0.02 * r : 0);

  p.joints.hips = [0, s * 0.08, 0];
  p.joints.spine = [lean, -s * 0.1, 0];
  p.joints.chest = [lean * 0.4, -s * 0.12, 0];
  p.joints.neck = [-lean * 0.6, s * 0.05, 0];
  p.joints.head = [-lean * 0.5 + Math.sin(t * 0.8) * 0.03, 0, 0];

  // Perna L vai para a frente quando sin > 0; o joelho dobra na fase de balanço.
  p.joints.thighL = [-s * legAmp - r * 0.15, 0, 0.03];
  p.joints.thighR = [s * legAmp - r * 0.15, 0, -0.03];
  p.joints.shinL = [0.1 + kneeAmp * Math.max(0, c), 0, 0];
  p.joints.shinR = [0.1 + kneeAmp * Math.max(0, -c), 0, 0];
  p.joints.footL = [-0.2 * Math.max(0, c) + 0.15 * s, 0, 0];
  p.joints.footR = [-0.2 * Math.max(0, -c) - 0.15 * s, 0, 0];

  // Braços ao contrário das pernas; cotovelos mais dobrados correndo.
  p.joints.upperArmL = [s * armAmp, 0, 0.1];
  p.joints.upperArmR = [-s * armAmp, 0, -0.1];
  p.joints.foreArmL = [-lerp(0.3, 1.5, r) - Math.max(0, s) * 0.3, 0, 0];
  p.joints.foreArmR = [-lerp(0.3, 1.5, r) - Math.max(0, -s) * 0.3, 0, 0];
  return p;
}

/** Caindo: braços para cima e para fora, pernas um pouco dobradas, leve agitação. */
export function fallPose(t: number): Pose {
  const p = zeroPose();
  const w = Math.sin(t * 9) * 0.12;
  p.joints.spine = [-0.1, 0, 0];
  p.joints.head = [-0.15, 0, 0];
  p.joints.upperArmL = [-0.3, 0, 2.2 + w];
  p.joints.upperArmR = [-0.3, 0, -2.2 - w];
  p.joints.foreArmL = [-0.4, 0, 0];
  p.joints.foreArmR = [-0.4, 0, 0];
  p.joints.thighL = [-0.5 + w, 0, 0.1];
  p.joints.thighR = [-0.2 - w, 0, -0.1];
  p.joints.shinL = [0.9, 0, 0];
  p.joints.shinR = [0.6, 0, 0];
  return p;
}

/**
 * Pouso agachado, com uma mão no chão. `k` = intensidade (0..1), vem da velocidade do impacto.
 */
export function landPose(k: number): Pose {
  const p = zeroPose();
  const d = Math.min(1, Math.max(0, k));
  p.offset[1] = -0.2 * d;
  p.offset[2] = 0;
  p.joints.hips = [0, 0, 0];
  p.joints.spine = [0.45 * d, 0, 0];
  p.joints.chest = [0.25 * d, 0, 0];
  p.joints.neck = [-0.35 * d, 0, 0];
  p.joints.head = [-0.3 * d, 0, 0];
  p.joints.thighL = [-1.25 * d, 0, 0.25];
  p.joints.thighR = [-0.6 * d, 0, -0.2];
  p.joints.shinL = [1.9 * d, 0, 0];
  p.joints.shinR = [1.7 * d, 0, 0];
  p.joints.footL = [-0.5 * d, 0, 0];
  p.joints.footR = [0.2 * d, 0, 0];
  // Mão direita no chão, braço esquerdo aberto para equilibrar.
  p.joints.upperArmR = [-0.75 * d, 0, -0.2];
  p.joints.foreArmR = [-0.15 * d, 0, 0];
  p.joints.upperArmL = [0.2, 0, 0.9 * d + 0.15];
  p.joints.foreArmL = [-0.6 * d, 0, 0];
  return p;
}

/** Dormindo sentado no chão, joelhos para cima, cabeça caída. `t` em segundos. */
export function sleepPose(t: number): Pose {
  const p = zeroPose();
  const breath = Math.sin(t * 1.1);
  // A raiz desce até o quadril encostar no chão (a base do quadril fica a ~0,45 de altura).
  p.offset[1] = -0.45;
  p.joints.hips = [0, 0, 0];
  p.joints.spine = [0.35 + breath * 0.015, 0, 0];
  p.joints.chest = [0.15 + breath * 0.02, 0, 0];
  p.joints.neck = [0.35, 0, 0.1];
  p.joints.head = [0.4, 0.15, 0.12];
  p.joints.thighL = [-1.35, 0, 0.18];
  p.joints.thighR = [-1.35, 0, -0.18];
  p.joints.shinL = [1.95, 0, 0];
  p.joints.shinR = [1.95, 0, 0];
  p.joints.footL = [-0.4, 0, 0];
  p.joints.footR = [-0.4, 0, 0];
  // Braços apoiados nos joelhos.
  p.joints.upperArmL = [-0.9, 0, 0.25];
  p.joints.upperArmR = [-0.9, 0, -0.25];
  p.joints.foreArmL = [-0.9, 0, -0.3];
  p.joints.foreArmR = [-0.9, 0, 0.3];
  return p;
}

// ------------------------------------------------------------------ reações (marco 3)

/** Acenando com a mão esquerda, olhando para você. */
export function wavePose(t: number): Pose {
  const p = idlePose(t);
  p.joints.neck = [0, 0, 0];
  p.joints.head = [0.05, 0, Math.sin(t * 2) * 0.06];
  p.joints.upperArmL = [-0.2, 0, 2.5];
  p.joints.foreArmL = [-0.25, 0, Math.sin(t * 9) * 0.45];
  p.joints.handL = [0, 0, Math.sin(t * 9 - 0.6) * 0.25];
  return p;
}

/** Bebendo: copo na mão direita, cabeça inclinando para trás aos goles. */
export function drinkPose(t: number): Pose {
  const p = idlePose(t);
  const sip = 0.5 - 0.5 * Math.cos(Math.min(t, 2.6) * 2.4); // 0..1..0 a cada gole
  p.joints.neck = [-0.1 * sip, 0, 0];
  p.joints.head = [-0.35 * sip, 0, 0];
  p.joints.chest = [-0.05 * sip, 0, 0];
  p.joints.upperArmR = [-1.05 - 0.15 * sip, 0, -0.45];
  p.joints.foreArmR = [-1.95, 0, 0.25];
  p.joints.handR = [-0.3 - 0.5 * sip, 0, 0];
  return p;
}

/** Comemorando: braços para cima e pulinhos. */
export function celebratePose(t: number): Pose {
  const p = zeroPose();
  const hop = Math.abs(Math.sin(t * 7));
  p.offset[1] = 0.045 * hop;
  p.joints.spine = [-0.08, 0, 0];
  p.joints.head = [-0.15, 0, Math.sin(t * 3.5) * 0.1];
  p.joints.upperArmL = [-0.15, 0, 2.7 + hop * 0.15];
  p.joints.upperArmR = [-0.15, 0, -2.7 - hop * 0.15];
  p.joints.foreArmL = [-0.3, 0, 0];
  p.joints.foreArmR = [-0.3, 0, 0];
  p.joints.thighL = [-0.25 * (1 - hop), 0, 0.08];
  p.joints.thighR = [-0.25 * (1 - hop), 0, -0.08];
  p.joints.shinL = [0.5 * (1 - hop), 0, 0];
  p.joints.shinR = [0.5 * (1 - hop), 0, 0];
  p.joints.footL = [-0.2 * (1 - hop) + 0.3 * hop, 0, 0];
  p.joints.footR = [-0.2 * (1 - hop) + 0.3 * hop, 0, 0];
  return p;
}

/** Triste: ombros caídos, cabeça baixa. */
export function sadPose(t: number): Pose {
  const p = idlePose(t * 0.5);
  p.offset[1] = -0.01;
  p.joints.spine = [0.3, 0, 0];
  p.joints.chest = [0.12, 0, 0];
  p.joints.neck = [0.3, 0, 0];
  p.joints.head = [0.35, Math.sin(t * 0.8) * 0.15, 0];
  p.joints.upperArmL = [0.15, 0, 0.06];
  p.joints.upperArmR = [0.15, 0, -0.06];
  p.joints.foreArmL = [-0.1, 0, 0];
  p.joints.foreArmR = [-0.1, 0, 0];
  return p;
}

/** Alongando: braços esticados para cima, balançando de um lado para o outro. */
export function stretchPose(t: number): Pose {
  const p = zeroPose();
  const sway = Math.sin(t * 1.4);
  p.offset[1] = 0.012;
  p.joints.hips = [0, 0, sway * 0.06];
  p.joints.spine = [-0.12, 0, -sway * 0.18];
  p.joints.chest = [-0.06, 0, -sway * 0.1];
  p.joints.head = [-0.2, 0, 0];
  p.joints.upperArmL = [0, 0, 2.95];
  p.joints.upperArmR = [0, 0, -2.95];
  p.joints.foreArmL = [0, 0, 0.2];
  p.joints.foreArmR = [0, 0, -0.2];
  p.joints.thighL = [0, 0, 0.08];
  p.joints.thighR = [0, 0, -0.08];
  p.joints.footL = [0.3, 0, -0.08];
  p.joints.footR = [0.3, 0, 0.08];
  return p;
}

// ------------------------------------------------------------------ teia (marco 4)

/**
 * Para onde apontar o braço. `angle` é a rotação Z do braço no plano da tela
 * (0 = para baixo, π/2 = para a direita, π = para cima, −π/2 = para a esquerda).
 * `side` = qual braço: "L" (lado direito da tela) ou "R".
 */
export interface Aim {
  angle: number;
  side: "L" | "R";
}

/** Ângulo do braço para um alvo, a partir do vetor ombro→alvo na tela (y para baixo). */
export function aimFor(dx: number, dyScreen: number): Aim {
  const angle = Math.atan2(dx, dyScreen); // atan2(dx, −dyCima) com dyCima = −dyScreen
  return { angle, side: dx >= 0 ? "L" : "R" };
}

/** Lançando a teia: braço esticado na direção do alvo, com um tranco no começo. */
export function webShootPose(t: number, aim: Aim): Pose {
  const p = idlePose(t);
  const kick = Math.max(0, 1 - t / 0.15) * 0.25;
  const s = aim.side === "L" ? 1 : -1;
  const other = aim.side === "L" ? "R" : "L";
  p.joints[`upperArm${aim.side}`] = [-0.15, 0, aim.angle + kick * s];
  p.joints[`foreArm${aim.side}`] = [0, 0, 0];
  p.joints[`hand${aim.side}`] = [0, 0, 0.2 * s];
  p.joints[`upperArm${other}`] = [0.1, 0, -0.35 * s];
  p.joints[`foreArm${other}`] = [-0.5, 0, 0];
  p.joints.spine = [0, 0, -0.1 * s];
  p.joints.neck = [0, 0, 0.05 * s];
  return p;
}

/** Puxando: os dois braços na direção da teia, puxadas ritmadas, base firme e corpo para trás. */
export function pullPose(t: number, aim: Aim): Pose {
  const p = zeroPose();
  const s = aim.side === "L" ? 1 : -1;
  const other = aim.side === "L" ? "R" : "L";
  const tug = 0.5 + 0.5 * Math.sin(t * 9);
  p.offset[1] = -0.05;
  p.joints.hips = [0, 0, 0.05 * s];
  p.joints.spine = [-0.08, 0, 0.22 * s]; // inclina para longe do alvo
  p.joints.chest = [0, 0, 0.05 * s];
  p.joints.neck = [0, 0, -0.15 * s];
  p.joints.head = [0, 0, -0.1 * s];
  p.joints[`upperArm${aim.side}`] = [-0.2, 0, aim.angle - 0.15 * s * tug];
  p.joints[`foreArm${aim.side}`] = [-0.3 - 0.5 * tug, 0, 0];
  p.joints[`upperArm${other}`] = [-0.3, 0, aim.angle + 0.25 * s - 0.1 * s * (1 - tug)];
  p.joints[`foreArm${other}`] = [-0.9 - 0.4 * (1 - tug), 0, 0];
  // Base larga, joelhos dobrados.
  p.joints.thighL = [-0.35, 0, 0.18];
  p.joints.thighR = [-0.35, 0, -0.18];
  p.joints.shinL = [0.65, 0, 0];
  p.joints.shinR = [0.65, 0, 0];
  p.joints.footL = [-0.3, 0, -0.15];
  p.joints.footR = [-0.3, 0, 0.15];
  return p;
}

// ------------------------------------------------------------------ balanço (marco 5)

/** Altura do quadril (pivô) em unidades normalizadas do modelo. */
const HIP_H = 0.507;

/**
 * Pendurado na teia: o corpo inteiro gira no quadril para ficar alinhado com a corda,
 * braço esquerdo esticado para cima segurando a teia, pernas juntas balançando.
 * `ropeAngle` = ângulo da corda em relação à vertical (positivo = âncora à direita).
 * O deslocamento da raiz compensa a rotação para o PÉ continuar no ponto da física.
 */
export function swingPose(t: number, ropeAngle: number): Pose {
  const p = zeroPose();
  const a = -ropeAngle;
  p.joints.hips = [0, 0, a];
  // Pé em relação ao quadril: (0, −H) girado por a → (H sin a, −H cos a).
  p.offset = [-HIP_H * Math.sin(a), -(HIP_H - HIP_H * Math.cos(a)), 0];
  const kick = Math.sin(t * 3.2);
  // As duas mãos se encontram acima da cabeça, no eixo do corpo (ombros a ±0,135,
  // braço de ~0,37 → inclinação de asin(0,135/0,37) ≈ 0,37 rad para dentro).
  // A ponta da teia fica nesse ponto (SWING_HAND_H no swing.ts).
  p.joints.spine = [0, 0, 0];
  p.joints.head = [-0.25, 0, 0];
  p.joints.upperArmL = [0, 0, Math.PI + 0.37];
  p.joints.upperArmR = [0, 0, -(Math.PI + 0.37)];
  p.joints.foreArmL = [0, 0, 0];
  p.joints.foreArmR = [0, 0, 0];
  p.joints.handL = [0, 0, 0];
  p.joints.handR = [0, 0, 0];
  p.joints.thighL = [-0.25 + kick * 0.15, 0, 0.04];
  p.joints.thighR = [-0.05 - kick * 0.15, 0, -0.04];
  p.joints.shinL = [0.45, 0, 0];
  p.joints.shinR = [0.6, 0, 0];
  p.joints.footL = [0.35, 0, 0];
  p.joints.footR = [0.35, 0, 0];
  return p;
}

// ------------------------------------------------------------------ escalada (marco 6)
//
// Estilo "aranha na parede", pensado para a câmera de frente do app: ele fica DE COSTAS
// para você, grudado na parede (a área de trabalho), com braços e pernas abertos em X,
// cotovelos e joelhos para fora, como uma aranha vista de trás. A mão e o pé do lado
// da borda tocam exatamente a borda da tela. Passada cruzada (mão esquerda junto com o
// pé direito); quem está apoiado fica GRUDADO no lugar enquanto o corpo sobe.
//
// Mãos e pés são posicionados por cinemática inversa (IK de dois ossos): primeiro
// escolhemos onde cada um toca; depois calculamos ombro/cotovelo e quadril/joelho.
//
// Unidades: as do modelo cru (altura 1,065; ver hero-model.ts), com o tronco reto.

/** Distância (em alturas) entre o centro do corpo e a borda da tela, escalando. */
export const CLIMB_WALL_DIST = 0.28;
/** Virado de costas para a câmera. */
export const CLIMB_FACING = Math.PI;
const RAW = 1.065;
const STROKE = 0.26; // curso de cada apoio (cru)
/** Velocidade angular da passada (rad/s) e velocidade de subida correspondente (alturas/s). */
export const CLIMB_GAIT_W = 6.5;
export const CLIMB_SPEED_H = ((STROKE / RAW) * CLIMB_GAIT_W) / Math.PI;

type V3 = [number, number, number];
type M3 = [number, number, number, number, number, number, number, number, number]; // linha a linha

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const norm = (a: V3): V3 => mul(a, 1 / (len(a) || 1));

function mm(a: M3, b: M3): M3 {
  const r = new Array(9).fill(0) as M3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
}
const mv = (m: M3, v: V3): V3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const tr = (m: M3): M3 => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
const rx = (t: number): M3 => [1, 0, 0, 0, Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t)];
const rz = (t: number): M3 => [Math.cos(t), -Math.sin(t), 0, Math.sin(t), Math.cos(t), 0, 0, 0, 1];

/** Euler XYZ (como o Three.js: R = Rx·Ry·Rz) de uma matriz de rotação. */
function eulerXYZ(m: M3): V3 {
  const y = Math.asin(Math.max(-1, Math.min(1, m[2])));
  if (Math.abs(m[2]) < 0.9999) return [Math.atan2(-m[5], m[8]), y, Math.atan2(-m[1], m[0])];
  return [Math.atan2(m[7], m[4]), y, 0];
}

/** Rotação (só X e Z) que leva o osso, que aponta para baixo em repouso, até a direção `d`. */
function aimBone(d: V3): { e: V3; m: M3 } {
  // Rx(x)·Rz(z)·(0,−1,0) = (sin z, −cos z·cos x, −cos z·sin x)
  const z = Math.asin(Math.max(-1, Math.min(1, d[0])));
  const x = Math.atan2(-d[2], -d[1]);
  return { e: [x, 0, z], m: mm(rx(x), rz(z)) };
}

/**
 * IK de dois ossos: raiz `s`, alvo `t`, comprimentos l1/l2, `pole` = para onde o
 * cotovelo/joelho aponta. Devolve as rotações do osso de cima, do de baixo e a
 * matriz acumulada (para orientar mão/pé).
 */
function twoBone(s: V3, t: V3, l1: number, l2: number, pole: V3): { a: V3; b: V3; acc: M3 } {
  let to = sub(t, s);
  const d = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min(l1 + l2 - 1e-3, len(to)));
  const n = norm(to);
  to = mul(n, d);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const r = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const pp = norm(sub(pole, mul(n, dot(pole, n))));
  const elbow = add(mul(n, a), mul(pp, r)); // relativo à raiz
  const up = aimBone(norm(elbow));
  const foreWorld = norm(sub(to, elbow));
  const lo = aimBone(mv(tr(up.m), foreWorld)); // no espaço do osso de cima
  return { a: up.e, b: lo.e, acc: mm(up.m, lo.m) };
}

/** Posições cruas das raízes dos membros com o tronco reto (ver hero-model.ts). */
const SHOULDER = (s: number): V3 => [0.135 * s, 0.54 + 0.03 + 0.11 + 0.135, 0];
const HIP = (s: number): V3 => [0.065 * s, 0.54 - 0.03, 0];
const ARM = [0.17, 0.16] as const;
const LEG = [0.24, 0.23] as const;
/** Plano da parede à frente da barriga (z local, cru). */
const WALL_Z = 0.13;

/**
 * Pose de escalada (de costas). `gait` = fase da passada (avança só subindo);
 * `dir` = lado da borda (1 = direita da tela); `look` 0–1 = quanto vira a cabeça
 * por cima do ombro para olhar você (pendurado).
 */
export function climbPose(gait: number, clock: number, dir: 1 | -1, look = 0): Pose {
  const p = zeroPose();
  // De costas, o lado local +x (L) aparece à ESQUERDA da tela. O lado da borda é:
  const wallSide = dir === 1 ? -1 : 1; // sinal local do lado que toca a borda
  const reach = CLIMB_WALL_DIST * RAW; // distância lateral (crua) do centro até a borda

  /** Curso do apoio: no apoio (0..π) desce de +1 a −1 (grudado enquanto o corpo sobe); no ar volta. */
  const cycle = (ph: number) => {
    const a = ((ph % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    if (a < Math.PI) return { u: 1 - (2 * a) / Math.PI, lift: 0 };
    const k = (a - Math.PI) / Math.PI;
    return { u: -1 + 2 * k, lift: Math.sin(Math.PI * k) };
  };

  // Tronco colado na parede; cabeça olhando para cima ou, pendurado, por cima do ombro.
  const breathe = Math.sin(clock * 2.2) * 0.02;
  p.joints.chest = [breathe, 0, 0];
  const turn = -wallSide * look; // vira para o lado de dentro da tela
  p.joints.neck = [-0.1 * (1 - look), 0.45 * turn, 0];
  p.joints.head = [-0.4 * (1 - look), 0.75 * turn, 0];

  for (const side of ["L", "R"] as const) {
    const s = side === "L" ? 1 : -1;
    const handPh = gait + (side === "L" ? 0 : Math.PI);
    const footPh = gait + (side === "L" ? Math.PI : 0);

    // Mão: aberta para o lado e para cima; a do lado da borda fica exatamente na borda.
    const h = cycle(handPh);
    const hx = s * reach;
    const hy = 0.97 + (h.u * STROKE) / 2;
    const ht: V3 = [hx, hy, WALL_Z - 0.027 - h.lift * 0.07];
    // Cotovelo para fora e um pouco para baixo.
    const arm = twoBone(SHOULDER(s), ht, ARM[0], ARM[1], [s * 1, -0.7, -0.3]);
    p.joints[`upperArm${side}`] = arm.a;
    p.joints[`foreArm${side}`] = arm.b;
    // Palma na parede, dedos para cima e para fora.
    p.joints[`hand${side}`] = eulerXYZ(mm(tr(arm.acc), rz(Math.PI - s * 0.5)));

    // Pé: aberto, joelho para fora e para cima (agachado de sapo).
    const f = cycle(footPh);
    const fx = s * (reach - 0.02);
    const fy = 0.27 + (f.u * STROKE) / 2;
    const ft: V3 = [fx, fy, WALL_Z - 0.04 - f.lift * 0.07];
    const leg = twoBone(HIP(s), ft, LEG[0], LEG[1], [s * 1, 0.8, -0.35]);
    p.joints[`thigh${side}`] = leg.a;
    p.joints[`shin${side}`] = leg.b;
    // Sola na parede, ponta para cima e para fora.
    p.joints[`foot${side}`] = eulerXYZ(mm(tr(leg.acc), mm(rz(-s * 0.6), rx(-Math.PI / 2))));
  }
  void wallSide;
  return p;
}
