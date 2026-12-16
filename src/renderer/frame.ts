// Quadro do personagem: o que a janela principal (pet-0) calcula e envia para todas
// as janelas desenharem. Tudo em unidades virtuais (v), exceto a pose (unidades do modelo).

import type { Pose } from "../character/pose";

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
}

/**
 * Caixa de desenho em volta do personagem, em alturas (h).
 * O canvas de cada janela cobre só essa caixa, não a tela inteira (economiza GPU).
 */
export const BOX = { left: -0.85, right: 0.85, top: 1.3, bottom: -0.3 } as const;
export const BOX_W = BOX.right - BOX.left;
export const BOX_H = BOX.top - BOX.bottom;
