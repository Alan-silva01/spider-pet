//! Spider-Pet: ponto de entrada do backend Rust.
//!
//! Módulos do marco 1:
//! - `config`: config.json (padrões, validação, migração);
//! - `monitors`: espaço virtual unificado e DPI;
//! - `windows_manager`: uma janela transparente por monitor;
//! - `tray`: bandeja do sistema;
//! - `idle`: tempo ocioso do usuário (marco 2: ele dorme quando você para);
//! - `stats`: contador de copos e agenda dos lembretes (marco 3);
//! - `cursor`: posição do cursor e áreas clicáveis do balão (marco 3);
//! - `cursor_pull` + `shortcuts`: a teia puxa o cursor até o "Sim" (marco 4).

mod ai;
mod config;
mod cursor;
mod cursor_pull;
mod idle;
mod logfile;
mod monitors;
mod native_render;
mod os_windows;
mod shortcuts;
mod state;
mod stats;
mod tray;
mod windows_manager;

use config::Config;
use monitors::{Layout, RectV};
use stats::Stats;
use std::collections::BTreeMap;
use serde::Serialize;
use state::AppState;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WebviewWindow};

/// Argumentos do WebView2 (Windows; nos outros sistemas são ignorados). TODAS as
/// janelas precisam usar os mesmos, senão o WebView2 recusa criar a janela.
/// - os três primeiros são os padrões do wry (sem mini menu e sem SmartScreen);
/// - `--enable-unsafe-swiftshader`: se a placa de vídeo estiver bloqueada (driver
///   antigo, política da empresa, área de trabalho remota), o WebGL roda por software
///   em vez de não existir. Sem isso o personagem simplesmente não aparece.
pub const WEBVIEW_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --enable-unsafe-swiftshader";

/// Tudo que uma janela precisa para começar.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Bootstrap {
    /// Id do monitor desta janela (`None` na janela de configurações).
    monitor_id: Option<usize>,
    layout: Layout,
    config: Config,
    paused: bool,
    platform: &'static str,
    /// O personagem é desenhado pelo Rust (placa de vídeo), não pelo WebView.
    native_render: bool,
}

#[tauri::command]
fn get_bootstrap(window: WebviewWindow, state: State<'_, AppState>, native: State<'_, native_render::NativeRender>) -> Bootstrap {
    Bootstrap {
        native_render: native.available(),
        monitor_id: windows_manager::monitor_id_from_label(window.label()),
        layout: state.layout.lock().unwrap().clone(),
        config: state.config.lock().unwrap().clone(),
        paused: state.is_paused(),
        platform: std::env::consts::OS,
    }
}

/// Aviso da leitura da config (mostrado uma vez, na janela de configurações).
#[tauri::command]
fn take_startup_warning(state: State<'_, AppState>) -> Option<String> {
    state.startup_warning.lock().unwrap().take()
}

#[tauri::command]
fn config_dir_path(state: State<'_, AppState>) -> String {
    state.config_dir.display().to_string()
}

/// Salva a config vinda da janela de configurações e avisa todas as janelas (aplicação ao vivo).
/// Só a janela `settings` pode chamar. Os valores são validados no Rust (`sanitize`).
#[tauri::command]
fn save_config(window: WebviewWindow, app: AppHandle, state: State<'_, AppState>, config: Config) -> Result<Config, String> {
    if window.label() != tray::SETTINGS_LABEL {
        return Err("operação não permitida nesta janela".into());
    }
    apply_config(&app, &state, config)
}

#[tauri::command]
fn reset_config(window: WebviewWindow, app: AppHandle, state: State<'_, AppState>) -> Result<Config, String> {
    if window.label() != tray::SETTINGS_LABEL {
        return Err("operação não permitida nesta janela".into());
    }
    apply_config(&app, &state, Config::default())
}

/// Segundos desde o último uso de mouse/teclado (só o tempo, nunca o conteúdo).
#[tauri::command]
fn user_idle_seconds() -> f64 {
    idle::user_idle_seconds()
}

