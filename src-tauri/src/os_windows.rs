//! Janelas abertas do sistema (marco 6): só posição, tamanho e ordem (frente → fundo).
//!
//! Privacidade: NUNCA lemos título, conteúdo ou imagem das janelas. No macOS, a
//! posição e o tamanho vêm de `CGWindowListCopyWindowInfo` sem precisar de Gravação de
//! Tela (essa permissão só seria necessária para os títulos, que não usamos). No
//! Windows, `EnumWindows` + `DwmGetWindowAttribute`.
//!
//! Uma thread lê a lista algumas vezes por segundo e manda para a pet-0 só quando
//! muda. Também detecta tela cheia (janela cobrindo o monitor inteiro) e esconde a
//! janela do pet naquele monitor.

use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

use crate::monitors::{Layout, RectV};
use crate::state::AppState;

/// Máximo de janelas enviadas (as da frente).
const MAX_WINDOWS: usize = 48;
/// Janelas menores que isso (em v) são ignoradas: menus, dicas, ícones flutuantes.
const MIN_W: f64 = 120.0;
const MIN_H: f64 = 60.0;
/// Tolerância (v) para dizer que uma janela cobre o monitor inteiro.
const FULLSCREEN_TOL: f64 = 2.0;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OsWindow {
    /// Identificador estável enquanto a janela existir (para ele ir junto quando arrastam).
    pub id: u64,
    pub rect: RectV,
}

#[derive(Debug, Clone, Serialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct WindowsSnapshot {
    /// Da frente para o fundo. Vazio se a colisão com janelas está desligada.
    pub windows: Vec<OsWindow>,
    /// Monitores com um app em tela cheia.
    pub fullscreen: Vec<usize>,
}

/// Monitores em tela cheia ocultos no momento (para a pausa não mostrá-los de volta).
#[derive(Default)]
pub struct FullscreenState(pub Mutex<Vec<usize>>);

/// Filtra janelas pequenas/fora de qualquer monitor e limita a quantidade.
pub fn clean_windows(raw: Vec<OsWindow>, layout: &Layout) -> Vec<OsWindow> {
    raw.into_iter()
        .filter(|w| w.rect.width >= MIN_W && w.rect.height >= MIN_H)
        .filter(|w| w.rect.width.is_finite() && w.rect.height.is_finite() && w.rect.x.is_finite() && w.rect.y.is_finite())
        .filter(|w| layout.monitors.iter().any(|m| intersects(&w.rect, &m.bounds)))
        .take(MAX_WINDOWS)
        .collect()
}

/// Monitores cobertos por inteiro pela janela da frente que os toca.
pub fn detect_fullscreen(windows: &[OsWindow], layout: &Layout) -> Vec<usize> {
    let mut out = Vec::new();
    for m in &layout.monitors {
        // A janela mais à frente que toca o monitor decide.
        if let Some(w) = windows.iter().find(|w| intersects(&w.rect, &m.bounds)) {
            let b = &m.bounds;
            let r = &w.rect;
            if r.x <= b.x + FULLSCREEN_TOL
                && r.y <= b.y + FULLSCREEN_TOL
                && r.x + r.width >= b.x + b.width - FULLSCREEN_TOL
                && r.y + r.height >= b.y + b.height - FULLSCREEN_TOL
            {
                out.push(m.id);
            }
        }
    }
    out
}

