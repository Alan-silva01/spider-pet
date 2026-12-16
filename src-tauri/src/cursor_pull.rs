//! Puxar o cursor real até um ponto (o botão "Sim" do balão), marco 4.
//!
//! Regras de segurança:
//! - o app **nunca clica**: só move o ponteiro;
//! - qualquer movimento seu contra a puxada (> 40 v em 150 ms) **cancela** na hora;
//! - Esc (atalho configurável) cancela; o atalho só fica registrado DURANTE a puxada,
//!   para não roubar o Esc dos outros apps;
//! - se você acabou de digitar ou está segurando uma tecla, não puxa;
//! - macOS: precisa da permissão de Acessibilidade; sem ela, não puxa (o frontend
//!   mostra a teia só até perto do botão).
//!
//! Como move:
//! - macOS: `enigo` (gera eventos reais de movimento; coordenadas em pontos = v);
//! - Windows: `SetCursorPos` em pixels físicos (o `enigo` 0.6 no Windows só acerta o
//!   monitor principal; `SetCursorPos` funciona em toda a área de trabalho).

use crate::cursor::cursor_v;
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

pub const STEP: Duration = Duration::from_millis(8);
pub const CANCEL_WINDOW: Duration = Duration::from_millis(150);
/// Movimento seu, contra a puxada, que cancela (v ≈ px).
pub const CANCEL_AGAINST: f64 = 40.0;
/// Movimento seu para o lado que cancela.
pub const CANCEL_SIDEWAYS: f64 = 60.0;

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq)]
pub struct PointV {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PullResult {
    /// "done", "cancelled" ou "error"
    pub status: &'static str,
    pub reason: String,
}

/// Curva suave (lenta no começo e no fim).
pub fn ease_in_out_cubic(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    if t < 0.5 { 4.0 * t * t * t } else { 1.0 - (-2.0 * t + 2.0).powi(3) / 2.0 }
}

/// Detecta movimento intencional do usuário durante a puxada.
///
/// A cada passo comparamos onde o cursor está com onde nós o colocamos. Como a leitura
/// pode estar um passo atrasada, usamos o mais próximo dos dois últimos pontos
/// comandados; assim o atraso normal não conta como "movimento do usuário".
pub struct CancelDetector {
    dir: (f64, f64),
    samples: Vec<(Instant, (f64, f64))>,
    prev: [Option<(f64, f64)>; 2],
}

impl CancelDetector {
    pub fn new(from: PointV, to: PointV) -> Self {
        let (dx, dy) = (to.x - from.x, to.y - from.y);
        let len = (dx * dx + dy * dy).sqrt().max(1e-6);
        Self { dir: (dx / len, dy / len), samples: Vec::new(), prev: [None, None] }
    }

    /// `commanded`: onde acabamos de pôr o cursor. `actual`: onde ele está agora (antes do próximo passo).
    /// Devolve `Some(motivo)` se deve cancelar.
    pub fn observe(&mut self, now: Instant, actual: (f64, f64), commanded: (f64, f64)) -> Option<&'static str> {
        // O ponto que acabamos de comandar entra no histórico antes da comparação.
        self.prev = [Some(commanded), self.prev[0]];
        let base = match self.prev {
            [Some(a), Some(b)] => {
                let da = (actual.0 - a.0).powi(2) + (actual.1 - a.1).powi(2);
                let db = (actual.0 - b.0).powi(2) + (actual.1 - b.1).powi(2);
                if da <= db { a } else { b }
            }
            [Some(a), None] => a,
            _ => actual,
        };
        let user = (actual.0 - base.0, actual.1 - base.1);

        self.samples.push((now, user));
        self.samples.retain(|(t, _)| now.duration_since(*t) <= CANCEL_WINDOW);
        let (sx, sy) = self.samples.iter().fold((0.0, 0.0), |(x, y), (_, d)| (x + d.0, y + d.1));

        let along = sx * self.dir.0 + sy * self.dir.1; // positivo = a favor da puxada
        let side = (sx * -self.dir.1 + sy * self.dir.0).abs();
        if -along > CANCEL_AGAINST {
            Some("você puxou o mouse para o outro lado")
        } else if side > CANCEL_SIDEWAYS {
            Some("você mexeu o mouse para o lado")
        } else {
            None
        }
    }
}

// ---------------------------------------------------------------- plataforma

/// macOS: o app tem permissão de Acessibilidade (necessária para mover o cursor)?
#[cfg(target_os = "macos")]
pub fn has_accessibility() -> bool {
    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXIsProcessTrusted() -> u8;
    }
    unsafe { AXIsProcessTrusted() != 0 }
}

