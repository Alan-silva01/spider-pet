# Spider-Pet

Mascote 3D de área de trabalho: um herói-aranha **original** chamado **Teia**, que vive sobre a tela, balança em teias entre monitores, esbarra nas janelas abertas e lembra você de beber água, almoçar e fazer pausas.

Feito com **Tauri 2** (Rust) + **Vite/TypeScript** + **Three.js**, para gastar pouca memória e CPU.

> **Estado atual: Marco 8 (IA opcional).** Desligada por padrão. Ligando nas Configurações e colando a sua chave da API do Claude, você conversa com o Teia (bandeja → **Conversar com o Teia…**) e ele comenta quando você bebe água, sempre em até 2 frases. Ver [IA opcional](#ia-opcional).
>
> **Marco 7 (animações do Mixamo e desempenho).** Movimentos do Mixamo transferidos para o Teia (parado, andar, correr, cair, pouso de herói, acenar, beber, dormir deitado, comemorar, triste, alongar, dançar, subir de costas e pendurado na teia). Desempenho: ver limitações.
>
> **Marco 6 (janelas e paredes).** O Teia (modelo provisório) passeia, corre, **balança na teia**, **sobe pelas bordas da tela**, **lança a teia no topo das janelas abertas** e anda em cima delas (indo junto se você arrastar a janela). Lembra você de beber água, almoçar e fazer pausas, e no lembrete de água puxa o seu cursor até o **Sim** (quem clica é você). Animações do Mixamo e otimização chegam no Marco 7. Ver [Roteiro dos marcos](#marcos).

## Requisitos para desenvolver

| Ferramenta | Versão testada | Como instalar |
|---|---|---|
| Rust (rustup) | 1.99 stable | <https://rustup.rs> |
| Node.js | 24 | <https://nodejs.org> ou `nvm` |
| macOS | Xcode Command Line Tools | `xcode-select --install` |
| Windows | WebView2 (já vem no Windows 11) e "Desktop development with C++" do Visual Studio Build Tools | ver <https://v2.tauri.app/start/prerequisites/> |

No macOS, se o terminal não achar o `cargo`, adicione esta linha ao `~/.zshrc` e abra um terminal novo:

```sh
source "$HOME/.cargo/env"
```

## Rodar em modo de desenvolvimento

```sh
npm install
npm run tauri dev
```

O personagem cai do alto da tela e começa a andar sobre o Dock/barra de tarefas. O controle fica na **gota** da barra de menus (macOS) ou da bandeja (Windows): copos de hoje, pausar, dormir/acordar, beber água agora, resumo do dia, configurações e sair. No macOS, os copos do dia aparecem ao lado da gota (ex.: `3/8`).

Os lembretes aparecem num balão ao lado dele. Só o balão aceita clique; o resto da tela continua normal. O app **nunca clica por você**.

O **Modo depuração** (nas configurações) desenha a moldura de cada monitor, a linha do "chão" e uma caixa com o estado do personagem e os quadros por segundo.

## Testes

```sh
npm test                               # testes do frontend (Vitest)
cd src-tauri && cargo test             # testes do Rust
npm run typecheck                      # checagem de tipos do TypeScript
```

O roteiro de teste manual de cada marco está em [`docs/TESTES_MANUAIS.md`](docs/TESTES_MANUAIS.md).

## IA opcional

- **Vem desligada.** Desligada, o app **não usa a internet** para nada.
- Para ligar: Configurações → **IA** → marque "Ligar a IA" e cole a sua chave da API do Claude (crie em console.anthropic.com → API Keys; o uso é cobrado na sua conta de lá). A chave vai para o **cofre do sistema** (Chaves do macOS / Gerenciador de Credenciais do Windows), nunca para o `config.json` nem para o log.
- **Conversar**: bandeja → **Conversar com o Teia…**. A resposta aparece na janelinha e no balão dele.
- **Comentário**: depois de beber água (no lembrete ou pela bandeja), ele comenta o seu dia em uma frase.
- **O que vai para a IA**: só o que você digitar, o seu nome, os copos de hoje, a meta e a hora. **Nunca** a tela, a lista ou os títulos de janelas, arquivos ou teclas.
- Respostas cortadas em **até 2 frases**. Limite de mensagens por dia (padrão 30). Sem internet, chave recusada, sem crédito, IA ocupada ou limite atingido: ele avisa no balão e o app segue normal.
- Modelo padrão: `claude-opus-5-5` (dá para trocar no campo "Modelo"). Pedidos com pouco "pensamento" (`effort: low`) para responder rápido. Se o modelo recusar uma pergunta por segurança, a própria API tenta com outro modelo ("fallback" do servidor).

## Permissões

| Sistema | Permissão | Para quê | Sem ela |
|---|---|---|---|
| macOS | Acessibilidade | a teia mover o seu cursor até o "Sim" | a teia só aponta para o botão |
| Windows | nenhuma | — | janelas de apps abertos como administrador podem não aceitar o cursor movido pelo app |

Para andar em cima das janelas, o app lê só a posição e o tamanho delas (nunca título, conteúdo ou imagem). No macOS isso **não** precisa de Gravação de Tela.

Na primeira vez no macOS, as configurações abrem sozinhas com essa explicação. Em modo de desenvolvimento, o macOS dá a permissão ao **app do terminal** que rodou `npm run tauri dev` (Terminal, iTerm, VS Code...). Depois de liberar, feche e abra o Spider-Pet de novo.

Para ver na hora: bandeja → **Lembrar de água agora**. A contagem dos intervalos fica salva, então reiniciar o app não empurra o próximo lembrete para frente.

A puxada é cancelada se você mexer o mouse contra ela ou apertar **Esc** (configurável). O Esc só fica reservado durante a puxada (cerca de 1 s), para não atrapalhar outros apps.

## Onde fica a configuração

| Sistema | Caminho |
|---|---|
| macOS | `~/Library/Application Support/dev.spiderpet.app/config.json` |
| Windows | `%APPDATA%\dev.spiderpet.app\config.json` |

Na mesma pasta fica o `stats.json`: copos por dia (últimos 60 dias) e quando cada lembrete apareceu por último.

Se o arquivo estiver corrompido, o app guarda uma cópia (`config.json.corrompido-<número>`) e volta aos padrões.

## Documentação

- [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md): como as peças se encaixam, coordenadas, medições.
- [`docs/FISICA.md`](docs/FISICA.md): física (Marcos 2, 5 e 6).
- [`docs/ANIMACOES_MIXAMO.md`](docs/ANIMACOES_MIXAMO.md): animações a baixar.
- [`docs/TESTES_MANUAIS.md`](docs/TESTES_MANUAIS.md): roteiros de teste.
- [`ASSETS_CREDITS.md`](ASSETS_CREDITS.md): origem e licença de cada asset.

## Personagem e propriedade intelectual

O Teia é um personagem **original**. Não usamos modelos, texturas, símbolos ou nomes do Homem-Aranha nem de qualquer filme ou jogo. Todo asset de terceiros precisa de licença que permita o uso (CC0, CC-BY ou termos do Mixamo) e fica registrado em `ASSETS_CREDITS.md`.

## Marcos

| # | Marco | Estado |
|---|---|---|
| 1 | Esqueleto: janelas por monitor, bandeja, config | **pronto** |
| 2 | Personagem em cena (modelo, idle/walk/sleep, troca de monitor) | **pronto** (modelo provisório) |
| 3 | Lembrete de água e configurações completas | **pronto** |
| 4 | Teia e cursor real | **pronto** |
| 5 | Balanço e física entre telas | **pronto** |
| 6 | Colisão com janelas abertas | **pronto** |
| 7 | Acabamento e desempenho | **pronto** (meta de CPU não atingida; ver limitações) |
| 8 | IA opcional | **pronto** (sem teste com chave real; ver limitações) |
| 9 | Empacotamento (.exe/.msi/.dmg) e CI | a fazer |

## Limitações conhecidas (até agora)

- Linux não é suportado.
- Ainda não há instância única: abrir o app duas vezes cria dois ícones na bandeja.
- Tela cheia: por padrão ele **continua aparecendo** (escolha do usuário). Ligando "Sumir quando um app estiver em tela cheia", ele some e os lembretes esperam. O app não detecta o "Não perturbe" do sistema.
- No macOS, uma janela em tela cheia de verdade fica num Espaço próprio; as outras janelas (de outros Espaços) não aparecem para ele até você voltar para elas.
- O Pomodoro opcional ainda não existe.
- A soneca ("Depois") fica só na memória: se o app reiniciar, o lembrete adiado volta a seguir o intervalo normal.
- **IA (marco 8) sem teste com chave real**: o pedido, as respostas e os erros têm testes automáticos, mas nenhuma conversa de verdade foi feita (não usamos a sua chave). Teste pelo roteiro manual do marco 8.
- O modelo é **provisório** (feito em código, sem Blender). Os movimentos vêm do Mixamo (ver `docs/ANIMACOES_MIXAMO.md`); lançar a teia e puxar continuam calculados.
- **CPU acima da meta de 3%**: no build final (release), ≈ 10% de um núcleo com ele parado e 13–15% com ele se movendo (somando o app e os processos do WebKit). Memória ≈ 180 MB (meta: 150 MB). A maior parte é custo fixo do macOS para mostrar uma página web transparente do tamanho da tela e da limpeza de memória do motor JavaScript. Para gastar menos: Configurações → Desempenho → "Quadros por segundo" (ex.: 20) e qualidade "baixa".
- Testado só no macOS com 1 monitor. Windows e vários monitores ainda sem teste real (ver roteiro manual).
