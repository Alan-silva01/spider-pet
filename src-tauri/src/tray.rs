//! Ícone e menu da bandeja do sistema.
//!
//! Itens: Pausar/Retomar, Dormir/Acordar, Beber água agora, Configurações,
//! Resumo do dia e Sair. "Dormir", "Beber água" e "Resumo" emitem o evento
//! `tray-action` para o frontend ("Beber água" e "Resumo" ganham lógica no marco 3).

use crate::state::AppState;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

pub const SETTINGS_LABEL: &str = "settings";

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let cups = MenuItem::with_id(app, "cups", "Hoje: 0 copos", false, None::<&str>)?;
    let pause = MenuItem::with_id(app, "pause", "Pausar", true, None::<&str>)?;
    let sleep = MenuItem::with_id(app, "sleep", "Fazer ele dormir", true, None::<&str>)?;
    let drink = MenuItem::with_id(app, "drink", "Beber água agora", true, None::<&str>)?;
    let remind = MenuItem::with_id(app, "remind-water", "Lembrar de água agora", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "Configurações…", true, None::<&str>)?;
    let chat = MenuItem::with_id(app, "chat", "Conversar com o Teia…", true, None::<&str>)?;
    let summary = MenuItem::with_id(app, "summary", "Resumo do dia", true, None::<&str>)?;
    let dance = MenuItem::with_id(app, "dance", "Dançar", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let sep0 = PredefinedMenuItem::separator(app)?;

    let menu = Menu::with_items(app, &[&cups, &sep0, &pause, &sleep, &dance, &sep1, &remind, &drink, &summary, &chat, &settings, &sep2, &quit])?;

    let pause_item = pause.clone();
    *app.state::<AppState>().sleep_item.lock().unwrap() = Some(sleep.clone());
    *app.state::<AppState>().cups_item.lock().unwrap() = Some(cups.clone());
    let builder = TrayIconBuilder::with_id("main");
    // macOS: ícone monocromático "modelo"; o sistema pinta de claro ou escuro conforme o tema.
    #[cfg(target_os = "macos")]
    let builder = builder.icon_templated(tauri::include_image!("icons/tray.png"));
    // Windows: ícone colorido (o monocromático preto some na barra escura).
    #[cfg(not(target_os = "macos"))]
    let builder = builder.icon(tauri::include_image!("icons/32x32.png"));

    builder
        .tooltip("Spider-Pet")
        .menu(&menu)
        .show_menu_on_left_click(true)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "pause" => {
                let state = app.state::<AppState>();
                let paused = !state.is_paused();
                state.set_paused(paused);
                crate::os_windows::apply_visibility(app);
                let _ = pause_item.set_text(if paused { "Retomar" } else { "Pausar" });
                let _ = app.emit("pet-paused", paused);
            }
            "sleep" => {
                // A janela principal do personagem decide e responde com `set_sleeping_label`.
                let _ = app.emit("tray-action", "sleep-toggle");
            }
            "drink" => {
                let _ = app.emit("tray-action", "drink-now");
            }
            "remind-water" => {
                // Mostra o lembrete de água já (balão + teia puxando o cursor até o "Sim").
                let _ = app.emit("tray-action", "remind-water");
            }
            "summary" => {
                let _ = app.emit("tray-action", "summary");
            }
            "dance" => {
                let _ = app.emit("tray-action", "dance");
            }
            "settings" => open_settings(app),
            "chat" => crate::ai::open_chat(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

/// Mostra os copos do dia no menu, na dica do ícone e (macOS) ao lado do ícone.
pub fn show_cups(app: &AppHandle, cups: u32, goal: u32) {
    let state = app.state::<AppState>();
    if let Some(item) = state.cups_item.lock().unwrap().as_ref() {
        let _ = item.set_text(format!("Hoje: {cups} de {goal} copos de água"));
    }
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(format!("Spider-Pet · {cups}/{goal} copos hoje")));
        #[cfg(target_os = "macos")]
        let _ = tray.set_title(Some(format!("{cups}/{goal}")));
    }
}

/// Abre a janela de configurações (ou traz para a frente se já existir).
pub fn open_settings(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(SETTINGS_LABEL) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let result = WebviewWindowBuilder::new(app, SETTINGS_LABEL, WebviewUrl::App("settings.html".into()))
        .title("Spider-Pet: configurações")
        .additional_browser_args(crate::WEBVIEW_ARGS)
        .inner_size(820.0, 600.0)
        .min_inner_size(680.0, 460.0)
        .center()
        .focused(true)
        .build();
    match result {
        Ok(w) => {
            let _ = w.set_focus();
        }
        Err(e) => log::error!("janela de configurações: {e}"),
    }
}
