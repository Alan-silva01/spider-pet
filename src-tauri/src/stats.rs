//! Contador diário de copos e estado dos lembretes (`stats.json`, ao lado da config).
//!
//! - `dias`: por data local ("AAAA-MM-DD"), quantos copos e as respostas com hora;
//! - `agenda`: quando cada lembrete de intervalo disparou por último (ms desde 1970);
//! - `diarios`: em que data cada lembrete diário (almoço, dormir) já foi feito;
//! - `silencioAte`: "Me deixa em paz por 1h".
//!
//! A data local vem do frontend (o Rust aqui não depende de fuso horário) e é validada.
//! Guarda só os últimos 60 dias. Gravação atômica, como a config.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

pub const STATS_FILE: &str = "stats.json";
const KEEP_DAYS: usize = 60;
const MAX_ANSWERS_PER_DAY: usize = 200;
const KNOWN_REMINDERS: &[&str] = &["agua", "almoco", "olhos", "alongar", "postura", "dormir"];

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Stats {
    pub dias: BTreeMap<String, Dia>,
    pub agenda: BTreeMap<String, i64>,
    pub diarios: BTreeMap<String, String>,
    pub silencio_ate: Option<i64>,
    /// Mensagens da IA usadas no dia (limite diário). Só o número, nunca o conteúdo.
    pub ia: IaUso,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct IaUso {
    pub dia: String,
    pub usadas: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Dia {
    pub copos: u32,
    pub respostas: Vec<Resposta>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Resposta {
    /// ms desde 1970.
    pub ts: i64,
    /// "sim", "depois", "ignorado" ou "agora" (bandeja).
    pub resposta: String,
}

/// "AAAA-MM-DD" com mês 01..12 e dia 01..31.
pub fn is_valid_day(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let digits = |r: std::ops::Range<usize>| s[r].bytes().all(|c| c.is_ascii_digit());
    if !(digits(0..4) && digits(5..7) && digits(8..10)) {
        return false;
    }
    let m: u32 = s[5..7].parse().unwrap_or(0);
    let d: u32 = s[8..10].parse().unwrap_or(0);
    (1..=12).contains(&m) && (1..=31).contains(&d)
}

/// Timestamp plausível: entre 2020 e 2100.
fn is_valid_ts(ts: i64) -> bool {
    (1_577_836_800_000..4_102_444_800_000).contains(&ts)
}

impl Stats {
    /// Registra uma resposta ao lembrete de água. Copos só contam com "sim" e "agora".
    pub fn record_water(&mut self, day: &str, ts: i64, resposta: &str) -> Result<(), String> {
        if !is_valid_day(day) || !is_valid_ts(ts) {
            return Err("data inválida".into());
        }
        if !["sim", "depois", "ignorado", "agora"].contains(&resposta) {
            return Err("resposta inválida".into());
        }
        let dia = self.dias.entry(day.to_string()).or_default();
        if resposta == "sim" || resposta == "agora" {
            dia.copos = dia.copos.saturating_add(1).min(99);
        }
        if dia.respostas.len() < MAX_ANSWERS_PER_DAY {
            dia.respostas.push(Resposta { ts, resposta: resposta.to_string() });
        }
        self.prune();
        Ok(())
    }

    pub fn cups_on(&self, day: &str) -> u32 {
        self.dias.get(day).map(|d| d.copos).unwrap_or(0)
    }

    /// Atualiza a agenda dos lembretes (só nomes conhecidos e valores plausíveis).
    pub fn set_schedule(&mut self, agenda: BTreeMap<String, i64>, diarios: BTreeMap<String, String>) {
        self.agenda = agenda
            .into_iter()
            .filter(|(k, v)| KNOWN_REMINDERS.contains(&k.as_str()) && is_valid_ts(*v))
            .collect();
        self.diarios = diarios
            .into_iter()
            .filter(|(k, v)| KNOWN_REMINDERS.contains(&k.as_str()) && is_valid_day(v))
            .collect();
    }

    pub fn set_quiet_until(&mut self, ts: Option<i64>) {
        self.silencio_ate = ts.filter(|t| is_valid_ts(*t));
    }

    /// Mantém só os últimos `KEEP_DAYS` dias (as chaves "AAAA-MM-DD" ordenam por data).
    fn prune(&mut self) {
        while self.dias.len() > KEEP_DAYS {
            let first = self.dias.keys().next().cloned().unwrap();
            self.dias.remove(&first);
        }
    }
}

/// Lê o arquivo; se faltar ou estiver inválido, começa vazio (sem travar o app).
pub fn load(dir: &Path) -> Stats {
    let path = dir.join(STATS_FILE);
    let Ok(raw) = fs::read_to_string(&path) else { return Stats::default() };
    match serde_json::from_str::<Stats>(&raw) {
        Ok(mut s) => {
            s.dias.retain(|k, _| is_valid_day(k));
            s.prune();
            s
        }
        Err(e) => {
            log::warn!("stats.json inválido ({e}); começando do zero");
            let _ = fs::rename(&path, dir.join(format!("{STATS_FILE}.corrompido")));
            Stats::default()
        }
    }
}

pub fn save(dir: &Path, stats: &Stats) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = dir.join(format!("{STATS_FILE}.tmp"));
    let json = serde_json::to_string_pretty(stats).map_err(|e| e.to_string())?;
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dir.join(STATS_FILE)).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const TS: i64 = 1_797_000_000_000; // dez/2026

    #[test]
    fn day_validation() {
        assert!(is_valid_day("2026-12-16"));
        assert!(!is_valid_day("2026-13-01"));
        assert!(!is_valid_day("2026-1-01"));
        assert!(!is_valid_day("../../etc"));
        assert!(!is_valid_day("2026-12-00"));
    }

    #[test]
    fn only_yes_and_now_count_cups() {
        let mut s = Stats::default();
        s.record_water("2026-12-16", TS, "sim").unwrap();
        s.record_water("2026-12-16", TS, "depois").unwrap();
        s.record_water("2026-12-16", TS, "agora").unwrap();
        s.record_water("2026-12-16", TS, "ignorado").unwrap();
        assert_eq!(s.cups_on("2026-12-16"), 2);
        assert_eq!(s.dias["2026-12-16"].respostas.len(), 4);
        assert_eq!(s.cups_on("2026-12-17"), 0);
    }

    #[test]
    fn rejects_bad_input() {
        let mut s = Stats::default();
        assert!(s.record_water("ontem", TS, "sim").is_err());
        assert!(s.record_water("2026-12-16", 5, "sim").is_err());
        assert!(s.record_water("2026-12-16", TS, "talvez").is_err());
        assert!(s.dias.is_empty());
    }

    #[test]
    fn keeps_only_last_60_days() {
        let mut s = Stats::default();
        for m in 1..=3 {
            for d in 1..=28 {
                s.record_water(&format!("2026-{m:02}-{d:02}"), TS, "sim").unwrap();
            }
        }
        assert_eq!(s.dias.len(), 60);
        assert!(!s.dias.contains_key("2026-01-01"));
        assert!(s.dias.contains_key("2026-03-28"));
    }

    #[test]
    fn schedule_filters_unknown_names() {
        let mut s = Stats::default();
        let agenda = BTreeMap::from([("agua".to_string(), TS), ("hack".to_string(), TS), ("olhos".to_string(), 1)]);
        let diarios = BTreeMap::from([("almoco".to_string(), "2026-12-16".to_string()), ("dormir".to_string(), "x".to_string())]);
        s.set_schedule(agenda, diarios);
        assert_eq!(s.agenda.len(), 1);
        assert_eq!(s.diarios.len(), 1);
    }

    #[test]
    fn persists_across_restarts() {
        let dir = tempfile::tempdir().unwrap();
        let mut s = load(dir.path());
        s.record_water("2026-12-16", TS, "sim").unwrap();
        s.set_quiet_until(Some(TS + 3_600_000));
        save(dir.path(), &s).unwrap();
        let again = load(dir.path());
        assert_eq!(again.cups_on("2026-12-16"), 1);
        assert_eq!(again.silencio_ate, Some(TS + 3_600_000));
    }

    #[test]
    fn corrupted_file_starts_empty() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(STATS_FILE), "nada disso").unwrap();
        assert_eq!(load(dir.path()), Stats::default());
    }
}
