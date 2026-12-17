# Arquitetura do Spider-Pet

## Visão geral

```
┌──────────────────────── Rust (src-tauri) ─────────────────────────┐
│ lib.rs           comandos invoke + inicialização                   │
│ config.rs        config.json: padrões, validação, migração         │
│ monitors.rs      espaço virtual unificado (unidade "v"), DPI       │
│ windows_manager  1 janela transparente por monitor + vigia (2 s)   │
│ tray.rs          bandeja e janela de configurações                 │
│ idle.rs          segundos sem mouse/teclado (só o tempo)           │
│ stats.rs         stats.json: copos por dia, agenda dos lembretes   │
│ cursor.rs        posição do cursor; áreas clicáveis do balão       │
│ cursor_pull.rs   puxar o cursor com easing; cancelamento           │
│ os_windows.rs    janelas abertas (posição/tamanho) e tela cheia    │
│ shortcuts.rs     Esc global, só durante a puxada                   │
│ state.rs         estado compartilhado (config, layout, pausa)      │
└───────────────▲───────────────────────────────┬───────────────────┘
        invoke  │                               │ eventos
┌───────────────┴──────── WebView (src) ────────▼───────────────────┐
│ index.html + main.ts      janela do personagem (pet-0, pet-1...)   │
│ settings.html + settings/     configurações (React + shadcn/ui)   │
│ bridge/      única porta de entrada para invoke/listen             │
│ config/      tipos espelhados do Rust e conversão de coordenadas   │
│ ui/          depuração, estilos (balão de diálogo no marco 3)      │
│ physics/     mundo (chãos), corpo, passo fixo 120 Hz               │
│ character/   pose, animador (crossfade), comportamento, modelo,    │
│              controlador (só na janela pet-0)                      │
│ renderer/    canvas pequeno por janela, câmera ortográfica, luz    │
│ reminders/   agendador (puro), diretor (balão + reações + copos)   │
│ ui/bubble    balão de diálogo e área clicável                      │
│ ai/          (marco 8)                                             │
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

## Personagem: quem simula e quem desenha

```
 pet-0 (monitor principal)                         pet-1, pet-2...
 ┌─────────────────────────────────────┐          ┌──────────────────┐
 │ PetController                       │          │                  │
 │  física 120 Hz → comportamento →    │ emitTo   │  PetRenderer     │
 │  animador → PetFrame ───────────────┼─────────►│  (só desenha)    │
 │            │                        │ só se o  │                  │
 │            ▼                        │ corpo    └──────────────────┘
 │  PetRenderer (desenha direto)       │ encosta
 └─────────────────────────────────────┘ no monitor
```

- Uma única simulação: o personagem tem uma única posição no espaço virtual.
- `PetFrame` (`src/renderer/frame.ts`): posição do pé (v), altura (v), direção, pose (rotações das juntas), distância até o chão, dormindo.
- **Canvas pequeno**: cada janela tem um canvas só do tamanho da caixa em volta do corpo (1,7 h × 1,6 h), movido com `transform`. Não há canvas do tamanho da tela. Fora do monitor, o canvas é escondido e nada é desenhado. O WebGL só é criado quando o personagem aparece no monitor pela primeira vez.
- Com um monitor só, não há nenhuma mensagem entre janelas: a pet-0 desenha direto.
- Dormindo: depois de 1,2 s de transição, o laço cai para `desempenho.fpsDormindo` (padrão 1 fps; 0 = parado até acordar).

### Modelo provisório e animação

Blender não estava disponível; o modelo provisório é montado em código (`src/character/hero-model.ts`) com cápsulas, esferas e formas extrudadas: traje verde-petróleo, laterais grafite, luvas e botas âmbar, máscara com lentes angulares próprias, gota âmbar no peito. Cerca de 4 mil triângulos.

As animações são procedurais (`src/character/pose.ts`): `idle`, `locomotion` (andar e correr misturados pela velocidade; a fase do passo avança com a distância, para o pé não escorregar), `fall`, `land` (pouso agachado com uma mão no chão) e `sleep` (sentado, cabeça caída). O `Animator` faz crossfade de 0,1 a 0,4 s entre estados e respeita um tempo mínimo em cada um.

Trocar por um .glb do Mixamo (marco 7) troca só `hero-model.ts` e a origem das poses; física, controlador e janelas não mudam.

## Lembretes (marco 3)

```
 a cada 1 s (pet-0)                                    clique no botão
 ReminderDirector.tick ─► dueReminder(agora, config, agenda)        │
        │ venceu                                                    ▼
        ▼                                               director.answer(key, botão)
 personagem para, acena ─► frame.bubble ─► BubbleView (janela onde está a cabeça)
                                              │ set_hit_regions(retângulo em v)
                                              ▼
                              Rust (cursor.rs): ~30×/s lê o cursor; dentro do
                              retângulo → a janela aceita clique; fora → atravessa
