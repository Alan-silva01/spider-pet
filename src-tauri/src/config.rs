//! Configuração do app: `config.json` no diretório de configuração do sistema.
//!
//! Fluxo de leitura:
//! 1. lê o arquivo como JSON genérico (`serde_json::Value`);
//! 2. aplica as migrações de versão (`migrate`);
//! 3. desserializa para `Config`, preenchendo campos ausentes com o padrão;
//! 4. valida e corrige valores fora da faixa (`Config::sanitize`).
//!
//! Se o arquivo estiver corrompido, ele é guardado como `config.json.corrompido-<ts>`
//! e o app segue com os padrões (nunca trava por causa da config).
//! A gravação é atômica: escreve em `config.json.tmp` e renomeia.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

/// Versão atual do formato do arquivo.
pub const CONFIG_VERSION: u32 = 1;
pub const CONFIG_FILE: &str = "config.json";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub versao: u32,
    pub usuario: Usuario,
    pub personagem: Personagem,
    pub agua: Agua,
    pub almoco: Almoco,
    pub pausas: Pausas,
    pub fisica: Fisica,
    pub desempenho: Desempenho,
    pub sistema: Sistema,
    pub ia: Ia,
    /// Modo de depuração: desenha monitores, retângulos de janelas, corda da teia e FPS.
    pub debug: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Usuario {
    pub nome: String,
    pub idioma: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Personagem {
    pub nome: String,
    pub escala: f64,
    pub modelo: String,
    /// Minutos sem mexer no mouse/teclado até ele dormir.
    pub dormir_apos_min: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Agua {
    pub ativo: bool,
    pub intervalo_min: u32,
    pub meta_copos: u32,
    pub inicio: String,
    pub fim: String,
    pub puxar_cursor: bool,
    pub mensagem: String,
    /// Dias da semana ativos (0 = domingo ... 6 = sábado).
    pub dias: Vec<u8>,
    /// Minutos de soneca ao responder "Depois".
    pub soneca_min: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Almoco {
    pub ativo: bool,
    pub hora: String,
    pub mensagem: String,
    pub dias: Vec<u8>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Pausas {
    /// Regra 20-20-20: a cada 20 min, olhar para longe por 20 s.
    pub olhos2020: bool,
    /// Alongar a cada N minutos (0 = desligado).
    pub alongar_min: u32,
    pub postura: bool,
    pub postura_min: u32,
    pub inicio: String,
    pub fim: String,
    pub dias: Vec<u8>,
    /// Lembrete opcional de "hora de dormir".
    pub dormir: bool,
    pub hora_dormir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Fisica {
    pub gravidade: f64,
    pub colidir_janelas: bool,
    pub taxa_janelas_hz: u32,
    pub ocultar_em_tela_cheia: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Desempenho {
    pub fps_max: u32,
    pub fps_dormindo: u32,
    pub qualidade: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Sistema {
    pub iniciar_com_sistema: bool,
    pub atalho_cancelar: String,
    /// Atalho global que fecha o app a qualquer momento. Vazio = desligado.
    pub atalho_sair: String,
    /// A tela de boas-vindas (permissões do macOS) já foi vista.
    pub onboarding_feito: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Ia {
    pub ativa: bool,
    pub provedor: String,
    pub modelo: String,
    pub personalidade: String,
    pub limite_mensagens_dia: u32,
}

// ---------------------------------------------------------------- padrões

impl Default for Config {
    fn default() -> Self {
        Self {
            versao: CONFIG_VERSION,
            usuario: Usuario::default(),
            personagem: Personagem::default(),
            agua: Agua::default(),
            almoco: Almoco::default(),
            pausas: Pausas::default(),
            fisica: Fisica::default(),
            desempenho: Desempenho::default(),
            sistema: Sistema::default(),
            ia: Ia::default(),
            debug: false,
        }
    }
}

impl Default for Usuario {
    fn default() -> Self {
        Self { nome: "Alan".into(), idioma: "pt-BR".into() }
    }
}

impl Default for Personagem {
    fn default() -> Self {
        Self { nome: "Teia".into(), escala: 1.0, modelo: "assets/models/hero.glb".into(), dormir_apos_min: 5 }
    }
}

impl Default for Agua {
    fn default() -> Self {
        Self {
            ativo: true,
            intervalo_min: 60,
            meta_copos: 8,
            inicio: "08:00".into(),
            fim: "20:00".into(),
            puxar_cursor: true,
            mensagem: "Bebeu água, {nome}?".into(),
            dias: vec![0, 1, 2, 3, 4, 5, 6],
            soneca_min: 15,
        }
    }
}

impl Default for Almoco {
    fn default() -> Self {
        Self { ativo: true, hora: "12:00".into(), mensagem: "Hora do almoço, {nome}!".into(), dias: vec![1, 2, 3, 4, 5] }
    }
}

impl Default for Pausas {
    fn default() -> Self {
        Self {
            olhos2020: true,
            alongar_min: 50,
            postura: true,
            postura_min: 45,
            inicio: "08:00".into(),
            fim: "20:00".into(),
            dias: vec![1, 2, 3, 4, 5],
            dormir: false,
            hora_dormir: "23:00".into(),
        }
    }
}

impl Default for Fisica {
    fn default() -> Self {
        // Tela cheia: desligado por padrão (decisão do usuário em 16/12/2026: ele trabalha
        // com o editor em tela cheia e quer o Teia aparecendo).
        Self { gravidade: 1800.0, colidir_janelas: true, taxa_janelas_hz: 10, ocultar_em_tela_cheia: false }
    }
}

impl Default for Desempenho {
    fn default() -> Self {
        Self { fps_max: 30, fps_dormindo: 1, qualidade: "media".into() }
    }
}

impl Default for Sistema {
    fn default() -> Self {
        Self { iniciar_com_sistema: false, atalho_cancelar: "Escape".into(), atalho_sair: ATALHO_SAIR_PADRAO.into(), onboarding_feito: false }
    }
}

impl Default for Ia {
    fn default() -> Self {
        Self {
            ativa: false,
            provedor: "anthropic".into(),
            modelo: String::new(),
            personalidade: "bem-humorado e breve".into(),
            limite_mensagens_dia: 30,
        }
    }
}

// ---------------------------------------------------------------- validação

/// Aceita "HH:MM" com 00 ≤ HH ≤ 23 e 00 ≤ MM ≤ 59.
pub fn is_valid_hhmm(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 5 || b[2] != b':' {
        return false;
    }
    let (h, m) = (&s[0..2], &s[3..5]);
    match (h.parse::<u32>(), m.parse::<u32>()) {
        (Ok(h), Ok(m)) => h < 24 && m < 60 && s[0..2].chars().all(|c| c.is_ascii_digit()) && s[3..5].chars().all(|c| c.is_ascii_digit()),
        _ => false,
    }
}

/// Limpa um texto livre: tira espaços das pontas, caracteres de controle e limita o tamanho.
/// Se ficar vazio, usa o padrão.
/// Atalho padrão para fechar o app: ⌥ Option+Espaço no Mac e Ctrl+Espaço no Windows
/// (escolha do dono do app). No Mac, ⌘ Espaço não serve: o Spotlight pega antes.
/// Atenção no Windows: Ctrl+Espaço é o autocompletar dos editores de código.
/// Dá para trocar ou desligar (vazio) em Configurações → Sistema.
#[cfg(target_os = "macos")]
pub const ATALHO_SAIR_PADRAO: &str = "Alt+Space";
#[cfg(not(target_os = "macos"))]
pub const ATALHO_SAIR_PADRAO: &str = "Control+Space";

fn clean_text(s: &str, max_chars: usize, fallback: &str) -> String {
    let cleaned: String = s.chars().filter(|c| !c.is_control()).collect::<String>().trim().chars().take(max_chars).collect();
    if cleaned.is_empty() { fallback.to_string() } else { cleaned }
}

fn clamp_u32(v: u32, min: u32, max: u32) -> u32 {
    v.clamp(min, max)
}

fn clamp_f64(v: f64, min: f64, max: f64, fallback: f64) -> f64 {
    if v.is_finite() { v.clamp(min, max) } else { fallback }
}

/// Dias da semana: só 0..=6, sem repetição, em ordem.
fn clean_days(days: &[u8]) -> Vec<u8> {
    let mut v: Vec<u8> = days.iter().copied().filter(|d| *d <= 6).collect();
    v.sort_unstable();
    v.dedup();
    v
}

fn valid_time_or(s: &str, fallback: &str) -> String {
    if is_valid_hhmm(s) { s.to_string() } else { fallback.to_string() }
}

impl Config {
    /// Corrige valores fora da faixa. Devolve a lista de campos corrigidos (para log).
    pub fn sanitize(&mut self) -> Vec<&'static str> {
        let d = Config::default();
        let before = self.clone();

        self.versao = CONFIG_VERSION;
        self.usuario.nome = clean_text(&self.usuario.nome, 40, &d.usuario.nome);
        self.usuario.idioma = if self.usuario.idioma == "pt-BR" || self.usuario.idioma == "en" {
            self.usuario.idioma.clone()
        } else {
            d.usuario.idioma.clone()
        };

        self.personagem.nome = clean_text(&self.personagem.nome, 30, &d.personagem.nome);
        self.personagem.escala = clamp_f64(self.personagem.escala, 0.3, 3.0, 1.0);
        self.personagem.dormir_apos_min = clamp_u32(self.personagem.dormir_apos_min, 1, 240);
        // O modelo precisa ser um caminho relativo dentro de assets/, terminando em .glb.
        let m = &self.personagem.modelo;
        if !(m.starts_with("assets/") && m.ends_with(".glb") && !m.contains("..")) {
            self.personagem.modelo = d.personagem.modelo.clone();
        }

        self.agua.intervalo_min = clamp_u32(self.agua.intervalo_min, 5, 480);
        self.agua.meta_copos = clamp_u32(self.agua.meta_copos, 1, 30);
        self.agua.inicio = valid_time_or(&self.agua.inicio, &d.agua.inicio);
        self.agua.fim = valid_time_or(&self.agua.fim, &d.agua.fim);
        self.agua.mensagem = clean_text(&self.agua.mensagem, 120, &d.agua.mensagem);
        self.agua.dias = clean_days(&self.agua.dias);
        self.agua.soneca_min = clamp_u32(self.agua.soneca_min, 1, 240);

        self.almoco.hora = valid_time_or(&self.almoco.hora, &d.almoco.hora);
        self.almoco.mensagem = clean_text(&self.almoco.mensagem, 120, &d.almoco.mensagem);
        self.almoco.dias = clean_days(&self.almoco.dias);

        // 0 desliga o alongamento; senão, entre 10 e 240 min.
        if self.pausas.alongar_min != 0 {
            self.pausas.alongar_min = clamp_u32(self.pausas.alongar_min, 10, 240);
        }
        self.pausas.postura_min = clamp_u32(self.pausas.postura_min, 10, 240);
        self.pausas.inicio = valid_time_or(&self.pausas.inicio, &d.pausas.inicio);
        self.pausas.fim = valid_time_or(&self.pausas.fim, &d.pausas.fim);
        self.pausas.dias = clean_days(&self.pausas.dias);
        self.pausas.hora_dormir = valid_time_or(&self.pausas.hora_dormir, &d.pausas.hora_dormir);

        self.fisica.gravidade = clamp_f64(self.fisica.gravidade, 200.0, 6000.0, d.fisica.gravidade);
        self.fisica.taxa_janelas_hz = clamp_u32(self.fisica.taxa_janelas_hz, 5, 30);

        self.desempenho.fps_max = clamp_u32(self.desempenho.fps_max, 15, 60);
        self.desempenho.fps_dormindo = clamp_u32(self.desempenho.fps_dormindo, 0, 5);
        if !["baixa", "media", "alta"].contains(&self.desempenho.qualidade.as_str()) {
            self.desempenho.qualidade = d.desempenho.qualidade.clone();
        }

        self.sistema.atalho_cancelar = clean_text(&self.sistema.atalho_cancelar, 40, &d.sistema.atalho_cancelar);
        // Aqui vazio vale (desliga o atalho), por isso sem `clean_text`.
        self.sistema.atalho_sair = self.sistema.atalho_sair.chars().filter(|c| !c.is_control()).take(40).collect::<String>().trim().to_string();
        // Padrão antigo (⌘ Espaço no Mac nunca funcionou: é do Spotlight) → padrão atual.
        if self.sistema.atalho_sair == "CommandOrControl+Space" {
            self.sistema.atalho_sair = d.sistema.atalho_sair.clone();
        }

        if self.ia.provedor != "anthropic" {
            self.ia.provedor = d.ia.provedor.clone();
        }
        self.ia.modelo = self.ia.modelo.chars().filter(|c| !c.is_control()).take(80).collect::<String>().trim().to_string();
        self.ia.personalidade = clean_text(&self.ia.personalidade, 200, &d.ia.personalidade);
        self.ia.limite_mensagens_dia = clamp_u32(self.ia.limite_mensagens_dia, 1, 500);

        // Lista simples do que mudou, só com nomes de seção (sem valores: logs sem dados pessoais).
        let mut changed = Vec::new();
        if before.usuario != self.usuario { changed.push("usuario"); }
        if before.personagem != self.personagem { changed.push("personagem"); }
        if before.agua != self.agua { changed.push("agua"); }
        if before.almoco != self.almoco { changed.push("almoco"); }
        if before.pausas != self.pausas { changed.push("pausas"); }
        if before.fisica != self.fisica { changed.push("fisica"); }
        if before.desempenho != self.desempenho { changed.push("desempenho"); }
        if before.sistema != self.sistema { changed.push("sistema"); }
        if before.ia != self.ia { changed.push("ia"); }
        changed
    }
}

// ---------------------------------------------------------------- migração

/// Leva um JSON de qualquer versão conhecida até `CONFIG_VERSION`.
///
/// - sem `versao` ou `versao: 0` → tratado como rascunho anterior à v1 (mesmo formato);
/// - versão maior que a atual (config de um app mais novo) → mantém os campos
///   conhecidos e ignora o resto, sem apagar o arquivo do usuário até a próxima gravação.
///
/// Para criar a v2 no futuro: acrescente um `if version < 2 { ... }` que reescreve
/// os campos e atualize `CONFIG_VERSION`.
pub fn migrate(mut value: Value) -> Value {
    if !value.is_object() {
        return Value::Object(Default::default());
    }
    let version = value.get("versao").and_then(Value::as_u64).unwrap_or(0) as u32;

    if version < 1 {
        // Pré-v1: alguns rascunhos usavam "nomeUsuario" na raiz.
        if let Some(nome) = value.get("nomeUsuario").cloned() {
            let obj = value.as_object_mut().unwrap();
            obj.remove("nomeUsuario");
            let usuario = obj.entry("usuario").or_insert_with(|| Value::Object(Default::default()));
            if let Some(u) = usuario.as_object_mut() {
                u.entry("nome").or_insert(nome);
            }
        }
    }

    if let Some(obj) = value.as_object_mut() {
        obj.insert("versao".into(), Value::from(CONFIG_VERSION));
    }
    value
}

// ---------------------------------------------------------------- arquivo

/// Resultado da leitura: a config e um aviso opcional para mostrar ao usuário.
#[derive(Debug)]
pub struct LoadResult {
    pub config: Config,
    pub warning: Option<String>,
}

/// Lê (ou cria) a config no diretório indicado. Nunca falha: no pior caso devolve os padrões.
pub fn load_or_create(dir: &Path) -> LoadResult {
    let path = dir.join(CONFIG_FILE);
    let raw = match fs::read_to_string(&path) {
        Ok(s) => s,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let config = Config::default();
            let warning = save(dir, &config).err().map(|e| format!("Não foi possível criar a config: {e}"));
            return LoadResult { config, warning };
        }
        Err(e) => {
            return LoadResult { config: Config::default(), warning: Some(format!("Não foi possível ler a config: {e}")) };
        }
    };

    match parse(&raw) {
        Ok(config) => {
            // Regrava se a migração/validação mudou algo, para o arquivo ficar no formato atual.
            let warning = if serde_json::to_string_pretty(&config).ok().as_deref() != Some(raw.trim()) {
                save(dir, &config).err().map(|e| format!("Não foi possível atualizar a config: {e}"))
            } else {
                None
            };
            LoadResult { config, warning }
        }
        Err(e) => {
            let backup = backup_corrupted(&path);
            let config = Config::default();
            let _ = save(dir, &config);
            LoadResult {
                config,
                warning: Some(format!(
                    "A config estava inválida ({e}). Uma cópia foi guardada em {} e os padrões foram restaurados.",
                    backup.map(|p| p.display().to_string()).unwrap_or_else(|| "(falhou)".into())
                )),
            }
        }
    }
}

/// JSON → migração → `Config` → validação.
pub fn parse(raw: &str) -> Result<Config, String> {
    let value: Value = serde_json::from_str(raw).map_err(|e| e.to_string())?;
    let migrated = migrate(value);
    let mut config: Config = serde_json::from_value(migrated).map_err(|e| e.to_string())?;
    let changed = config.sanitize();
    if !changed.is_empty() {
        log::warn!("config: valores corrigidos nas seções {changed:?}");
    }
    Ok(config)
}

/// Grava de forma atômica (arquivo temporário + rename).
pub fn save(dir: &Path, config: &Config) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let path = dir.join(CONFIG_FILE);
    let tmp = dir.join(format!("{CONFIG_FILE}.tmp"));
    let json = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

fn backup_corrupted(path: &Path) -> Option<PathBuf> {
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let backup = path.with_file_name(format!("{CONFIG_FILE}.corrompido-{ts}"));
    fs::rename(path, &backup).ok().map(|_| backup)
}

// ---------------------------------------------------------------- testes

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_matches_spec_values() {
        let c = Config::default();
        assert_eq!(c.versao, 1);
        assert_eq!(c.usuario.nome, "Alan");
        assert_eq!(c.personagem.nome, "Teia");
        assert_eq!(c.agua.intervalo_min, 60);
        assert_eq!(c.agua.mensagem, "Bebeu água, {nome}?");
        assert_eq!(c.fisica.gravidade, 1800.0);
        assert_eq!(c.personagem.dormir_apos_min, 5);
        assert!(!c.ia.ativa, "IA precisa vir desligada por padrão");
    }

    #[test]
    fn json_uses_camel_case_keys() {
        let v = serde_json::to_value(Config::default()).unwrap();
        assert!(v["agua"]["intervaloMin"].is_number());
        assert!(v["fisica"]["taxaJanelasHz"].is_number());
        assert!(v["ia"]["limiteMensagensDia"].is_number());
    }

    #[test]
    fn missing_fields_are_filled_with_defaults() {
        let c = parse(r#"{"versao":1,"usuario":{"nome":"Bia"}}"#).unwrap();
        assert_eq!(c.usuario.nome, "Bia");
        assert_eq!(c.usuario.idioma, "pt-BR");
        assert_eq!(c.agua.meta_copos, 8);
    }

    #[test]
    fn out_of_range_values_are_clamped() {
        let c = parse(
            r#"{"agua":{"intervaloMin":1,"metaCopos":999,"inicio":"25:00","fim":"7h"},
                "fisica":{"gravidade":-5,"taxaJanelasHz":500},
                "desempenho":{"fpsMax":240,"qualidade":"ultra"},
                "personagem":{"escala":50,"modelo":"../../etc/passwd"}}"#,
        )
        .unwrap();
        assert_eq!(c.agua.intervalo_min, 5);
        assert_eq!(c.agua.meta_copos, 30);
        assert_eq!(c.agua.inicio, "08:00");
        assert_eq!(c.agua.fim, "20:00");
        assert_eq!(c.fisica.gravidade, 200.0);
        assert_eq!(c.fisica.taxa_janelas_hz, 30);
        assert_eq!(c.desempenho.fps_max, 60);
        assert_eq!(c.desempenho.qualidade, "media");
        assert_eq!(c.personagem.escala, 3.0);
        assert_eq!(c.personagem.modelo, "assets/models/hero.glb");
    }

    #[test]
    fn empty_or_control_names_fall_back() {
        let c = parse("{\"usuario\":{\"nome\":\"  \\u0007 \"}}").unwrap();
        assert_eq!(c.usuario.nome, "Alan");
        let long = "x".repeat(100);
        let c = parse(&format!(r#"{{"usuario":{{"nome":"{long}"}}}}"#)).unwrap();
        assert_eq!(c.usuario.nome.chars().count(), 40);
    }

    #[test]
    fn days_are_cleaned() {
        let c = parse(r#"{"agua":{"dias":[6,1,1,9,0]},"pausas":{"alongarMin":0}}"#).unwrap();
        assert_eq!(c.agua.dias, vec![0, 1, 6]);
        assert_eq!(c.pausas.alongar_min, 0, "0 desliga e não pode virar 10");
    }

    #[test]
    fn hhmm_validation() {
        assert!(is_valid_hhmm("00:00"));
        assert!(is_valid_hhmm("23:59"));
        assert!(!is_valid_hhmm("24:00"));
        assert!(!is_valid_hhmm("12:60"));
        assert!(!is_valid_hhmm("1:00"));
        assert!(!is_valid_hhmm("+1:00"));
        assert!(!is_valid_hhmm("12-00"));
    }

    #[test]
    fn migration_from_pre_v1() {
        let c = parse(r#"{"nomeUsuario":"Carla"}"#).unwrap();
        assert_eq!(c.versao, 1);
        assert_eq!(c.usuario.nome, "Carla");
    }

    #[test]
    fn migration_keeps_known_fields_from_newer_version() {
        let c = parse(r#"{"versao":99,"usuario":{"nome":"Davi"},"campoNovo":true}"#).unwrap();
        assert_eq!(c.usuario.nome, "Davi");
        assert_eq!(c.versao, CONFIG_VERSION);
    }

    #[test]
    fn non_object_json_becomes_defaults() {
        assert_eq!(parse("[1,2,3]").unwrap(), Config::default());
    }

    #[test]
    fn load_creates_file_and_roundtrips() {
        let dir = tempfile::tempdir().unwrap();
        let r = load_or_create(dir.path());
        assert!(r.warning.is_none());
        assert!(dir.path().join(CONFIG_FILE).exists());

        let mut c = r.config;
        c.usuario.nome = "Eva".into();
        save(dir.path(), &c).unwrap();
        let again = load_or_create(dir.path());
        assert_eq!(again.config.usuario.nome, "Eva");
        assert!(again.warning.is_none());
    }

    #[test]
    fn corrupted_file_is_backed_up_and_reset() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join(CONFIG_FILE), "{ isto não é json").unwrap();
        let r = load_or_create(dir.path());
        assert_eq!(r.config, Config::default());
        assert!(r.warning.is_some());
        let backups: Vec<_> = fs::read_dir(dir.path())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains("corrompido"))
            .collect();
        assert_eq!(backups.len(), 1);
    }
}