#[cfg(not(target_os = "macos"))]
pub fn has_accessibility() -> bool {
    true
}

/// Segundos desde a última tecla (inclui modificadores como Shift).
/// macOS: exato. Windows: estimado (última entrada que não foi movimento do mouse).
#[cfg(target_os = "macos")]
pub fn seconds_since_key(_app: &AppHandle) -> f64 {
    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGEventSourceSecondsSinceLastEventType(source_state: i32, event_type: u32) -> f64;
    }
    // kCGEventKeyDown = 10, kCGEventFlagsChanged = 12
    let (k, f) = unsafe { (CGEventSourceSecondsSinceLastEventType(1, 10), CGEventSourceSecondsSinceLastEventType(1, 12)) };
    k.min(f)
}

#[cfg(not(target_os = "macos"))]
pub fn seconds_since_key(app: &AppHandle) -> f64 {
    let idle = crate::idle::user_idle_seconds();
    let since_move = app.state::<crate::cursor::CursorTracker>().seconds_since_move();
    // A última entrada foi bem depois do último movimento do mouse: foi teclado (ou clique).
    if since_move > idle + 0.25 { idle } else { f64::MAX }
}

struct Mover {
    #[cfg(target_os = "macos")]
    enigo: enigo::Enigo,
    #[cfg(not(target_os = "macos"))]
    scale: f64,
}

impl Mover {
    fn new(_app: &AppHandle) -> Result<Self, String> {
        #[cfg(target_os = "macos")]
        {
            let settings = enigo::Settings { open_prompt_to_get_permissions: false, ..Default::default() };
            let enigo = enigo::Enigo::new(&settings).map_err(|e| e.to_string())?;
            Ok(Self { enigo })
        }
        #[cfg(not(target_os = "macos"))]
        {
            let state = _app.state::<AppState>();
            let scale = state.layout.lock().unwrap().reference_scale;
            Ok(Self { scale })
        }
    }

    /// Move para um ponto em v.
    fn move_to(&mut self, p: (f64, f64)) -> Result<(), String> {
        #[cfg(target_os = "macos")]
        {
            use enigo::Mouse;
            self.enigo.move_mouse(p.0.round() as i32, p.1.round() as i32, enigo::Coordinate::Abs).map_err(|e| e.to_string())
        }
        #[cfg(target_os = "windows")]
        {
            #[link(name = "user32")]
            extern "system" {
                fn SetCursorPos(x: i32, y: i32) -> i32;
            }
            let ok = unsafe { SetCursorPos((p.0 * self.scale).round() as i32, (p.1 * self.scale).round() as i32) };
            if ok != 0 { Ok(()) } else { Err("SetCursorPos falhou".into()) }
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            let _ = (p, self.scale);
            Err("mover o cursor não é suportado neste sistema".into())
        }
    }
}

// ---------------------------------------------------------------- estado e thread

#[derive(Default)]
pub struct PullState {
    running: AtomicBool,
    cancel: Arc<AtomicBool>,
}

impl PullState {
    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::SeqCst);
    }
}

/// Por que não dá para puxar agora (ou `None` se dá).
pub fn blocked_reason(app: &AppHandle) -> Option<String> {
    let state = app.state::<AppState>();
    if !state.config.lock().unwrap().agua.puxar_cursor {
        return Some("puxar o cursor está desligado nas configurações".into());
    }
    if !has_accessibility() {
        return Some("sem permissão de Acessibilidade".into());
    }
    if seconds_since_key(app) < 1.5 {
        return Some("você está digitando".into());
    }
    if app.state::<PullState>().running.load(Ordering::SeqCst) {
        return Some("já existe uma puxada em andamento".into());
    }
    None
}

