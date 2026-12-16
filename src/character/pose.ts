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

/**
 * Subindo pela parede, de perfil e olhando para ela (o controlador vira o corpo).
 * Mão sobre mão: um braço estica para cima enquanto o outro puxa; os joelhos sobem
 * alternados. `phase` avança só enquanto sobe; parado, ele só respira.
 * Rotação X negativa = para a frente (na direção da parede).
 */
export function climbPose(phase: number, clock: number): Pose {
  const p = zeroPose();
  const s = Math.sin(phase);
  const breathe = Math.sin(clock * 2) * 0.03;
  p.joints.spine = [-0.12, 0, 0];
  p.joints.chest = [-0.05 + breathe, 0, 0];
  p.joints.head = [-0.35, 0, 0]; // olhando para cima
  p.joints.upperArmL = [-2.65 - 0.4 * s, 0, 0.12];
  p.joints.upperArmR = [-2.65 + 0.4 * s, 0, -0.12];
  p.joints.foreArmL = [-0.35 - 0.45 * Math.max(0, -s), 0, 0];
  p.joints.foreArmR = [-0.35 - 0.45 * Math.max(0, s), 0, 0];
  p.joints.thighL = [-0.85 + 0.45 * s, 0, 0.06];
  p.joints.thighR = [-0.85 - 0.45 * s, 0, -0.06];
  p.joints.shinL = [1.25 - 0.3 * s, 0, 0];
  p.joints.shinR = [1.25 + 0.3 * s, 0, 0];
  p.joints.footL = [-0.25, 0, 0];
  p.joints.footR = [-0.25, 0, 0];
  return p;
}