```

- **Agendador** (`src/reminders/scheduler.ts`, funções puras): lembretes de intervalo (água, olhos 20-20-20, alongar, postura) e diários (almoço, hora de dormir). Janela de horário (pode atravessar a meia-noite), dias da semana, soneca, "me deixa em paz", 2 min entre lembretes, nada nos primeiros 90 s do app, diários só até 2 h depois da hora. Prioridade: almoço, dormir, água, alongar, olhos, postura.
- Só lembra se você mexeu no computador nos últimos 2 min (se você saiu, ele espera).
- **Textos** com `{nome}`, `{copos}`, `{meta}`, `{hora}` são preenchidos a cada quadro: mudar o nome nas configurações muda a frase do balão aberto na hora.
- **Respostas**: água "Sim" conta um copo (bebe com um copo na mão e comemora); "Depois" adia por `agua.sonecaMin` (fica triste); sem resposta em 3 min conta como "ignorado". Tudo vai para o `stats.json` com data e hora.
- **Clique só no balão**: o cursor em v = posição física do Tauri ÷ escala do monitor principal (nos dois sistemas). O balão registra seu retângulo; a thread `hit-test` liga e desliga `set_ignore_cursor_events` da janela.
- Clique num balão de outro monitor: a janela envia `bubble-answer` para a pet-0, que decide. Cada balão tem uma `key`: resposta a um balão que já fechou é ignorada.

## Teia e cursor real (marco 4)

```
 lembrete de água → acena 1,3 s → webPull(centro do "Sim")
     │
     ├─ pull_blocked_reason?  (opção desligada / sem Acessibilidade / digitou há < 1,5 s)
     │      sim → modo "apontar": a teia vai até o botão e volta; o mouse não se mexe
     │
     └─ modo "puxar": teia lançada no cursor (0,28 s) → gruda → pull_cursor(alvo, 600–1200 ms)
            Rust, thread "cursor-pull", passos de 8 ms:
              lê o cursor → CancelDetector → move (easing cúbico) → … → evento cursor-pull
            A ponta da teia segue o cursor real (cursor_position_v a cada quadro).
            done / cancelled / error → a teia solta (0,22 s)
```

- **O app nunca clica.** Só move o ponteiro; a resposta continua sendo o seu clique.
- **Cancelamento por movimento** (`CancelDetector`): compara onde o cursor está com onde o app o colocou. Para não confundir o atraso normal da leitura com movimento seu, compara com o mais próximo dos dois últimos pontos comandados. Soma o seu movimento numa janela de 150 ms: mais de 40 v contra a puxada, ou 60 v para o lado, cancela.
- **Esc**: `tauri-plugin-global-shortcut` registra a tecla de `sistema.atalhoCancelar` só durante a puxada e libera logo depois. Registrar o Esc o tempo todo faria ele parar de funcionar nos outros apps.
- **Mover**: macOS com `enigo` (gera eventos reais de movimento, por isso precisa de Acessibilidade; coordenadas em pontos = v). Windows com `SetCursorPos` em pixels físicos (v × escala do principal), porque o `enigo` 0.6 no Windows só acerta o monitor principal.
- **"Digitando"**: macOS mede o tempo desde a última tecla (inclui Shift/Ctrl). No Windows não existe essa medida sem ler o teclado; a estimativa é: a última entrada foi bem depois do último movimento do mouse → foi teclado.
- A teia é desenhada em SVG (`renderer/web-layer.ts`) em cada janela por onde passa; o controlador manda o quadro também para os monitores que a teia cruza.
- Com "Sumir em tela cheia" ligado, nenhum lembrete (e portanto nenhuma puxada) acontece durante a tela cheia.

## Janelas do sistema (marco 6)

```
 thread "os-windows" (10×/s; 1×/s dormindo; parada se pausado ou com as opções desligadas)
   macOS:   CGWindowListCopyWindowInfo(na tela, sem área de trabalho) → camada 0, outro processo, alpha > 0
   Windows: EnumWindows → visível, não minimizada, não "cloaked", sem WS_EX_TOOLWINDOW/NOACTIVATE,
            sem Progman/WorkerW/barra de tarefas; DwmGetWindowAttribute(EXTENDED_FRAME_BOUNDS) → px ÷ escala
   → descarta < 120×60 v e fora dos monitores; no máximo 48 (as da frente)
   → tela cheia: a janela mais à frente que toca o monitor cobre ele inteiro (±2 v)
   → mudou? emit_to("pet-0", "os-windows", { windows: [{id, rect}], fullscreen: [ids] })