fn intersects(a: &RectV, b: &RectV) -> bool {
    a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

// ---------------------------------------------------------------- leitura por sistema

#[cfg(target_os = "macos")]
fn read_raw(_primary_scale: f64) -> Vec<OsWindow> {
    use std::ffi::c_void;
    type Ref = *const c_void;

    #[repr(C)]
    #[derive(Default)]
    struct CGRect {
        x: f64,
        y: f64,
        w: f64,
        h: f64,
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> Ref;
        fn CGRectMakeWithDictionaryRepresentation(dict: Ref, rect: *mut CGRect) -> bool;
        static kCGWindowBounds: Ref;
        static kCGWindowLayer: Ref;
        static kCGWindowOwnerPID: Ref;
        static kCGWindowNumber: Ref;
        static kCGWindowAlpha: Ref;
    }
    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFArrayGetCount(a: Ref) -> isize;
        fn CFArrayGetValueAtIndex(a: Ref, i: isize) -> Ref;
        fn CFDictionaryGetValue(d: Ref, key: Ref) -> Ref;
        fn CFNumberGetValue(n: Ref, kind: isize, out: *mut c_void) -> bool;
        fn CFRelease(r: Ref);
    }
    const ON_SCREEN_ONLY: u32 = 1 << 0;
    const EXCLUDE_DESKTOP: u32 = 1 << 4;
    const CF_SINT64: isize = 4;
    const CF_F64: isize = 6;

    unsafe fn num_i64(d: Ref, key: Ref) -> Option<i64> {
        let v = CFDictionaryGetValue(d, key);
        if v.is_null() { return None; }
        let mut out: i64 = 0;
        CFNumberGetValue(v, CF_SINT64, &mut out as *mut i64 as *mut c_void).then_some(out)
    }
    unsafe fn num_f64(d: Ref, key: Ref) -> Option<f64> {
        let v = CFDictionaryGetValue(d, key);
        if v.is_null() { return None; }
        let mut out: f64 = 0.0;
        CFNumberGetValue(v, CF_F64, &mut out as *mut f64 as *mut c_void).then_some(out)
    }

    let me = std::process::id() as i64;
    let mut out = Vec::new();
    unsafe {
        let list = CGWindowListCopyWindowInfo(ON_SCREEN_ONLY | EXCLUDE_DESKTOP, 0);
        if list.is_null() { return out; }
        let n = CFArrayGetCount(list);
        for i in 0..n {
            let d = CFArrayGetValueAtIndex(list, i);
            if d.is_null() { continue; }
            // Camada 0 = janelas normais de apps (barra de menus, Dock e menus têm outras).
            if num_i64(d, kCGWindowLayer) != Some(0) { continue; }
            if num_i64(d, kCGWindowOwnerPID) == Some(me) { continue; }
            if num_f64(d, kCGWindowAlpha).unwrap_or(1.0) < 0.05 { continue; }
            let b = CFDictionaryGetValue(d, kCGWindowBounds);
            if b.is_null() { continue; }
            let mut r = CGRect::default();
            if !CGRectMakeWithDictionaryRepresentation(b, &mut r) { continue; }
            let id = num_i64(d, kCGWindowNumber).unwrap_or(0) as u64;
            // Coordenadas globais em pontos, origem no canto superior esquerdo do
            // principal = exatamente as nossas unidades v no macOS.
            out.push(OsWindow { id, rect: RectV { x: r.x, y: r.y, width: r.w, height: r.h } });
        }
        CFRelease(list);
    }
    out
}

