# Arquitetura do Spider-Pet

## Visão geral

```
┌──────────────────────── Rust (src-tauri) ─────────────────────────┐
│ lib.rs           comandos invoke + inicialização                   │
│ config.rs        config.json: padrões, validação, migração         │
│ monitors.rs      espaço virtual unificado (unidade "v"), DPI       │
│ windows_manager  1 janela transparente por monitor + vigia (2 s)   │
│ tray.rs          bandeja e janela de configurações                 │
│ state.rs         estado compartilhado (config, layout, pausa)      │
└───────────────▲───────────────────────────────┬───────────────────┘
        invoke  │                               │ eventos
┌───────────────┴──────── WebView (src) ────────▼───────────────────┐
│ index.html + main.ts      janela do personagem (pet-0, pet-1...)   │
│ settings.html + settings.ts   janela de configurações              │
│ bridge/      única porta de entrada para invoke/listen             │
│ config/      tipos espelhados do Rust e conversão de coordenadas   │
│ ui/          depuração, estilos (balão de diálogo no marco 3)      │
│ renderer/ character/ physics/ reminders/ ai/   (próximos marcos)   │
└────────────────────────────────────────────────────────────────────┘
```

O Rust é a fonte da verdade da config e dos monitores. As janelas só leem e reagem a eventos.

## Janelas

| Rótulo | Página | Características |
|---|---|---|
| `pet-<n>` | `index.html` | uma por monitor; cobre o monitor inteiro; transparente, sem borda, sem sombra, sempre no topo, fora da barra de tarefas, sem foco, clique atravessa (`set_ignore_cursor_events(true)`), visível em todos os espaços de trabalho |
| `settings` | `settings.html` | janela normal, aberta pela bandeja |

No macOS o app usa `ActivationPolicy::Accessory`: sem ícone no Dock e sem tomar o menu do app ativo. A transparência no macOS exige `macOSPrivateApi: true` (impede publicação na Mac App Store, o que não é objetivo).

Fechar a janela de configurações não encerra o app (`prevent_exit`). Só "Sair" encerra.

## Espaço virtual e DPI (unidade "v")

A física e o personagem vivem num único sistema de coordenadas, a unidade **v**. Cada janela converte para seus pixels CSS só na hora de desenhar:

```
css_local = (v − origem_v_do_monitor) × css_per_v
```

| Sistema | O que é 1 v | `css_per_v` | Por quê |
|---|---|---|---|
| macOS | 1 ponto | sempre 1 | o macOS já organiza os monitores em pontos, contínuos entre telas |
| Windows | 1 px físico ÷ escala do monitor principal | escala_principal ÷ escala_do_monitor | o Windows organiza em pixels físicos; dividir cada monitor pela própria escala abriria buracos na fronteira |

Exemplo no Windows: principal 4K a 150% e secundário 1080p a 100% à direita. Em v, o principal mede 2560 de largura e o secundário começa exatamente em x = 2560. No secundário, 1 v = 1,5 px CSS. Testes: `monitors.rs` (Rust) e `src/config/coords.test.ts` (TS).

Consequência no Windows com DPI misto: o personagem mantém o mesmo tamanho em **pixels físicos** dos dois lados da fronteira, então não há salto ao atravessar. Em monitores de densidade muito diferente ele parece um pouco maior ou menor fisicamente. Essa foi a troca escolhida, porque um salto de tamanho no meio da fronteira seria pior.

O **chão** padrão de cada monitor é o fim da **área útil** (`work_area`), acima da barra de tarefas ou do Dock.

## Configuração

1. lê o JSON cru → 2. `migrate` (versões antigas → atual) → 3. desserializa com padrões nos campos ausentes → 4. `sanitize` corrige faixas (intervalos, horários `HH:MM`, textos sem caracteres de controle, caminho do modelo só dentro de `assets/`).

Gravação atômica (`.tmp` + rename). JSON inválido → cópia `config.json.corrompido-<ts>` + padrões + aviso na janela de configurações.

Aplicação ao vivo: `save_config` (só aceito da janela `settings`) valida, grava e emite `config-changed` para todas as janelas.

## Comandos e eventos

| Comando | Quem chama | Faz |
|---|---|---|
| `get_bootstrap` | todas | id do monitor, layout, config, pausa, sistema |
| `save_config` / `reset_config` | só `settings` | valida, grava, emite `config-changed` |
| `config_dir_path` | todas | caminho da pasta da config |
| `take_startup_warning` | todas | aviso de config corrompida (uma vez) |

| Evento | Carga | Quando |
|---|---|---|
| `config-changed` | `Config` | config salva |
| `layout-changed` | `Layout` | monitores mudaram (vigia a cada 2 s) |
| `pet-paused` | `bool` | Pausar/Retomar na bandeja |
| `tray-action` | `"sleep-toggle" \| "drink-now" \| "summary"` | itens da bandeja (lógica nos marcos 2 e 3) |

## Segurança (estado no marco 1)

- Capabilities mínimas: janelas `pet-*` só escutam eventos; `settings` escuta eventos e pode se fechar.
- CSP restritiva: tudo local (`'self'`), sem scripts externos; `blob:`/`data:` liberados só para imagens e modelos carregados pelo Three.js.
- Sem rede, sem telemetria. Logs não mostram valores da config, só os nomes das seções corrigidas.

## Medições

| Data | Marco | Build | Situação | CPU | RAM |
|---|---|---|---|---|---|
| 16/12/2026 | 1 | debug (`tauri dev`) | macOS 26.2, Apple Silicon, 1 monitor, parado | 0,0% | processo do app ≈ 92 MB + 3 processos WebKit ≈ 66 MB (≈ 158 MB) |

Observação: a medição é de build de **debug**. O build de release (otimizado) entra no marco 7, com as metas da seção 12 (abaixo de 150 MB ativo). A contagem dos processos WebKit é aproximada: o macOS divide o WebView em processos separados e parte da memória é compartilhada.
