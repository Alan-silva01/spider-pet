// Quadro do personagem: o que a janela principal (pet-0) calcula e envia para todas
// as janelas desenharem. Tudo em unidades virtuais (v), exceto a pose (unidades do modelo).

import type { Props } from "../character/hero-model";
import type { Pose } from "../character/pose";

export interface BubbleButton {
  id: string;
  label: string;
  primary: boolean;
}

/** Balão de diálogo. `key` muda a cada balão novo (evita responder a um que já fechou). */
export interface BubbleData {
  key: string;
  text: string;
  buttons: BubbleButton[];
}

export interface PetFrame {
  seq: number;
  /** Pé do personagem, em v. */
  x: number;
  y: number;
  /** Altura do personagem, em v. */
  heightV: number;
  /** Rotação Y do corpo (rad). 0 = de frente; +π/2 = virado para a direita. */
  facing: number;
  pose: Pose;
  /** Distância do pé até o chão abaixo (v). 0 quando apoiado. */
  floorDist: number;
  sleeping: boolean;
  /** Estado de animação, para depuração. */
  anim: string;
  bubble: BubbleData | null;
  props: Props;
  /** Fio de teia, da mão até a ponta (v). `null` sem teia. */
  web: WebLine | null;
}

export interface WebLine {
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** 0 = frouxa (ondula), 1 = esticada. */
  tension: number;
  /** Puxando: desenha fios secundários. */
  pulling: boolean;
}

/**
 * Caixa de desenho em volta do personagem, em alturas (h).
 * O canvas de cada janela cobre só essa caixa, não a tela inteira (economiza GPU).
 */
export const BOX = { left: -0.85, right: 0.85, top: 1.3, bottom: -0.3 } as const;
export const BOX_W = BOX.right - BOX.left;
export const BOX_H = BOX.top - BOX.bottom;