/// A janela principal do personagem (`pet-0`) avisa se ele está dormindo,
/// para o item da bandeja mostrar "Fazer ele dormir" ou "Acordar".
#[tauri::command]
fn set_sleeping_label(window: WebviewWindow, state: State<'_, AppState>, sleeping: bool) -> Result<(), String> {
    if window.label() != windows_manager::pet_label(0) {
        return Err("operação não permitida nesta janela".into());
    }
    state.sleeping.store(sleeping, std::sync::atomic::Ordering::Relaxed);
    if let Some(item) = state.sleep_item.lock().unwrap().as_ref() {
        item.set_text(if sleeping { "Acordar" } else { "Fazer ele dormir" }).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Repassa mensagens e erros do frontend para o log do Rust (sem dados pessoais:
/// só mensagens técnicas do próprio app). Limitado a 500 caracteres.
#[tauri::command]
fn frontend_log(window: WebviewWindow, level: String, message: String) {
    let msg: String = message.chars().filter(|c| !c.is_control() || *c == ' ').take(500).collect();
    match level.as_str() {
        "error" => log::error!("[{}] {msg}", window.label()),
        "warn" => log::warn!("[{}] {msg}", window.label()),
        _ => log::info!("[{}] {msg}", window.label()),
    }
}

fn is_main_pet(window: &WebviewWindow) -> bool {
    window.label() == windows_manager::pet_label(0)
}

/// Estatísticas + atualiza a bandeja com os copos do `day` (data local "AAAA-MM-DD").
#[tauri::command]
fn get_stats(app: AppHandle, state: State<'_, AppState>, day: String) -> Result<Stats, String> {
    if !stats::is_valid_day(&day) {
        return Err("data inválida".into());
    }
    let s = state.stats.lock().unwrap().clone();
    tray::show_cups(&app, s.cups_on(&day), state.config.lock().unwrap().agua.meta_copos);
    Ok(s)
}

/// Registra a resposta ao lembrete de água ("sim", "depois", "ignorado", "agora").
#[tauri::command]
fn record_water(app: AppHandle, state: State<'_, AppState>, day: String, ts: i64, resposta: String) -> Result<Stats, String> {
    let snapshot = {
        let mut s = state.stats.lock().unwrap();
        s.record_water(&day, ts, &resposta)?;
        stats::save(&state.config_dir, &s)?;
        s.clone()
    };
    tray::show_cups(&app, snapshot.cups_on(&day), state.config.lock().unwrap().agua.meta_copos);
    let _ = app.emit("stats-changed", &snapshot);
    Ok(snapshot)
}

/// Agenda dos lembretes (último disparo de cada um). Só a janela principal grava.
#[tauri::command]
fn save_schedule(window: WebviewWindow, state: State<'_, AppState>, agenda: BTreeMap<String, i64>, diarios: BTreeMap<String, String>) -> Result<(), String> {
    if !is_main_pet(&window) {
        return Err("operação não permitida nesta janela".into());
    }
    let mut s = state.stats.lock().unwrap();
    s.set_schedule(agenda, diarios);
    stats::save(&state.config_dir, &s)
}

/// "Me deixa em paz por 1h" (ou `None` para cancelar).
#[tauri::command]
fn set_quiet_until(app: AppHandle, state: State<'_, AppState>, ts: Option<i64>) -> Result<Stats, String> {
    let snapshot = {
        let mut s = state.stats.lock().unwrap();
        s.set_quiet_until(ts);
        stats::save(&state.config_dir, &s)?;
        s.clone()
    };
    let _ = app.emit("stats-changed", &snapshot);
    Ok(snapshot)
}

/// Retângulos (em v) onde esta janela deve aceitar clique. Lista vazia = clique atravessa tudo.
#[tauri::command]
fn set_hit_regions(window: WebviewWindow, regions: State<'_, cursor::HitRegions>, rects: Vec<RectV>) -> Result<(), String> {
    if windows_manager::monitor_id_from_label(window.label()).is_none() {
        return Err("operação não permitida nesta janela".into());
    }
    regions.set(window.label(), cursor::sanitize_rects(rects)?);
    Ok(())
}

/// Posição atual do cursor em v (para a teia seguir o ponteiro).
#[tauri::command]
fn cursor_position_v(app: AppHandle) -> Option<cursor_pull::PointV> {
    cursor::cursor_v(&app).map(|(x, y)| cursor_pull::PointV { x, y })
}

/// Pode puxar o cursor agora? `None` = pode; senão, o motivo (o frontend mostra a teia só até perto do botão).
#[tauri::command]
fn pull_blocked_reason(app: AppHandle) -> Option<String> {
    cursor_pull::blocked_reason(&app)
}

/// Puxa o cursor real até `target` (v). NUNCA clica. Resultado pelo evento `cursor-pull`.
/// Assíncrono: registrar o atalho de cancelar precisa da thread principal livre.
#[tauri::command]
async fn pull_cursor(window: WebviewWindow, app: AppHandle, target: cursor_pull::PointV, duration_ms: u32) -> Result<(), String> {
    if !is_main_pet(&window) {
        return Err("operação não permitida nesta janela".into());
    }
    cursor_pull::start_pull(app, target, duration_ms)
}

#[tauri::command]
fn cancel_pull(state: State<'_, cursor_pull::PullState>) {
    state.cancel();
}

/// Permissões do sistema (macOS): Acessibilidade agora; Gravação de Tela no marco 6.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Permissions {
    platform: &'static str,
    accessibility: bool,
}

#[tauri::command]
fn get_permissions() -> Permissions {
    Permissions { platform: std::env::consts::OS, accessibility: cursor_pull::has_accessibility() }
}

/// Abre os Ajustes do Sistema na página de Acessibilidade (macOS). URL fixa, nunca vinda do frontend.
#[tauri::command]
fn open_accessibility_settings(window: WebviewWindow) -> Result<(), String> {
    if window.label() != tray::SETTINGS_LABEL {
        return Err("operação não permitida nesta janela".into());
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(())
    }
}

/// Abre a pasta da configuração no Finder/Explorer. Caminho fixo do próprio app, nunca vindo do frontend.
#[tauri::command]
fn open_config_dir(window: WebviewWindow, state: State<'_, AppState>) -> Result<(), String> {
    if window.label() != tray::SETTINGS_LABEL {
        return Err("operação não permitida nesta janela".into());
    }
    let dir = state.config_dir.clone();
    #[cfg(target_os = "macos")]
    let program = "open";
    #[cfg(target_os = "windows")]
    let program = "explorer";
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let program = "xdg-open";
    std::process::Command::new(program).arg(&dir).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn apply_config(app: &AppHandle, state: &AppState, mut config: Config) -> Result<Config, String> {
    config.sanitize();
    config::save(&state.config_dir, &config)?;
    *state.config.lock().unwrap() = config.clone();
    shortcuts::sync_quit(app);
    // A meta de copos pode ter mudado: o frontend pede a bandeja de novo com a data local.
    let _ = app.emit("config-changed", &config);
    Ok(config)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("spider_pet_lib=info"))
        .target(env_logger::Target::Pipe(Box::new(logfile::Tee)))
        .init();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            get_bootstrap,
            take_startup_warning,
            config_dir_path,
            save_config,
            reset_config,
            user_idle_seconds,
            set_sleeping_label,
            frontend_log,
            get_stats,
            record_water,
            save_schedule,
            set_quiet_until,
            set_hit_regions,
            open_config_dir,
            cursor_position_v,
            pull_blocked_reason,
            pull_cursor,
            cancel_pull,
            get_permissions,
            open_accessibility_settings,
            ai::ai_key_status,
            ai::ai_key_save,
            ai::ai_key_delete,
            ai::ai_ask,
            native_render::native_model,
            native_render::native_frame
        ])
        .setup(|app| {
            // macOS: app de bandeja, sem ícone no Dock e sem roubar o menu do app ativo.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let config_dir = app.path().app_config_dir()?;
            logfile::open(&config_dir);
            log::info!("Spider-Pet {} em {} ({})", env!("CARGO_PKG_VERSION"), std::env::consts::OS, std::env::consts::ARCH);
            let loaded = config::load_or_create(&config_dir);
            if let Some(w) = &loaded.warning {
                log::warn!("{w}");
            }
            log::info!("config em {}", config_dir.display());
            log::info!("permissão de Acessibilidade (mover o cursor): {}", if cursor_pull::has_accessibility() { "sim" } else { "não" });
            let stats = stats::load(&config_dir);
            app.manage(AppState::new(loaded.config, config_dir, loaded.warning, stats));
            app.manage(cursor::HitRegions::default());
            app.manage(native_render::NativeRender::init());
            app.manage(cursor::CursorTracker::default());
            app.manage(cursor_pull::PullState::default());
            app.manage(os_windows::FullscreenState::default());

            let handle = app.handle().clone();
            tray::setup_tray(&handle)?;
            windows_manager::rebuild_pet_windows(&handle);
            // Primeira vez no macOS: abre as configurações com a explicação das permissões.
            let first_run = !app.state::<AppState>().config.lock().unwrap().sistema.onboarding_feito;
            if first_run && cfg!(target_os = "macos") {
                tray::open_settings(&handle);
            }
            shortcuts::sync_quit(&handle);
            windows_manager::spawn_monitor_watcher(handle.clone());
            os_windows::spawn_watcher(handle.clone());
            cursor::spawn_hit_test(handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o Spider-Pet");

    app.run(|_app, event| {
        // App de bandeja: fechar a janela de configurações não encerra o app.
        // Só o item "Sair" (que chama `exit` com código) encerra.
        if let RunEvent::ExitRequested { code: None, api, .. } = event {
            api.prevent_exit();
        }
    });
}
