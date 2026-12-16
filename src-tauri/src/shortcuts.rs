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

pub fn unregister_cancel(app: &AppHandle) {
    if let Some(key) = REGISTERED.lock().unwrap().take() {
        if let Err(e) = app.global_shortcut().unregister(key.as_str()) {
            log::warn!("não consegui liberar o atalho: {e}");
        }
    }
}