```

- **Privacidade**: só `id` (número da janela), posição e tamanho saem do Rust. Nunca título, nome do app, conteúdo ou imagem. No log, só a contagem. No macOS, a posição e o tamanho não exigem Gravação de Tela (só os títulos exigiriam, e não são lidos). No Windows, o nome da **classe** da janela é lido só para descartar a área de trabalho e a barra de tarefas, e não sai da função.
- **Custo** medido no macOS: 0,5 ms por leitura (com 2 janelas). A 10×/s ≈ 0,5% de um núcleo.
- **Tela cheia** (`fisica.ocultarEmTelaCheia`, padrão **desligado** por decisão do usuário, que usa o editor em tela cheia): ligado, a janela do pet daquele monitor é escondida (`apply_visibility`, que também respeita a pausa) e `canInterrupt()` devolve falso, então os lembretes esperam.
- `fisica.colidirJanelas` desligado: a lista vai vazia (sem plataformas nem paredes de janela).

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
| `user_idle_seconds` | todas | segundos sem mouse/teclado (nunca o conteúdo) |
| `set_sleeping_label` | só `pet-0` | troca o texto "Fazer ele dormir"/"Acordar" na bandeja |
| `frontend_log` | todas | repassa erros do JavaScript para o log do terminal (até 500 caracteres) |
| `get_stats(day)` | todas | copos e agenda; atualiza a bandeja com os copos do dia |
| `record_water(day, ts, resposta)` | todas | registra "sim", "depois", "ignorado" ou "agora"; valida data, hora e resposta |
| `save_schedule` | só `pet-0` | último disparo de cada lembrete (só nomes conhecidos) |
| `set_quiet_until(ts)` | todas | "me deixa em paz" até `ts` (ou cancela) |
| `set_hit_regions(rects)` | só `pet-*` | até 8 retângulos em v onde a janela aceita clique |
| `open_config_dir` | só `settings` | abre a pasta da config no Finder/Explorer (caminho fixo do app) |
| `cursor_position_v` | todas | posição do cursor em v |
| `pull_blocked_reason` | todas | por que não dá para puxar agora (ou nada) |
| `pull_cursor(target, durationMs)` | só `pet-0` | começa a puxada (assíncrono); valida alvo e duração (300–2000 ms) |
| `cancel_pull` | todas | cancela a puxada |
| `get_permissions` | todas | sistema e se há permissão de Acessibilidade |
| `open_accessibility_settings` | só `settings` | abre os Ajustes do macOS na Acessibilidade (URL fixa) |

| Evento | Carga | Quando |
|---|---|---|
| `config-changed` | `Config` | config salva |
| `layout-changed` | `Layout` | monitores mudaram (vigia a cada 2 s) |
| `pet-paused` | `bool` | Pausar/Retomar na bandeja |
| `tray-action` | `"sleep-toggle" \| "drink-now" \| "summary"` | itens da bandeja (dormir no marco 2; água e resumo no 3) |
| `pet-frame` | `PetFrame` | pet-0 → janela de outro monitor, só quando o corpo encosta nele |
| `bubble-answer` | `{ key, button }` | janela de outro monitor → pet-0 |
| `stats-changed` | `Stats` | copo registrado ou silêncio mudou |
| `bubble-target` | `{ key, x, y }` | janela que desenha o balão → pet-0: centro do botão "Sim" (v) |
| `cursor-pull` | `{ status, reason }` | fim da puxada: `done`, `cancelled` ou `error` |
| `os-windows` | `{ windows: [{ id, rect }], fullscreen: [ids] }` | Rust → pet-0: janelas abertas mudaram |

## Segurança (estado no marco 1)

- Capabilities mínimas: janelas `pet-*` só escutam eventos; `settings` escuta eventos e pode se fechar.
- CSP restritiva: tudo local (`'self'`), sem scripts externos; `blob:`/`data:` liberados só para imagens e modelos carregados pelo Three.js.
- Sem telemetria. **Sem rede, exceto a IA se você ligar** (marco 8: só o Rust fala com `api.anthropic.com`; a página continua sem acesso à internet). Logs não mostram valores da config, só os nomes das seções corrigidas; da IA, só o código de status e o tamanho da resposta.
- Janela `chat` (marco 8): escuta eventos e pode se fechar; o único comando que ela pode usar de verdade é `ai_ask` (os outros conferem o rótulo da janela).

## IA opcional (marco 8)

- **Rust** (`src-tauri/src/ai.rs`): comandos `ai_key_status`, `ai_key_save`, `ai_key_delete` (só a janela de configurações) e `ai_ask` (só `chat` e `pet-0`). A chave fica no cofre do sistema pela crate `keyring` (serviço `dev.spiderpet.app`, conta `anthropic-api-key`) e nunca volta para o frontend.
- `ai_ask(tipo, texto, dia, hora)`: confere **antes de qualquer rede** se a IA está ligada e se o limite do dia não estourou (`check_allowed`); limpa o texto (até 500 caracteres); conta o uso em `stats.json` (`ia: { dia, usadas }`, só o número); chama `POST https://api.anthropic.com/v1/messages` (`anthropic-version: 2026-10-21`) com `ureq` numa thread separada (`spawn_blocking`, tempo máximo de 60 s).
- Pedido: `system` com a personalidade, "português, até 2 frases" e os dados do app (nome, copos, meta, hora); `output_config.effort = "low"`; nos modelos atuais, `fallbacks: "default"` com o cabeçalho `anthropic-beta: server-side-fallback-2026-07-01` (recusa por segurança → a API tenta outro modelo na mesma chamada). Sem `temperature` (recusada nesta versão da API).
- Resposta: junta os blocos `text`, ignora `thinking`/`fallback`, trata `stop_reason: "refusal"`, corta em 2 frases e 280 caracteres. Erros viram frases para o balão (401/403 chave, 402 e limite de gasto sem crédito, 429 muitos pedidos, 5xx/529 ocupada, rede sem internet). O log registra só o código de status e o tamanho da resposta.
- **Frontend**: `src/ai/index.ts` (ponte), `chat.html` + `src/chat/` (React + shadcn/ui) (janelinha aberta pela bandeja, capability `chat-window`), seção **IA** nas configurações. A resposta de uma conversa vai também ao `pet-0` pelo evento `ai-say` → `ReminderDirector.say()` (balão com "Ok", não passa por cima de um lembrete aberto). Depois de beber, `commentAfterDrink()` pede um comentário (só com a IA ligada) e mostra ao fim da animação.
- **CSP sem mudança**: a página nunca acessa a internet; quem chama a API é o Rust.

