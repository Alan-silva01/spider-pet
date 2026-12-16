# Animações do Mixamo

> Usadas a partir dos Marcos 2 e 7. Baixar **sem pele** ("Without Skin"), **30 fps**, formato FBX; converter para .glb com `tools/convert/`.
> Usar o Mixamo só com o nosso próprio modelo ou com os bonecos genéricos dele. Nunca com personagens protegidos.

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
