//! Cria e mantém **uma janela transparente por monitor** (rótulo `pet-<id>`).
//!
//! Cada janela:
//! - cobre o monitor inteiro, sem borda, transparente, sem sombra;
//! - fica sempre no topo e fora da barra de tarefas / Dock;
//! - não recebe foco (não rouba o teclado de quem está digitando);
//! - deixa o clique atravessar (`set_ignore_cursor_events(true)`).
//!
//! Um vigia (thread) confere os monitores a cada 2 s. Se algo mudou (plugar,
//! desplugar, trocar resolução ou escala), as janelas são recriadas/reposicionadas
//! e o evento `layout-changed` avisa o frontend.

use crate::monitors::{build_layout, DesktopModel, Layout, MonitorV, RawMonitor};
use crate::state::AppState;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Position, Size,
    WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

pub const PET_LABEL_PREFIX: &str = "pet-";
const WATCH_INTERVAL: std::time::Duration = std::time::Duration::from_secs(2);

pub fn pet_label(id: usize) -> String {
    format!("{PET_LABEL_PREFIX}{id}")
}

/// Extrai o id do monitor do rótulo `pet-<id>`.
pub fn monitor_id_from_label(label: &str) -> Option<usize> {
    label.strip_prefix(PET_LABEL_PREFIX)?.parse().ok()
}

/// Lê os monitores do sistema no formato cru.
pub fn read_raw_monitors(app: &AppHandle) -> Vec<RawMonitor> {
    let monitors = app.available_monitors().unwrap_or_default();
    let primary = app.primary_monitor().ok().flatten();
    let primary_key = primary.as_ref().map(|p| (*p.position(), *p.size()));

    let mut raw: Vec<RawMonitor> = monitors
        .iter()
        .map(|m| {
            let pos = m.position();
            let size = m.size();
            let work = m.work_area();
            RawMonitor {
                name: m.name().cloned().unwrap_or_else(|| "Monitor".into()),
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                work_x: work.position.x,
                work_y: work.position.y,
                work_width: work.size.width,
                work_height: work.size.height,
                scale: m.scale_factor(),
                is_primary: primary_key == Some((*pos, *size)),
            }
        })
        .collect();

    // Ordem estável: principal primeiro, depois da esquerda para a direita, de cima para baixo.
    raw.sort_by(|a, b| b.is_primary.cmp(&a.is_primary).then(a.x.cmp(&b.x)).then(a.y.cmp(&b.y)));
    raw
}

/// Posição e tamanho da janela no formato que cada sistema espera (ver `monitors.rs`).
fn window_geometry(m: &MonitorV) -> (Position, Size) {
    match DesktopModel::current() {
        // macOS: o sistema trabalha em pontos, que são as nossas unidades v.
        DesktopModel::Points => (
            Position::Logical(LogicalPosition::new(m.bounds.x, m.bounds.y)),
            Size::Logical(LogicalSize::new(m.bounds.width, m.bounds.height)),
        ),
        // Windows: pixels físicos exatos do monitor.
        DesktopModel::Physical => (
            Position::Physical(PhysicalPosition::new(m.physical_x, m.physical_y)),
            Size::Physical(PhysicalSize::new(m.physical_width, m.physical_height)),
        ),
    }
}

fn create_pet_window(app: &AppHandle, m: &MonitorV) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, pet_label(m.id), WebviewUrl::App("index.html".into()))
        .title("Spider-Pet")
        .additional_browser_args(crate::WEBVIEW_ARGS)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible_on_all_workspaces(true)
        .focused(false)
        .focusable(false)
        // Quando o diálogo estiver visível (marco 3), o primeiro clique já deve valer.
        .accept_first_mouse(true)
        .visible(false)
        .build()?;
    place_window(&window, m)?;
    window.set_ignore_cursor_events(true)?;
    Ok(window)
}

fn place_window(window: &WebviewWindow, m: &MonitorV) -> tauri::Result<()> {
    let (pos, size) = window_geometry(m);
    window.set_position(pos)?;
    window.set_size(size)?;
    Ok(())
}

/// (Re)cria as janelas de acordo com os monitores atuais e devolve o layout novo.
/// Precisa rodar na thread principal.
pub fn rebuild_pet_windows(app: &AppHandle) -> Layout {
    let raw = read_raw_monitors(app);
    let state = app.state::<AppState>();
    if raw.is_empty() {
        // Sem monitor nenhum é passageiro: mantém as janelas e o layout atuais.
        log::warn!("nenhum monitor encontrado agora; mantendo as janelas");
        return state.layout.lock().unwrap().clone();
    }
    let layout = build_layout(&raw, DesktopModel::current());
    let paused = state.is_paused();

    // Fecha janelas de monitores que sumiram.
    for (label, window) in app.webview_windows() {
        if let Some(id) = monitor_id_from_label(&label) {
            if id >= layout.monitors.len() {
                let _ = window.destroy();
            }
        }
    }

    for m in &layout.monitors {
        let result = match app.get_webview_window(&pet_label(m.id)) {
            Some(w) => place_window(&w, m).map(|_| w),
            None => create_pet_window(app, m),
        };
        match result {
            Ok(w) => {
                let hidden = paused || app.state::<crate::os_windows::FullscreenState>().0.lock().unwrap().contains(&m.id);
                if !hidden {
                    let _ = w.show();
                }
            }
            Err(e) => log::error!("janela do monitor {}: {e}", m.id),
        }
    }

    log::info!(
        "layout: {} monitor(es), área virtual {:.0}x{:.0}, escala de referência {}",
        layout.monitors.len(),
        layout.union.width,
        layout.union.height,
        layout.reference_scale
    );
    *state.raw_monitors.lock().unwrap() = raw;
    *state.layout.lock().unwrap() = layout.clone();
    let _ = app.emit("layout-changed", &layout);
    layout
}

/// Mostra ou esconde todas as janelas do personagem.
/// Vigia de monitores: compara a lista crua a cada 2 s e reconstrói se mudou.
pub fn spawn_monitor_watcher(app: AppHandle) {
    std::thread::Builder::new()
        .name("monitor-watcher".into())
        .spawn(move || loop {
            std::thread::sleep(WATCH_INTERVAL);
            let current = read_raw_monitors(&app);
            // Lista vazia é passageira (tela dormindo/bloqueada, troca de monitor):
            // fechar as janelas agora faria o personagem sumir até o próximo aviso.
            if current.is_empty() {
                continue;
            }
            let changed = {
                let state = app.state::<AppState>();
                let last = state.raw_monitors.lock().unwrap();
                *last != current
            };
            if changed {
                log::info!("monitores mudaram; recriando janelas");
                let handle = app.clone();
                let _ = app.run_on_main_thread(move || {
                    rebuild_pet_windows(&handle);
                });
            }
        })
        .expect("thread do vigia de monitores");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn label_roundtrip() {
        assert_eq!(pet_label(3), "pet-3");
        assert_eq!(monitor_id_from_label("pet-3"), Some(3));
        assert_eq!(monitor_id_from_label("settings"), None);
        assert_eq!(monitor_id_from_label("pet-x"), None);
    }
}