## Medições

| Data | Marco | Build | Situação | CPU | RAM |
|---|---|---|---|---|---|
| 16/12/2026 | 1 | debug (`tauri dev`) | macOS 26.2, Apple Silicon, 1 monitor, parado | 0,0% | processo do app ≈ 92 MB + 3 processos WebKit ≈ 66 MB (≈ 158 MB) |

| 16/12/2026 | 2 | debug (`tauri dev`) | macOS, 1 monitor, personagem andando, 30 fps, qualidade média | ≈ 20% de um núcleo somando app (≈ 5%), WebContent (≈ 9%) e GPU do WebKit (≈ 6,5%) | WebContent ≈ 134 MB + app ≈ 34 MB + GPU ≈ 35 MB |

| 16/12/2026 | 7 | **release** (`tauri build --no-bundle`, binário 4,6 MB) | macOS 26.2, 1 monitor, antes das otimizações do marco 7, 30 fps sempre | ≈ 13,5% (app 5,4% + WebContent 4,6% + GPU 3,5%) | ≈ 173 MB (app 76 + WebContent 60 + GPU 30 + rede 7) |
| 16/12/2026 | 7 | release | mesma máquina, 15 fps fixos (experimento) | ≈ 10% | — |
| 16/12/2026 | 7 | release | depois: 12 fps parado / 30 fps se movendo, resolução 1,5× na qualidade média, animações do Mixamo | 10% (parado na maior parte) a 13–15% (balançando/escalando) | ≈ 180 MB |

**Onde vai o custo (release)**: o `sample` do macOS mostra a thread principal do app 99% do tempo esperando; o gasto do processo do app vem do coletor de memória do JavaScriptCore e das mensagens do WebKit. O WebContent (JS + Three.js) e a GPU do WebKit escalam com os quadros por segundo. As threads em Rust (janelas 10×/s, cursor, monitores) são desprezíveis. **A meta de 3% não foi atingida** com uma janela WebView transparente do tamanho da tela; o caminho para chegar perto seria desenhar fora do WebView (por exemplo, wgpu/Metal direto no Rust), o que é uma reescrita do renderizador.

Primeira medição do marco 2 (antes de desenhar direto na pet-0, com todo quadro passando pelo Rust): ≈ 29%.

**Desvio das metas (CPU < 3%)**: ainda muito acima. Hipóteses a atacar no marco 7: build de release, desenhar só quando a pose muda de verdade, FPS menor parado (idle a 15 fps), e o custo do macOS de compor uma janela transparente de tela inteira a cada quadro.

Observação: as medições são de build de **debug**. O build de release (otimizado) entra no marco 7, com as metas da seção 12 (abaixo de 150 MB ativo). A contagem dos processos WebKit é aproximada: o macOS divide o WebView em processos separados e parte da memória é compartilhada.
