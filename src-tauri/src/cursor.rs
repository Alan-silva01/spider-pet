//! Cursor real do sistema.
//!
//! Marco 3: **áreas clicáveis**. As janelas do personagem deixam o clique atravessar
//! (`set_ignore_cursor_events(true)`). Quando um balão de diálogo aparece, a janela
//! registra o retângulo dele (em v). Uma thread lê a posição do cursor ~30 vezes por
//! segundo e só libera o clique na janela enquanto o cursor estiver em cima do balão.
//! Fora dele, o clique continua chegando nos apps de baixo.
//!
//! Posição do cursor em v: o Tauri devolve pixels físicos calculados com a escala do
//! monitor PRINCIPAL (macOS: pontos × escala do principal; Windows: pixels físicos da
//! área de trabalho). Nos dois casos, dividir pela escala do principal dá v
//! (ver monitors.rs). Mover o cursor (puxar com a teia) fica em cursor_pull.rs.

use crate::monitors::RectV;
use crate::state::AppState;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const POLL_ACTIVE: Duration = Duration::from_millis(33);
const POLL_IDLE: Duration = Duration::from_millis(250);
pub const MAX_REGIONS: usize = 8;

#[derive(Default)]
pub struct HitRegions {
    /// rótulo da janela → retângulos clicáveis (v)
    regions: Mutex<HashMap<String, Vec<RectV>>>,
}

impl HitRegions {
    pub fn set(&self, label: &str, rects: Vec<RectV>) {
        let mut map = self.regions.lock().unwrap();
        if rects.is_empty() {
            map.remove(label);
        } else {
            map.insert(label.to_string(), rects);
        }
    }

    fn snapshot(&self) -> HashMap<String, Vec<RectV>> {
        self.regions.lock().unwrap().clone()
    }
}

/// Lembra quando o cursor se mexeu pela última vez (usado no Windows para separar
/// "usou o teclado" de "mexeu o mouse"; ver cursor_pull::seconds_since_key).
pub struct CursorTracker {
    last: Mutex<(Option<(f64, f64)>, Instant)>,
}

impl Default for CursorTracker {
    fn default() -> Self {
        Self { last: Mutex::new((None, Instant::now())) }
    }
}

impl CursorTracker {
    pub fn update(&self, p: (f64, f64)) {
        let mut last = self.last.lock().unwrap();
        if last.0.map_or(true, |q| (q.0 - p.0).abs() > 0.5 || (q.1 - p.1).abs() > 0.5) {
            *last = (Some(p), Instant::now());
        }
    }

    #[allow(dead_code)] // usado só no Windows
    pub fn seconds_since_move(&self) -> f64 {
        self.last.lock().unwrap().1.elapsed().as_secs_f64()
    }
}

/// Valida os retângulos vindos do frontend.
pub fn sanitize_rects(rects: Vec<RectV>) -> Result<Vec<RectV>, String> {
    if rects.len() > MAX_REGIONS {
        return Err("áreas demais".into());
    }
    for r in &rects {
        let ok = [r.x, r.y, r.width, r.height].iter().all(|v| v.is_finite() && v.abs() < 1e6) && r.width > 0.0 && r.height > 0.0;
        if !ok {
            return Err("retângulo inválido".into());
        }
    }
    Ok(rects)
}

/// Posição do cursor em v.
pub fn cursor_v(app: &AppHandle) -> Option<(f64, f64)> {
    let p = app.cursor_position().ok()?;
    let state = app.state::<AppState>();
    let scale = {
        let layout = state.layout.lock().unwrap();
        layout.monitors.iter().find(|m| m.is_primary).map(|m| m.scale).unwrap_or(1.0)
    };
    Some((p.x / scale, p.y / scale))
}

/// Thread que liga/desliga o "clique atravessa" conforme o cursor entra/sai das áreas.
pub fn spawn_hit_test(app: AppHandle) {
    std::thread::Builder::new()
        .name("hit-test".into())
        .spawn(move || {
            // Janelas que estão aceitando clique agora.
            let mut accepting: HashMap<String, bool> = HashMap::new();
            loop {
                let regions = app.state::<HitRegions>().snapshot();

                // Janelas que perderam as áreas voltam a deixar o clique atravessar.
                let stale: Vec<String> = accepting.iter().filter(|(l, on)| **on && !regions.contains_key(*l)).map(|(l, _)| l.clone()).collect();
                for label in stale {
                    if let Some(w) = app.get_webview_window(&label) {
                        let _ = w.set_ignore_cursor_events(true);
                    }
                    accepting.insert(label, false);
                }

                if regions.is_empty() {
                    std::thread::sleep(POLL_IDLE);
                    continue;
                }

                if let Some((cx, cy)) = cursor_v(&app) {
                    app.state::<CursorTracker>().update((cx, cy));
                    for (label, rects) in &regions {
                        let inside = rects.iter().any(|r| cx >= r.x && cx <= r.right() && cy >= r.y && cy <= r.bottom());
                        if accepting.get(label).copied().unwrap_or(false) != inside {
                            if let Some(w) = app.get_webview_window(label) {
                                let _ = w.set_ignore_cursor_events(!inside);
                            }
                            accepting.insert(label.clone(), inside);
                        }
                    }
                }
                std::thread::sleep(POLL_ACTIVE);
            }
        })
        .expect("thread de áreas clicáveis");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(x: f64, y: f64, w: f64, h: f64) -> RectV {
        RectV { x, y, width: w, height: h }
    }

    #[test]
    fn rejects_bad_rects() {
        assert!(sanitize_rects(vec![r(0.0, 0.0, 10.0, 10.0)]).is_ok());
        assert!(sanitize_rects(vec![r(f64::NAN, 0.0, 10.0, 10.0)]).is_err());
        assert!(sanitize_rects(vec![r(0.0, 0.0, -1.0, 10.0)]).is_err());
        assert!(sanitize_rects(vec![r(0.0, 0.0, 1.0, 1.0); 9]).is_err());
    }

    #[test]
    fn regions_set_and_clear() {
        let h = HitRegions::default();
        h.set("pet-0", vec![r(0.0, 0.0, 1.0, 1.0)]);
        assert_eq!(h.snapshot().len(), 1);
        h.set("pet-0", vec![]);
        assert!(h.snapshot().is_empty());
    }
}
