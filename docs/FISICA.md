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
2. **Lançar**: de perfil para a âncora, faz o arremesso por cima do ombro (clipe "Goalie Throw" do Mixamo, 1,3× mais rápido, ≈ 0,5 s até soltar); na hora em que a mão solta, o fio cresce da mão até a âncora (0,25 s). Sem o clipe, braço aponta para a âncora e lança na hora.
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

## Janelas e paredes (marco 6)

### Plataformas de mão única

O **topo** de cada janela aberta vira uma plataforma (`computePlatforms`):

- vale só a parte **visível**: trechos cobertos por uma janela da frente (que contém aquele y) são removidos;
- precisa de espaço para o corpo: o topo tem que estar ao menos 1,05 h abaixo do topo da área útil (janela maximizada não vira plataforma);
- trechos com menos de 0,5 h de largura são descartados.

"Mão única": andando no chão ele **passa na frente** das janelas (elas não são paredes), e subindo ele as atravessa. Só pousa em cima **caindo** (mesma varredura contínua do chão: `floorBelow` olha as plataformas com y ≥ altura anterior). Andando em cima até a beira, o chão "some" e ele cai. Pendurado na teia (`ignorePlatforms`), passa na frente delas; no voo depois de soltar, pode pousar em cima de uma.

**Ir junto com a janela**: quando chega uma lista nova e ele está em pé numa plataforma, o deslocamento da janela dona (mesmo `id`) é somado à posição dele. Se a janela fechar, ele cai.

### Escalada (`ClimbAction`)

```
 parede (borda da tela ou lateral de janela)
   ┃  ← passa por cima quando do outro lado já há chão na altura do pé
   ┃🕷  sobe a ≈ 0,5 h/s, de costas, em X (velocidade casada com a passada)
   ┃
 ──┸── chão  ← anda até encostar (0,55 h/s)
```

- **Paredes candidatas** (`climbCandidates`), sempre no mesmo chão onde ele anda (sem buracos no caminho):
  - bordas da tela: no fim do chão andável a tela acaba (a borda exata é a do monitor);
  - degrau entre monitores de alturas diferentes (sobe do mais baixo para o chão do mais alto);
  - laterais de janelas que descem até 0,5 h do pé, com o topo ao menos 1,2 h acima dele, lateral visível (nenhuma janela da frente cobrindo) e plataforma logo depois da borda.
- **Passar por cima**: a cada passo, confere o ponto do outro lado da parede (1,6 × meia largura) na altura do pé. Se ali há chão a até um degrau de distância (e ele já subiu mais que dois degraus), faz um arco de 0,4 s até lá.
- **Pose** (`climbPose`): de costas para a câmera, grudado na parede, braços em "W" e pernas em losango (cotovelos e joelhos para fora), como uma aranha vista de trás. Mãos e pés por **IK de dois ossos**: a mão e o pé do lado da borda ficam exatamente na borda (o centro do corpo fica a 0,28 h dela). Passada cruzada (mão L com pé R). Quem está apoiado desce no corpo na mesma velocidade em que o corpo sobe (`CLIMB_SPEED_H = curso × ω / π`), então fica parado na tela, sem escorregar; quem está no ar desgruda 0,07 da parede. Teste com o modelo 3D real em `climb-pose.test.ts`.
- **Sem topo** (borda externa da tela): sobe até uma altura sorteada (entre 1,2 h abaixo do teto e 1,6 h acima do chão) ou até o teto, fica pendurado de 0,8 a 2,4 s olhando para você e **desce balançando**: lança a teia **longe**, para dentro da tela (destino a 6–11 h; se a tela não deixar, 5 h e depois 3,5 h), e sai balançando (`SwingAction` com `fromWall`: não cai enquanto lança, **lança agarrado na parede, olhando para trás, com um braço só**, e sai empurrando a parede). Sem espaço para a teia, **pula** (vx = 1,1 h/s para longe da parede, vy = −1,2 h/s). A descida num fio (rapel) foi removida a pedido do usuário.
- Andando normalmente e batendo numa borda da tela, há 40% de chance de ele resolver subir.

### Zip (`ZipAction`)

Lança a teia (arremesso + 0,25 s) num ponto do topo de uma janela e é puxado até lá em 0,4–1,1 s (≈ 6 h/s), num arco de 0,35 h, começando rápido e freando no fim; pousa em pé na plataforma. Só se o destino está ao menos 1,2 h acima, a até 9 h de distância, com o caminho todo dentro da tela.

### Comportamento

Pesos: parado 4, andar 4, correr 1, balançar 1,4, escalar 1,2, zip 1. Se a manobra sorteada não é possível dali (sem parede, sem janela, tela baixa), ele descansa 0,3 s e sorteia de novo.

## Próximos marcos

- Marco 7: animações do Mixamo (escalar, balançar e pousar de verdade) e otimização de CPU.
