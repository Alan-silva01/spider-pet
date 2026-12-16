# Créditos e licenças dos assets

Todo asset de terceiros precisa de licença que permita o uso (CC0, CC-BY ou termos do Mixamo).
Nada de modelos, texturas, logos ou nomes extraídos de filmes ou jogos.

| Asset | Arquivo | Fonte | Autor | Licença | Link |
|---|---|---|---|---|---|
| Ícone do app (gota + teia) | `assets/icons/app-icon.svg` e `src-tauri/icons/*` | criado para o projeto | Spider-Pet | mesmo licenciamento do projeto | — |
| Ícone da bandeja | `assets/icons/tray-icon.svg` e `src-tauri/icons/tray.png` | criado para o projeto | Spider-Pet | mesmo licenciamento do projeto | — |

## Marco 7: animações do Mixamo

Os **movimentos** de `src/character/clips/mixamo.json` foram transferidos ("retarget") de animações do **Mixamo** (Adobe) para o esqueleto do Teia, com `tools/bake-mixamo.mjs`. O arquivo contém só números (rotações das articulações). Nenhum personagem, malha ou arquivo .fbx do Mixamo é incluído no app ou no repositório.

| Animações (Mixamo) | Uso | Licença |
|---|---|---|
| Idle, Walking, Running, Falling Idle, Hard Landing, Swing To Land, Waving, Drinking, Sleeping Idle, Golf Putt Victory, Sad Idle, Arm Stretching, Dancing Twerk, Climbing Ladder, Hanging Idle, Goalie Throw | movimentos do Teia | termos do Mixamo/Adobe: uso livre de royalties em projetos pessoais e comerciais, sem redistribuir os arquivos de animação como tais | 

Link: https://www.mixamo.com (FAQ de licença: https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html)

Bibliotecas usadas só na ferramenta: `FBXLoader` do three.js (MIT).

## Marco 2

O modelo provisório do Teia é gerado em código (`src/character/hero-model.ts`) com primitivas do Three.js; não usa nenhum arquivo de terceiros. O ambiente de reflexo é o `RoomEnvironment` do próprio Three.js (licença MIT), gerado localmente.

| Biblioteca | Licença | Link |
|---|---|---|
| three.js | MIT | https://github.com/mrdoob/three.js |
