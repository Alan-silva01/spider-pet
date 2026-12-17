//! Atalho global para cancelar a puxada do cursor (padrão: Esc).
//!
//! Ele só fica registrado DURANTE a puxada (no máximo 2 s). Registrar o Esc o tempo
//! todo faria ele parar de funcionar nos outros apps, porque o sistema entrega a
//! tecla só para quem registrou o atalho.

use crate::cursor_pull::PullState;
use crate::state::AppState;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

static REGISTERED: Mutex<Option<String>> = Mutex::new(None);

pub fn register_cancel(app: &AppHandle) {
    let key = app.state::<AppState>().config.lock().unwrap().sistema.atalho_cancelar.clone();
    let result = app.global_shortcut().on_shortcut(key.as_str(), |app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            app.state::<PullState>().cancel();
        }
    });
    match result {
        Ok(()) => *REGISTERED.lock().unwrap() = Some(key),
        // Atalho inválido ou já usado por outro app: a puxada continua cancelável pelo mouse.
        Err(e) => log::warn!("atalho de cancelar não registrado: {e}"),
    }
}

/// Atalho para fechar o app (fica registrado o tempo todo; ver `Sistema::atalho_sair`).
static QUIT: Mutex<Option<String>> = Mutex::new(None);

/// (Re)registra o atalho de sair com o valor atual da config. Chamado no início e
/// sempre que a config muda; só mexe no sistema se o atalho mudou.
pub fn sync_quit(app: &AppHandle) {
    let want = app.state::<AppState>().config.lock().unwrap().sistema.atalho_sair.clone();
    let mut current = QUIT.lock().unwrap();
    if current.as_deref() == Some(want.as_str()) || (current.is_none() && want.is_empty()) {
        return;
    }
    if let Some(old) = current.take() {
        let _ = app.global_shortcut().unregister(old.as_str());
    }
    if want.is_empty() {
        log::info!("atalho de sair desligado");
        return;
    }
    let result = app.global_shortcut().on_shortcut(want.as_str(), |app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            log::info!("atalho de sair: fechando o app");
            app.exit(0);
        }
    });
    match result {
        Ok(()) => {
            log::info!("atalho de sair: {want}");
            *current = Some(want);
        }
        // Inválido ou já usado por outro app: o app continua fechando pela bandeja.
        Err(e) => log::warn!("atalho de sair não registrado ({want}): {e}"),
    }
}

pub fn unregister_cancel(app: &AppHandle) {
    if let Some(key) = REGISTERED.lock().unwrap().take() {
        if let Err(e) = app.global_shortcut().unregister(key.as_str()) {
            log::warn!("não consegui liberar o atalho: {e}");
        }
    }
}
