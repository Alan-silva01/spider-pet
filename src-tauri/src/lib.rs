//! Spider-Pet: ponto de entrada do backend Rust.
//!
//! Módulos do marco 1:
//! - `config`: config.json (padrões, validação, migração);
//! - `monitors`: espaço virtual unificado e DPI;
//! - `windows_manager`: uma janela transparente por monitor;
//! - `tray`: bandeja do sistema.

mod config;
mod monitors;
mod state;
mod tray;
mod windows_manager;

use config::Config;
use monitors::Layout;
use serde::Serialize;
use state::AppState;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WebviewWindow};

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
}

#[tauri::command]
fn get_bootstrap(window: WebviewWindow, state: State<'_, AppState>) -> Bootstrap {
    Bootstrap {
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

fn apply_config(app: &AppHandle, state: &AppState, mut config: Config) -> Result<Config, String> {
    config.sanitize();
    config::save(&state.config_dir, &config)?;
    *state.config.lock().unwrap() = config.clone();
    let _ = app.emit("config-changed", &config);
    Ok(config)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("spider_pet_lib=info")).init();

    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_bootstrap,
            take_startup_warning,
            config_dir_path,
            save_config,
            reset_config
        ])
        .setup(|app| {
            // macOS: app de bandeja, sem ícone no Dock e sem roubar o menu do app ativo.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let config_dir = app.path().app_config_dir()?;
            let loaded = config::load_or_create(&config_dir);
            if let Some(w) = &loaded.warning {
                log::warn!("{w}");
            }
            log::info!("config em {}", config_dir.display());
            app.manage(AppState::new(loaded.config, config_dir, loaded.warning));

            let handle = app.handle().clone();
            tray::setup_tray(&handle)?;
            windows_manager::rebuild_pet_windows(&handle);
            windows_manager::spawn_monitor_watcher(handle);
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
