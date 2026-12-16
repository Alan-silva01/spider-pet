# Física do Spider-Pet

## Unidades

| Grandeza | Unidade | Observação |
|---|---|---|
| distância | **v** (unidade virtual) | macOS: 1 v = 1 ponto. Windows: 1 v = 1 px físico ÷ escala do monitor principal. Ver `ARQUITETURA.md` |
| tempo | segundo | |
| altura do personagem `h` | v | `160 × personagem.escala` (padrão 160 v) |
| gravidade | v/s² | `fisica.gravidade`, padrão 1800 |

Eixo y cresce **para baixo** (como na tela). O corpo é um ponto: **o pé, no centro**.

## Passo fixo

```
tempo real do quadro ──► acumulador ──► N passos de exatamente 1/120 s
                         (no máximo 0,25 s por quadro, para não "explodir" depois de um travamento)
```

`Simulation.advance(dt, passo)` em `src/physics/body.ts`. O desenho roda a `desempenho.fpsMax` (padrão 30) e a física sempre a 120 Hz, então o resultado não depende do FPS (teste: "o resultado não depende do FPS").

## Constantes do corpo (`defaultParams`)

| Constante | Valor | Para quê |
|---|---|---|
| `accel` | 6 h/s² | acelerar/frear no chão |
| `airAccel` | 1,5 h/s² | pouco controle no ar |
| `maxFallSpeed` | 12 h/s | velocidade terminal |
| `stepUp` | max(4 v, 0,05 h) | degrau que ele sobe andando; acima disso é parede |
| meia largura | 0,18 h | a "frente" do corpo que encosta nas bordas |
| `FLOOR_SNAP` | 2 v | chão que desce até 2 v não vira queda (diferença de arredondamento entre monitores) |

Velocidades do comportamento: andar 0,45 a 0,6 h/s; correr 1,5 a 1,9 h/s.

## Chão e bordas (marco 2)

```
   monitor A               monitor B (mais baixo)
 ┌───────────────┐
 │               │┌───────────────┐
 │      🕷→      ││               │
 ├═══════════════┤│               │   ═══ chão = fim da área útil
 │ barra/Dock    ││       ↓ cai    │
 └───────────────┘├═══════════════┤
                  └───────────────┘
```

- **Chão** de cada monitor = fim da área útil (acima da barra de tarefas/Dock).
- `World.floorBelow(x, y)`: o chão mais alto que ainda está abaixo do pé, entre os monitores cuja faixa horizontal contém x.
- **Andando**, se a frente do corpo sairia de todos os monitores, ele **para** (borda externa).
- Se o chão à frente é **mais alto** que um degrau, é **parede**: ele para e o comportamento vira para o outro lado.
- Se o chão à frente é **mais baixo**, ele sai do chão e **cai** com gravidade.
- **Sem tunelamento**: ao cair, o pouso procura chão entre a altura anterior e a nova (varredura contínua). Mesmo a 30 fps e na velocidade terminal ele não atravessa o chão.

## Pouso

Intensidade = velocidade do impacto ÷ (8 h/s), limitada a 1. Acima de 0,12, toca o pouso agachado (com uma mão no chão) e descansa 0,8 a 1,8 s.

## Troca de monitor

O corpo vive no espaço virtual; os monitores vizinhos encostam em v, então atravessar a fronteira é só x passar de um valor para o outro, sem salto (teste: "anda de um monitor para o vizinho de mesma altura sem salto"). Cada janela desenha a parte do personagem que cai no seu monitor.

Se o monitor onde ele estava é desplugado, ele reaparece caindo do alto do monitor principal.

## Próximos marcos

- Marco 5: corda/pêndulo, soltar no ponto ideal, voo e pouso entre monitores.
- Marco 6: colisão com janelas (swept AABB, escorregar na parede).