/// Começa a puxar. O resultado chega pelo evento `cursor-pull`.
pub fn start_pull(app: AppHandle, target: PointV, duration_ms: u32) -> Result<(), String> {
    if !(target.x.is_finite() && target.y.is_finite() && target.x.abs() < 1e6 && target.y.abs() < 1e6) {
        return Err("alvo inválido".into());
    }
    if let Some(reason) = blocked_reason(&app) {
        return Err(reason);
    }
    let duration = Duration::from_millis(duration_ms.clamp(300, 2000) as u64);
    let pull = app.state::<PullState>();
    pull.running.store(true, Ordering::SeqCst);
    pull.cancel.store(false, Ordering::SeqCst);
    let cancel = pull.cancel.clone();

    crate::shortcuts::register_cancel(&app);

    std::thread::Builder::new()
        .name("cursor-pull".into())
        .spawn(move || {
            let result = run_pull(&app, target, duration, &cancel);
            crate::shortcuts::unregister_cancel(&app);
            app.state::<PullState>().running.store(false, Ordering::SeqCst);
            log::info!("puxada do cursor: {} {}", result.status, result.reason);
            let _ = app.emit("cursor-pull", &result);
        })
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn run_pull(app: &AppHandle, target: PointV, duration: Duration, cancel: &AtomicBool) -> PullResult {
    let err = |reason: String| PullResult { status: "error", reason };
    let Some(start) = cursor_v(app) else { return err("não consegui ler o cursor".into()) };
    let mut mover = match Mover::new(app) {
        Ok(m) => m,
        Err(e) => return err(e),
    };
    let from = PointV { x: start.0, y: start.1 };
    let mut detector = CancelDetector::new(from, target);
    let t0 = Instant::now();
    let mut commanded = start;

    loop {
        if cancel.load(Ordering::SeqCst) {
            return PullResult { status: "cancelled", reason: "Esc".into() };
        }
        let now = Instant::now();
        if let Some(actual) = cursor_v(app) {
            if let Some(reason) = detector.observe(now, actual, commanded) {
                return PullResult { status: "cancelled", reason: reason.into() };
            }
        }
        let t = now.duration_since(t0).as_secs_f64() / duration.as_secs_f64();
        let k = ease_in_out_cubic(t);
        commanded = (from.x + (target.x - from.x) * k, from.y + (target.y - from.y) * k);
        if let Err(e) = mover.move_to(commanded) {
            return err(e);
        }
        if t >= 1.0 {
            return PullResult { status: "done", reason: String::new() };
        }
        std::thread::sleep(STEP);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn easing_is_monotonic_and_bounded() {
        assert_eq!(ease_in_out_cubic(0.0), 0.0);
        assert_eq!(ease_in_out_cubic(1.0), 1.0);
        assert!((ease_in_out_cubic(0.5) - 0.5).abs() < 1e-12);
        let mut prev = 0.0;
        for i in 0..=100 {
            let v = ease_in_out_cubic(i as f64 / 100.0);
            assert!(v >= prev);
            prev = v;
        }
        assert_eq!(ease_in_out_cubic(2.0), 1.0);
    }

    /// Simula a puxada passo a passo: `lag` = a leitura chega um passo atrasada;
    /// `user` = movimento extra do usuário em cada passo.
    fn simulate(lag: bool, user: impl Fn(usize) -> (f64, f64)) -> Option<&'static str> {
        let from = PointV { x: 0.0, y: 0.0 };
        let to = PointV { x: 800.0, y: 0.0 };
        let mut d = CancelDetector::new(from, to);
        let t0 = Instant::now();
        let steps = 110; // ~900 ms a 8 ms
        let mut history = vec![(0.0, 0.0)];
        let mut extra = (0.0, 0.0);
        for i in 1..=steps {
            let k = ease_in_out_cubic(i as f64 / steps as f64);
            let commanded = (800.0 * k, 0.0);
            let u = user(i);
            extra = (extra.0 + u.0, extra.1 + u.1);
            let seen = if lag { history[history.len().saturating_sub(2)] } else { *history.last().unwrap() };
            // O movimento do usuário aparece por cima do que o app comandou por último.
            let actual = (seen.0 + u.0, seen.1 + u.1);
            let now = t0 + STEP * i as u32;
            if let Some(r) = d.observe(now, actual, *history.last().unwrap()) {
                return Some(r);
            }
            history.push(commanded);
        }
        let _ = extra;
        None
    }

    #[test]
    fn normal_pull_is_not_cancelled_even_with_reading_lag() {
        assert_eq!(simulate(false, |_| (0.0, 0.0)), None);
        assert_eq!(simulate(true, |_| (0.0, 0.0)), None);
    }

    #[test]
    fn small_hand_tremor_does_not_cancel() {
        assert_eq!(simulate(true, |i| (if i % 2 == 0 { 1.5 } else { -1.5 }, 1.0 * (i % 3) as f64 - 1.0)), None);
    }

    #[test]
    fn pulling_back_cancels() {
        // 1000 v/s para trás = 8 v por passo → passa de 40 v em ~40 ms.
        assert!(simulate(true, |i| if i > 30 { (-8.0, 0.0) } else { (0.0, 0.0) }).is_some());
    }

    #[test]
    fn strong_sideways_move_cancels() {
        assert!(simulate(false, |i| if i > 20 { (0.0, 10.0) } else { (0.0, 0.0) }).is_some());
    }
}