#[cfg(target_os = "windows")]
fn read_raw(primary_scale: f64) -> Vec<OsWindow> {
    use std::ffi::c_void;
    type Hwnd = *mut c_void;

    #[repr(C)]
    #[derive(Default)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn EnumWindows(cb: unsafe extern "system" fn(Hwnd, isize) -> i32, lparam: isize) -> i32;
        fn IsWindowVisible(h: Hwnd) -> i32;
        fn IsIconic(h: Hwnd) -> i32;
        fn GetWindowLongPtrW(h: Hwnd, index: i32) -> isize;
        fn GetWindowThreadProcessId(h: Hwnd, pid: *mut u32) -> u32;
        fn GetClassNameW(h: Hwnd, buf: *mut u16, max: i32) -> i32;
    }
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmGetWindowAttribute(h: Hwnd, attr: u32, out: *mut c_void, size: u32) -> i32;
    }
    const GWL_EXSTYLE: i32 = -20;
    const WS_EX_TOOLWINDOW: isize = 0x80;
    const WS_EX_NOACTIVATE: isize = 0x0800_0000;
    const DWMWA_EXTENDED_FRAME_BOUNDS: u32 = 9;
    const DWMWA_CLOAKED: u32 = 14;

    struct Ctx {
        me: u32,
        out: Vec<(u64, Rect)>,
    }

    unsafe extern "system" fn cb(h: Hwnd, lparam: isize) -> i32 {
        let ctx = &mut *(lparam as *mut Ctx);
        if IsWindowVisible(h) == 0 || IsIconic(h) != 0 { return 1; }
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
        if ex & WS_EX_TOOLWINDOW != 0 || ex & WS_EX_NOACTIVATE != 0 { return 1; }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, &mut pid);
        if pid == ctx.me { return 1; }
        let mut cloaked = 0u32;
        if DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut u32 as *mut c_void, 4) == 0 && cloaked != 0 {
            return 1; // em outra área de trabalho virtual ou app UWP suspenso
        }
        // Área de trabalho e barra de tarefas não contam (o nome da CLASSE é do
        // sistema, não é o título da janela).
        let mut buf = [0u16; 32];
        let n = GetClassNameW(h, buf.as_mut_ptr(), buf.len() as i32).max(0) as usize;
        let class = String::from_utf16_lossy(&buf[..n]);
        if matches!(class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") { return 1; }
        let mut r = Rect::default();
        if DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut Rect as *mut c_void, 16) != 0 { return 1; }
        ctx.out.push((h as usize as u64, r));
        1
    }

    let mut ctx = Ctx { me: std::process::id(), out: Vec::new() };
    unsafe { EnumWindows(cb, &mut ctx as *mut Ctx as isize) };
    // EnumWindows já vem em ordem Z (da frente para o fundo). Pixels físicos → v.
    let s = if primary_scale > 0.0 { primary_scale } else { 1.0 };
    ctx.out
        .into_iter()
        .map(|(id, r)| OsWindow {
            id,
            rect: RectV {
                x: r.left as f64 / s,
                y: r.top as f64 / s,
                width: (r.right - r.left) as f64 / s,
                height: (r.bottom - r.top) as f64 / s,
            },
        })
        .collect()
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn read_raw(_primary_scale: f64) -> Vec<OsWindow> {
    Vec::new()
}

/// Lê e limpa a lista agora.
pub fn snapshot(layout: &Layout, collide: bool, detect_full: bool) -> WindowsSnapshot {
    let scale = layout.monitors.iter().find(|m| m.is_primary).map(|m| m.scale).unwrap_or(1.0);
    let all = clean_windows(read_raw(scale), layout);
    let fullscreen = if detect_full { detect_fullscreen(&all, layout) } else { Vec::new() };
    WindowsSnapshot { windows: if collide { all } else { Vec::new() }, fullscreen }
}

/// Esconde as janelas do pet nos monitores em tela cheia (e mostra as outras, se não pausado).
pub fn apply_visibility(app: &AppHandle) {
    let paused = app.state::<AppState>().is_paused();
    let full = app.state::<FullscreenState>().0.lock().unwrap().clone();
    for (label, window) in app.webview_windows() {
        if let Some(id) = crate::windows_manager::monitor_id_from_label(&label) {
            let visible = !paused && !full.contains(&id);
            let _ = if visible { window.show() } else { window.hide() };
        }
    }
}

