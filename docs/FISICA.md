# Física do Spider-Pet

> Preenchido a partir do Marco 2. Este arquivo registra unidades, constantes e decisões.

## Unidades

- Distância: **v** (unidade virtual; ver `ARQUITETURA.md`). No macOS, 1 v = 1 ponto; no Windows, 1 v = 1 px físico ÷ escala do monitor principal.
- Tempo: segundos. Gravidade em v/s² (padrão 1800, ajustável em `fisica.gravidade`).
- Passo fixo planejado: 120 Hz com acumulador; desenho a 30 ou 60 fps.

## Chão

O chão padrão de cada monitor é o fim da área útil (`workArea.y + workArea.height`), acima da barra de tarefas ou do Dock.

## Próximas seções

- Marco 2: andar no chão e atravessar monitores.
- Marco 5: corda/pêndulo, soltar no ponto ideal, voo e pouso.
- Marco 6: colisão com janelas (swept AABB, escorregar na parede).
