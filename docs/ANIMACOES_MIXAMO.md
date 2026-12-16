# Animações do Mixamo

> **Como funciona (marco 7):** o app **não** usa o boneco do Mixamo. A ferramenta
> `tools/bake-mixamo.mjs` lê o **esqueleto** de cada .fbx (pode ser baixado em qualquer
> personagem, inclusive o boneco padrão), mede a direção de cada osso quadro a quadro e
> calcula as rotações equivalentes nas articulações do Teia ("retarget"). O resultado é
> só um arquivo de números: `src/character/clips/mixamo.json` (~330 KB, 30 quadros/s).
> Nenhum arquivo do Mixamo vai para o app ou para o repositório.

## Passo a passo para trocar ou adicionar uma animação

1. No mixamo.com, escolha a animação. Em andar e correr, marque **In Place** (opcional: a ferramenta tira o deslocamento sozinha).
2. Baixe em **FBX Binary**, **30 fps**. "With Skin" ou "Without Skin" tanto faz (só o esqueleto é lido).
3. Ponha os .fbx numa pasta (ex.: `~/Downloads`) com o nome que está em `CLIPS`, no topo de `tools/bake-mixamo.mjs`.
4. Para ver as alturas das mãos e do quadril ao longo do tempo (e escolher o trecho): `node tools/bake-mixamo.mjs ~/Downloads --analisar`.
5. Gere: `node tools/bake-mixamo.mjs ~/Downloads`. Rode `npx vitest run src/character/clips.test.ts` (confere no modelo 3D do Teia: pés no chão, mão na boca ao beber etc.).

### Como a transferência é feita

- Tronco (quadril, coluna, peito, pescoço, cabeça): a **rotação** de cada osso em relação à pose de referência do Mixamo (pose T), aplicada à articulação correspondente do Teia.
- Braços e pernas: a **direção** de cada osso (ombro→cotovelo, cotovelo→mão, quadril→joelho, joelho→tornozelo), porque a pose de referência do Mixamo (braços abertos) é diferente da do Teia (braços para baixo). Pés: rotação, como o tronco.
- Raiz: o sobe-e-desce do quadril, na escala do quadril do Teia (0,507 altura / quadril do Mixamo). Deslocamento para frente/lados é removido (ele anda pela física); na escada, a subida vira velocidade (`climbSpeedH`) e na passada, o avanço por ciclo vira `strideH` (para os pés não patinarem).
- `mirror`: troca esquerda/direita (a de beber usa a mão esquerda no Mixamo; o copo do Teia fica na direita).

### Clipes atuais

| No app | Arquivo do Mixamo | Trecho | Observação |
|---|---|---|---|
| idle | Idle | todo | |
| walk / run | Walking / Running | todo | misturados pela velocidade, na mesma fase; passada 0,84 h e 1,82 h |
| fall | Falling Idle | todo | |
| land (forte) | Hard Landing | do contato até levantar (1,7 s) | pouso de herói, agachado; impacto > 0,5 |
| land (leve) | Swing To Land | do contato (0,5 s) | |
| wave | Waving | todo | |
| drink | Drinking | 2 a 6 s, espelhado | |
| sleep | Sleeping Idle | 0 a 6 s | deitado |
| celebrate | Golf Putt Victory | 3,2 a 6,2 s | |
| sad | Sad Idle | todo | |
| stretch | Arm Stretching | 0,4 a 5,6 s | |
| dance | Dancing Twerk | 0,2 a 4,2 s | ação rara do comportamento |
| climb | Climbing Ladder | todo | no Mixamo vem virado meia-volta (`turn` desfaz); no app fica **de perfil, olhando para a borda da tela**, a 0,24 h dela (a mão encosta na borda); sobe 0,32 h/s |
| swing (pendurado) | Hanging Idle (só as pernas) | 0 a 2 s | braços calculados: as duas mãos juntas no fio, acima da cabeça, com o corpo alinhado à corda (as mãos abertas do Mixamo não seguram um fio) |
| web_shoot na parede | Climbing Ladder + braço calculado | — | saindo da parede: continua agarrado, olha para trás por cima do ombro e lança com o braço do lado da câmera (arma atrás da cabeça e estica para a âncora); o outro braço e as pernas seguem na parede |
| web_shoot (lançar a teia) | Goalie Throw | 1,0 a 2,3 s, 1,3× mais rápido | de perfil para o alvo; alvo à esquerda → espelhado; tronco inclina para trás em alvo alto; a teia sai em `releaseS` (0,65 s do clipe) |

Continua procedural (`pose.ts`): `pull` (segurar e puxar o cursor, o braço **mira** no cursor) e os que não têm clipe.

**A teia sai da mão de verdade**: `hand-probe.ts` monta uma cópia do esqueleto (sem desenhar), aplica a pose e a direção do quadro e mede onde as mãos estão. Pendurado, o fio sai do meio das duas mãos; lançando, da mão que arremessa; puxando, da mão mais perto do cursor. Se o JSON não tiver um clipe, o animador usa a pose procedural.

## Estados internos e sugestões (referência)

| Estado interno | Animação sugerida no Mixamo | Observação |
|---|---|---|
| idle | respirando, observando | |
| idle_crouch | agachado em alerta (quatro apoios na borda) | |
| walk / run | andar, correr | misturadas pela velocidade |
| jump_start / jump_air / land | pulo e pouso (incluindo pouso agachado) | |
| climb_wall | escalar parede | teto = mesma animação girada |
| hang_idle | pendurado numa borda | |
| swing | balançando (corpo esticado, braço levantado) | pode vir de "hanging" + ajuste |
| web_shoot | arremesso de braço | |
| pull | puxar com as duas mãos | |
| fall | caindo | |
| slide_wall | deslizar em parede | |
| stun | atordoado | |
| sleep | dormindo | |
| drink | bebendo água | |
| wave / celebrate / sad | reações aos lembretes | |
| stretch | alongando | |

## Situação nos marcos 2 a 5

Procedurais também: `wave`, `drink`, `celebrate`, `sad`, `stretch` (marco 3), `web_shoot` e `pull` (marco 4, braço mirando o alvo) e `swing` (marco 5, corpo girado no quadril para seguir a corda, as duas mãos juntas acima da cabeça segurando a teia) e `climb` (marco 6, de costas, em X, mãos e pés por IK de dois ossos grudados na parede).

## Situação no marco 2

Ainda não há clipes do Mixamo. Os estados `idle`, `walk`/`run` (um estado só, `locomotion`, misturado pela velocidade), `fall`, `land` e `sleep` são **procedurais** em `src/character/pose.ts`, com os mesmos nomes de juntas que o esqueleto final vai usar. Quando os clipes chegarem, o `AnimationMixer` passa a gerar as poses e os procedurais ficam como reserva.

Os nomes exatos dos arquivos e as adaptações feitas serão anotados aqui quando baixados.
