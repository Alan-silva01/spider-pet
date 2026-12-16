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

## Teia e balanço (marco 5)

```
            âncora (topo da área útil, no meio do caminho)
               ●
              ╱ ╲  corda de comprimento máximo L (só puxa, não empurra)
             ╱   ╲
   início  ╱       ╲  solta aqui (o pouso previsto chega no destino
   🕷 ──pulo        ╲            ou o alcance para de crescer)
                      ╲
                        ⤵ voo balístico → pouso
```

1. **Plano** (`planSwing`): destino a pelo menos 3 h. Âncora no meio do caminho, 0,05 h abaixo do topo da área útil (`World.ceilingAbove`). Comprimento máximo da corda = **chão mais alto ao longo do caminho** − âncora − 0,25 h. Assim o arco nunca desce para uma área que não é tela (entre monitores de alturas diferentes).
2. **Lançar** (0,25 s): braço aponta para a âncora; o fio cresce da mão até ela.
3. **Pular**: vy = −3,2 h/s, vx = 2,2 h/s na direção do destino; a corda prende com o comprimento do momento.
4. **Pêndulo** (`applyRope`): depois de cada passo, se o pé passou do comprimento, volta para o círculo e perde só a componente da velocidade que esticaria a corda. Amortecimento de 4% por segundo.
5. **Encurtar**: primeiro a 1,6 h/s até o comprimento máximo (não raspar no chão); depois 0,5 h/s ao passar pelo ponto mais baixo (|ângulo| < 0,3 rad), até 65% do máximo. Encurtar no ponto mais baixo aumenta a velocidade (conservação do momento angular), como num balanço de parquinho.
6. **Soltar no ponto ideal**: a cada passo, `predictLanding` calcula onde ele tocaria o chão do destino se soltasse agora. Solta quando esse ponto alcança o destino; ou quando o alcance começa a cair (passou do ângulo de maior alcance); ou depois de 5 s.
7. **Voo** sem controle no ar (só gravidade), com **teto** no topo da área útil, e pouso pela varredura contínua de sempre. O pouso forte dispara o pouso agachado.

Teste de energia: um pêndulo solto não ganha mais de 2% de energia e perde menos de 15% em 3 s.

Medido no app real (16/12/2026, 1440 × 900): 4 balanços seguidos pousaram a 0, 13, 16 e 1 v do destino.

### Pose de balanço

O corpo gira no **quadril** para ficar alinhado com a corda (`hips.z = −ângulo`), e a raiz é deslocada para o **pé** continuar exatamente no ponto da física. Nessa fase o personagem fica de frente (a rotação acontece no plano da tela).

## "IA de movimento" (sem nada externo)

`chooseSwingTarget`: candidatos são o meio e os quartos dos **outros** monitores (peso 2,5×) e os dois lados do monitor atual (peso 1×), todos a pelo menos 3 h de distância, com peso maior quanto mais longe (até 3×). Um sorteio entre eles evita ficar previsível. O comportamento escolhe "balançar" com peso 1,6, contra 4 para parado, 4 para andar e 1 para correr, sem repetir a mesma ação três vezes.

## Próximos marcos

- Marco 6: colisão com janelas (swept AABB, escorregar na parede), âncoras nas bordas de janelas.
