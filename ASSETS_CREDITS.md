# Créditos e licenças dos assets

Todo asset de terceiros precisa de licença que permita o uso (CC0, CC-BY ou termos do Mixamo).
Nada de modelos, texturas, logos ou nomes extraídos de filmes ou jogos.

| Asset | Arquivo | Fonte | Autor | Licença | Link |
|---|---|---|---|---|---|
| Ícone do app (gota + teia) | `assets/icons/app-icon.svg` e `src-tauri/icons/*` | criado para o projeto | Spider-Pet | mesmo licenciamento do projeto | — |
| Ícone da bandeja | `assets/icons/tray-icon.svg` e `src-tauri/icons/tray.png` | criado para o projeto | Spider-Pet | mesmo licenciamento do projeto | — |

Modelos 3D e animações do Mixamo entram a partir do Marco 2.

## Marco 2

O modelo provisório do Teia é gerado em código (`src/character/hero-model.ts`) com primitivas do Three.js; não usa nenhum arquivo de terceiros. O ambiente de reflexo é o `RoomEnvironment` do próprio Three.js (licença MIT), gerado localmente.

| Biblioteca | Licença | Link |
|---|---|---|
| three.js | MIT | https://github.com/mrdoob/three.js |