/// Thread que acompanha as janelas e avisa a pet-0 quando algo muda.
pub fn spawn_watcher(app: AppHandle) {
    std::thread::Builder::new()
        .name("os-windows".into())
        .spawn(move || {
            let mut last: Option<WindowsSnapshot> = None;
            let mut logged = false;
            loop {
                let (hz, collide, detect_full, paused, layout) = {
                    let st = app.state::<AppState>();
                    let c = st.config.lock().unwrap().fisica.clone();
                    let layout = st.layout.lock().unwrap().clone();
                    // Dormindo: 1 leitura por segundo basta (cada uma custa ~0,5 ms no macOS).
                    let sleeping = st.sleeping.load(std::sync::atomic::Ordering::Relaxed);
                    let hz = if sleeping { 1 } else { c.taxa_janelas_hz.max(1) };
                    (hz, c.colidir_janelas, c.ocultar_em_tela_cheia, st.is_paused(), layout)
                };
                if paused || (!collide && !detect_full) {
                    // Desligaram as duas opções: limpa o que estava escondido/enviado.
                    if !paused && last.as_ref().is_some_and(|l| *l != WindowsSnapshot::default()) {
                        app.state::<FullscreenState>().0.lock().unwrap().clear();
                        let h = app.clone();
                        let _ = app.run_on_main_thread(move || apply_visibility(&h));
                        let _ = app.emit_to("pet-0", "os-windows", &WindowsSnapshot::default());
                        last = Some(WindowsSnapshot::default());
                    }
                    std::thread::sleep(Duration::from_millis(1000));
                    continue;
                }
                let snap = snapshot(&layout, collide, detect_full);
                if !logged {
                    // Só contagens, nunca nomes ou títulos.
                    log::info!("janelas: {} visíveis, tela cheia em {:?}", snap.windows.len(), snap.fullscreen);
                    logged = true;
                }
                if last.as_ref() != Some(&snap) {
                    let full_changed = last.as_ref().map(|l| l.fullscreen != snap.fullscreen).unwrap_or(true);
                    if full_changed {
                        if !snap.fullscreen.is_empty() || last.is_some() {
                            log::info!("tela cheia em {:?}", snap.fullscreen);
                        }
                        *app.state::<FullscreenState>().0.lock().unwrap() = snap.fullscreen.clone();
                        let h = app.clone();
                        let _ = app.run_on_main_thread(move || apply_visibility(&h));
                    }
                    let _ = app.emit_to("pet-0", "os-windows", &snap);
                    last = Some(snap);
                }
                std::thread::sleep(Duration::from_millis((1000 / hz as u64).max(33)));
            }
        })
        .expect("thread das janelas");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::monitors::MonitorV;

    fn layout() -> Layout {
        let m = |id: usize, x: f64| MonitorV {
            id,
            name: format!("M{id}"),
            scale: 1.0,
            css_per_v: 1.0,
            is_primary: id == 0,
            bounds: RectV { x, y: 0.0, width: 1440.0, height: 900.0 },
            work_area: RectV { x, y: 25.0, width: 1440.0, height: 795.0 },
            physical_x: x as i32,
            physical_y: 0,
            physical_width: 1440,
            physical_height: 900,
        };
        Layout { monitors: vec![m(0, 0.0), m(1, 1440.0)], union: RectV { x: 0.0, y: 0.0, width: 2880.0, height: 900.0 }, reference_scale: 1.0 }
    }
    fn w(id: u64, x: f64, y: f64, width: f64, height: f64) -> OsWindow {
        OsWindow { id, rect: RectV { x, y, width, height } }
    }

    #[test]
    fn drops_tiny_and_offscreen() {
        let l = layout();
        let out = clean_windows(vec![w(1, 10.0, 10.0, 50.0, 50.0), w(2, 5000.0, 0.0, 400.0, 300.0), w(3, 100.0, 100.0, 400.0, 300.0)], &l);
        assert_eq!(out.iter().map(|w| w.id).collect::<Vec<_>>(), vec![3]);
    }

    #[test]
    fn caps_count() {
        let l = layout();
        let many = (0..100).map(|i| w(i, 100.0, 100.0, 400.0, 300.0)).collect();
        assert_eq!(clean_windows(many, &l).len(), MAX_WINDOWS);
    }

    #[test]
    fn fullscreen_only_when_front_window_covers_monitor() {
        let l = layout();
        // Monitor 1 em tela cheia; monitor 0 com janela grande mas não inteira.
        let wins = vec![w(1, 1440.0, 0.0, 1440.0, 900.0), w(2, 0.0, 25.0, 1440.0, 795.0)];
        assert_eq!(detect_fullscreen(&wins, &l), vec![1]);
        // Uma janela pequena NA FRENTE da tela cheia tira o status (ex.: um diálogo).
        let wins = vec![w(3, 1600.0, 200.0, 300.0, 200.0), w(1, 1440.0, 0.0, 1440.0, 900.0)];
        assert!(detect_fullscreen(&wins, &l).is_empty());
    }
}
