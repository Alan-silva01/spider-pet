# Spider-Pet

Mascote 3D de área de trabalho: um herói-aranha **original** chamado **Teia**, que vive sobre a tela, balança em teias entre monitores, esbarra nas janelas abertas e lembra você de beber água, almoçar e fazer pausas.

Feito com **Tauri 2** (Rust) + **Vite/TypeScript** + **Three.js**, para gastar pouca memória e CPU.

> **Estado atual: Marco 2 (personagem em cena).** O Teia (modelo provisório) cai na tela, anda, corre, para, dorme e atravessa monitores. Os lembretes chegam no Marco 3. Ver [Roteiro dos marcos](#marcos).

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

O personagem cai do alto da tela e começa a andar sobre o Dock/barra de tarefas. O controle fica na **gota** da barra de menus (macOS) ou da bandeja (Windows): pausar, dormir/acordar, configurações e sair.

O **Modo depuração** (nas configurações) desenha a moldura de cada monitor, a linha do "chão" e uma caixa com o estado do personagem e os quadros por segundo.

## Testes

```sh
npm test                               # testes do frontend (Vitest)
cd src-tauri && cargo test             # testes do Rust
npm run typecheck                      # checagem de tipos do TypeScript
```

O roteiro de teste manual de cada marco está em [`docs/TESTES_MANUAIS.md`](docs/TESTES_MANUAIS.md).

## Onde fica a configuração

| Sistema | Caminho |
|---|---|
| macOS | `~/Library/Application Support/dev.spiderpet.app/config.json` |
| Windows | `%APPDATA%\dev.spiderpet.app\config.json` |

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
| 3 | Lembrete de água e configurações completas | a fazer |
| 4 | Teia e cursor real | a fazer |
| 5 | Balanço e física entre telas | a fazer |
| 6 | Colisão com janelas abertas | a fazer |
| 7 | Acabamento e desempenho | a fazer |
| 8 | IA opcional | a fazer |
| 9 | Empacotamento (.exe/.msi/.dmg) e CI | a fazer |

## Limitações conhecidas (até agora)

- Linux não é suportado.
- Ainda não há instância única: abrir o app duas vezes cria dois ícones na bandeja.
- "Beber água agora" e "Resumo do dia" ainda não fazem nada visível (Marco 3).
- O modelo é **provisório** (feito em código, sem Blender) e as animações são procedurais; os clipes do Mixamo entram no Marco 7.
- Consumo de CPU ainda acima da meta (≈ 20% de um núcleo em build de depuração, com ele andando). Otimização no Marco 7.
- Testado só no macOS com 1 monitor. Windows e vários monitores ainda sem teste real (ver roteiro manual).
