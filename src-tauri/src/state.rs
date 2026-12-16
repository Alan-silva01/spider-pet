//! Estado compartilhado do app (guardado pelo Tauri com `app.manage`).

use crate::config::Config;
use crate::monitors::{Layout, RawMonitor};
use crate::stats::Stats;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

pub struct AppState {
    pub config: Mutex<Config>,
    pub config_dir: PathBuf,
    pub layout: Mutex<Layout>,
    /// Última lista crua de monitores, para o vigia saber se algo mudou.
    pub raw_monitors: Mutex<Vec<RawMonitor>>,
    /// Aviso da leitura da config (ex.: arquivo corrompido), mostrado uma vez.
    pub startup_warning: Mutex<Option<String>>,
    paused: AtomicBool,
    /// O personagem está dormindo (a leitura das janelas desacelera).
    pub sleeping: AtomicBool,
    /// Item "Fazer ele dormir / Acordar" da bandeja, para trocar o texto.
    pub sleep_item: Mutex<Option<tauri::menu::MenuItem<tauri::Wry>>>,
    /// Item "Hoje: N de M copos" da bandeja.
    pub cups_item: Mutex<Option<tauri::menu::MenuItem<tauri::Wry>>>,
    /// Contador de copos e agenda dos lembretes (stats.json).
    pub stats: Mutex<Stats>,
}

impl AppState {
    pub fn new(config: Config, config_dir: PathBuf, warning: Option<String>, stats: Stats) -> Self {
        Self {
            config: Mutex::new(config),
            config_dir,
            layout: Mutex::new(Layout { monitors: vec![], union: crate::monitors::RectV { x: 0.0, y: 0.0, width: 0.0, height: 0.0 }, reference_scale: 1.0 }),
            raw_monitors: Mutex::new(vec![]),
            startup_warning: Mutex::new(warning),
            paused: AtomicBool::new(false),
            sleeping: AtomicBool::new(false),
            sleep_item: Mutex::new(None),
            cups_item: Mutex::new(None),
            stats: Mutex::new(stats),
        }
    }

    pub fn is_paused(&self) -> bool {
        self.paused.load(Ordering::Relaxed)
    }

    pub fn set_paused(&self, paused: bool) {
        self.paused.store(paused, Ordering::Relaxed);
    }
}
