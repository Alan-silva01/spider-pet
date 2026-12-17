//! IA opcional (marco 8): conversar com o Teia e ele comentar o seu dia.
//!
//! Regras (do pedido original):
//! - vem DESLIGADA; com ela desligada, nada aqui toca a rede;
//! - a chave fica no cofre do sistema (`keyring`), nunca no config.json nem no log;
//! - só vai para a internet o texto que você digitou e números do próprio app
//!   (copos de hoje, meta e hora). Nunca tela, janelas, títulos, arquivos ou teclas;
//! - respostas curtas (até 2 frases), limite diário e erros tratados sem travar o app.
//!
//! Dois provedores, escolhidos pela própria chave (sem campo a mais para o usuário):
//! - chave `sk-ant-...` → Claude (Anthropic), API Messages;
//! - qualquer outra → OpenAI, API Chat Completions.
//! A chamada é HTTP direto (o Rust não tem SDK oficial), em uma thread separada.
//! Os dados enviados são os mesmos nos dois casos.

use crate::config::{Config, Ia};
use crate::state::AppState;
use crate::stats::{self, Stats};
use crate::{tray, windows_manager};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

const KEYRING_SERVICE: &str = "dev.spiderpet.app";
const KEYRING_ACCOUNT: &str = "anthropic-api-key"; // nome antigo; guarda a chave de qualquer provedor
const API_URL: &str = "https://api.anthropic.com/v1/messages";
const OPENAI_URL: &str = "https://api.openai.com/v1/chat/completions";
/// Modelo padrão da OpenAI: o GPT-6 Luna (o mais barato da linha GPT-6).
pub const OPENAI_DEFAULT_MODEL: &str = "gpt-6-luna";
const API_VERSION: &str = "2026-10-21";
/// Modelo padrão quando o campo "modelo" das configurações está vazio.
pub const DEFAULT_MODEL: &str = "claude-opus-5-5";
/// Se o modelo recusar por segurança, a API tenta de novo com outro modelo (mesma chamada).
const FALLBACK_BETA: &str = "server-side-fallback-2026-07-01";
const MAX_INPUT_CHARS: usize = 500;
const MAX_REPLY_CHARS: usize = 280;
pub const CHAT_LABEL: &str = "chat";

// ---------------------------------------------------------------- chave (cofre)

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_ACCOUNT).map_err(|_| "cofre do sistema indisponível".to_string())
}

/// Formato plausível de chave: 20 a 300 caracteres visíveis, sem espaços.
pub fn is_plausible_key(k: &str) -> bool {
    (20..=300).contains(&k.len()) && k.bytes().all(|b| b.is_ascii_graphic())
}

fn read_key() -> Option<String> {
    entry().ok()?.get_password().ok().filter(|k| is_plausible_key(k))
}

/// De quem é a chave.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Provider {
    Claude,
    OpenAi,
}

impl Provider {
    pub fn from_key(key: &str) -> Self {
        if key.starts_with("sk-ant-") { Provider::Claude } else { Provider::OpenAi }
    }
    pub fn name(self) -> &'static str {
        match self {
            Provider::Claude => "Claude",
            Provider::OpenAi => "OpenAI",
        }
    }
}

/// Modelo a usar: o do campo "modelo", se for do mesmo provedor da chave; senão, o padrão dele.
pub fn resolve_model(provider: Provider, configured: &str) -> String {
    let m = configured.trim();
    match provider {
        Provider::Claude if m.starts_with("claude") => m.to_string(),
        Provider::Claude => DEFAULT_MODEL.to_string(),
        Provider::OpenAi if !m.is_empty() && !m.starts_with("claude") => m.to_string(),
        Provider::OpenAi => OPENAI_DEFAULT_MODEL.to_string(),
    }
}

fn settings_only(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != tray::SETTINGS_LABEL {
        return Err("operação não permitida nesta janela".into());
    }
    Ok(())
}

/// De qual provedor é a chave guardada ("Claude", "OpenAI" ou nada). Nunca devolve a chave.
#[tauri::command]
pub fn ai_key_status(window: WebviewWindow) -> Result<Option<&'static str>, String> {
    settings_only(&window)?;
    Ok(read_key().map(|k| Provider::from_key(&k).name()))
}

#[tauri::command]
pub fn ai_key_save(window: WebviewWindow, key: String) -> Result<(), String> {
    settings_only(&window)?;
    let key = key.trim();
    if !is_plausible_key(key) {
        return Err("Essa chave não parece válida (cole a chave inteira, sem espaços).".into());
    }
    entry()?.set_password(key).map_err(|_| "Não consegui guardar no cofre do sistema.".to_string())?;
    log::info!("ia: chave guardada no cofre");
    Ok(())
}

#[tauri::command]
pub fn ai_key_delete(window: WebviewWindow) -> Result<(), String> {
    settings_only(&window)?;
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => {
            log::info!("ia: chave apagada do cofre");
            Ok(())
        }
        Err(_) => Err("Não consegui apagar do cofre do sistema.".into()),
    }
}

// ---------------------------------------------------------------- pedido

/// O que pode ser pedido: conversa (texto seu) ou comentário (só números do app).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Tipo {
    Conversa,
    Comentario,
}

/// Erros já com a frase que o Teia mostra no balão.
#[derive(Debug, PartialEq)]
pub enum AiError {
    Desligada,
    SemChave,
    LimiteDiario(u32),
    TextoVazio,
    SemInternet,
    ChaveRecusada,
    /// Recusa com o motivo que o provedor mandou (código curto, sem dados pessoais).
    Recusada(String),
    SemCredito,
    MuitosPedidos,
    Ocupada,
    Recusou,
    Outro,
}

impl AiError {
    pub fn message(&self) -> String {
        match self {
            AiError::Desligada => "A IA está desligada. Dá para ligar em Configurações → IA.".into(),
            AiError::SemChave => "Falta a chave da IA. Cole em Configurações → IA.".into(),
            AiError::LimiteDiario(n) => format!("Já conversamos bastante hoje ({n} mensagens). Amanhã tem mais!"),
            AiError::TextoVazio => "Escreve alguma coisa para eu responder.".into(),
            AiError::SemInternet => "Estou sem internet agora. Tenta de novo daqui a pouco.".into(),
            AiError::ChaveRecusada => "A chave da IA não foi aceita. Confere em Configurações → IA.".into(),
            AiError::Recusada(why) => format!("A IA recusou o pedido ({why})."),
            AiError::SemCredito => "A conta da IA está sem crédito.".into(),
            AiError::MuitosPedidos => "Muita conversa de uma vez. Tenta daqui a pouco.".into(),
            AiError::Ocupada => "A IA está ocupada agora. Tenta daqui a pouco.".into(),
            AiError::Recusou => "Essa eu prefiro não responder.".into(),
            AiError::Outro => "Não consegui responder agora.".into(),
        }
    }
}

/// Tira caracteres de controle, junta espaços e corta no tamanho máximo.
fn clean_input(s: &str, max: usize) -> String {
    let visible: String = s.chars().map(|c| if c.is_control() { ' ' } else { c }).collect();
    visible.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(max).collect()
}

/// "HH:MM" válido.
fn is_valid_hhmm(s: &str) -> bool {
    crate::config::is_valid_hhmm(s)
}

/// Dados do próprio app que podem ir junto (nada da sua tela ou do seu computador).
pub struct AppContext {
    pub nome: String,
    pub copos: u32,
    pub meta: u32,
    pub hora: String,
}

fn system_prompt(ia: &Ia, ctx: &AppContext) -> String {
    format!(
        "Você é o Teia, um pequeno trabalhador da AVB, com capacete e camisa verde, que solta teia e vive na área de trabalho de {nome} \
         e lembra de beber água, almoçar e fazer pausas. Personalidade: {pers}. \
         Responda sempre em português do Brasil, em no máximo 2 frases curtas, sem listas, \
         sem markdown e sem emojis em excesso. Você não vê a tela nem os arquivos de {nome} \
         e não executa ações no computador; se pedirem isso, diga com leveza que não pode. \
         Dados do dia: {copos} de {meta} copos de água; agora são {hora}.",
        nome = ctx.nome,
        pers = ia.personalidade,
        copos = ctx.copos,
        meta = ctx.meta,
        hora = ctx.hora,
    )
}

/// Modelos atuais que aceitam `effort` e o desvio em caso de recusa.
fn is_current_family(model: &str) -> bool {
    ["claude-opus-5", "claude-sonnet-5", "claude-haiku-5", "claude-fable-5"].iter().any(|p| model.starts_with(p))
}
fn supports_fallbacks(model: &str) -> bool {
    ["claude-opus-5-5", "claude-opus-5", "claude-fable-5-2", "claude-fable-5-1", "claude-sonnet-5-5"].contains(&model)
}

fn user_message(tipo: Tipo, texto: &str) -> String {
    match tipo {
        Tipo::Conversa => texto.to_string(),
        Tipo::Comentario => "Acabei de beber um copo de água. Comente em UMA frase curta e animada.".to_string(),
    }
}

/// Monta o corpo do pedido (Claude). Devolve (modelo, corpo, usa_beta_de_desvio).
pub fn build_request(ia: &Ia, ctx: &AppContext, tipo: Tipo, texto: &str) -> (String, Value, bool) {
    let model = resolve_model(Provider::Claude, &ia.modelo);
    let user = user_message(tipo, texto);
    let mut body = json!({
        "model": model,
        "max_tokens": 16000,
        "system": system_prompt(ia, ctx),
        "messages": [{ "role": "user", "content": user }],
    });
    if is_current_family(&model) {
        // Conversa curta: pouco "pensamento" (mais rápido e mais barato).
        body["output_config"] = json!({ "effort": "low" });
    }
    let fallback = supports_fallbacks(&model);
    if fallback {
        body["fallbacks"] = json!("default");
    }
    (model, body, fallback)
}

/// Modelos da OpenAI que pensam antes de responder (aceitam `reasoning_effort`).
fn openai_reasoning(model: &str) -> bool {
    ["gpt-6", "gpt-5", "o1", "o3", "o4"].iter().any(|p| model.starts_with(p))
}

/// Monta o corpo do pedido (OpenAI, Chat Completions). Devolve (modelo, corpo).
pub fn build_openai_request(ia: &Ia, ctx: &AppContext, tipo: Tipo, texto: &str) -> (String, Value) {
    let model = resolve_model(Provider::OpenAi, &ia.modelo);
    let mut body = json!({
        "model": model,
        "max_completion_tokens": 4000,
        "messages": [
            { "role": "system", "content": system_prompt(ia, ctx) },
            { "role": "user", "content": user_message(tipo, texto) },
        ],
    });
    if openai_reasoning(&model) {
        // Conversa curta: pouco "pensamento" (mais rápido e mais barato).
        body["reasoning_effort"] = json!("low");
    }
    (model, body)
}

/// Resposta da OpenAI: texto da primeira escolha, no máximo 2 frases e 280 caracteres.
pub fn extract_openai_reply(resp: &Value) -> Result<String, AiError> {
    let msg = &resp["choices"][0]["message"];
    if msg["refusal"].as_str().is_some_and(|r| !r.is_empty()) {
        return Err(AiError::Recusou);
    }
    let text = msg["content"].as_str().unwrap_or("").split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return Err(AiError::Outro);
    }
    Ok(limit_sentences(&text, 2, MAX_REPLY_CHARS))
}

pub fn map_openai_status(status: u16, body: &Value) -> AiError {
    let code = body["error"]["code"].as_str().or(body["error"]["type"].as_str()).unwrap_or("");
    // Só o código (ex.: "invalid_api_key"), limpo e curto: nada da chave nem do texto.
    let code: String = code.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(60).collect();
    match status {
        429 if code == "insufficient_quota" => AiError::SemCredito,
        429 => AiError::MuitosPedidos,
        500..=599 => AiError::Ocupada,
        _ => AiError::Recusada(if code.is_empty() { format!("OpenAI {status}") } else { format!("OpenAI {status}: {code}") }),
    }
}

fn call_openai(key: &str, body: &Value) -> Result<Value, AiError> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(60)))
        .http_status_as_error(false)
        .build()
        .into();
    let auth = format!("Bearer {key}");
    let mut resp = match agent.post(OPENAI_URL).header("authorization", &auth).header("content-type", "application/json").send_json(body) {
        Ok(r) => r,
        Err(e) => {
            log::warn!("ia: falha de rede ({})", error_kind(&e));
            return Err(AiError::SemInternet);
        }
    };
    let status = resp.status().as_u16();
    let json: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
    if status == 200 {
        return Ok(json);
    }
    log::warn!("ia: a API da OpenAI respondeu {status} ({})", json["error"]["code"].as_str().unwrap_or("?"));
    Err(map_openai_status(status, &json))
}

/// Junta os blocos de texto e deixa no máximo 2 frases e 280 caracteres.
pub fn extract_reply(resp: &Value) -> Result<String, AiError> {
    if resp["stop_reason"] == "refusal" {
        return Err(AiError::Recusou);
    }
    let text: String = resp["content"]
        .as_array()
        .map(|blocks| {
            blocks
                .iter()
                .filter(|b| b["type"] == "text")
                .filter_map(|b| b["text"].as_str())
                .collect::<Vec<_>>()
                .join(" ")
        })
        .unwrap_or_default();
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        return Err(AiError::Outro);
    }
    Ok(limit_sentences(&text, 2, MAX_REPLY_CHARS))
}

pub fn limit_sentences(text: &str, max_sentences: usize, max_chars: usize) -> String {
    let mut out = String::new();
    let mut count = 0;
    let chars: Vec<char> = text.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        out.push(c);
        if matches!(c, '.' | '!' | '?') && chars.get(i + 1).is_none_or(|n| n.is_whitespace()) {
            count += 1;
            if count >= max_sentences {
                break;
            }
        }
    }
    let out = out.trim().to_string();
    if out.chars().count() <= max_chars {
        return out;
    }
    let cut: String = out.chars().take(max_chars - 1).collect();
    format!("{}…", cut.trim_end())
}

pub fn map_status(status: u16, body: &Value) -> AiError {
    let kind = body["error"]["type"].as_str().unwrap_or("");
    match status {
        401 | 403 => AiError::ChaveRecusada,
        402 => AiError::SemCredito,
        429 if body["error"]["details"]["error_code"] == "enforced_spend_limit_reached" => AiError::SemCredito,
        429 => AiError::MuitosPedidos,
        529 => AiError::Ocupada,
        500..=599 => AiError::Ocupada,
        _ if kind == "billing_error" => AiError::SemCredito,
        _ => AiError::Outro,
    }
}

/// Confere tudo ANTES de usar a rede. Com a IA desligada, para aqui.
pub fn check_allowed(cfg: &Config, stats: &Stats, dia: &str) -> Result<(), AiError> {
    if !cfg.ia.ativa {
        return Err(AiError::Desligada);
    }
    let used = if stats.ia.dia == dia { stats.ia.usadas } else { 0 };
    if used >= cfg.ia.limite_mensagens_dia {
        return Err(AiError::LimiteDiario(cfg.ia.limite_mensagens_dia));
    }
    Ok(())
}

fn call_api(key: &str, model_has_fallback: bool, body: &Value) -> Result<Value, AiError> {
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(60)))
        .http_status_as_error(false)
        .build()
        .into();
    let mut req = agent
        .post(API_URL)
        .header("x-api-key", key)
        .header("anthropic-version", API_VERSION)
        .header("content-type", "application/json");
    if model_has_fallback {
        req = req.header("anthropic-beta", FALLBACK_BETA);
    }
    let mut resp = match req.send_json(body) {
        Ok(r) => r,
        Err(e) => {
            // Só o tipo do erro vai para o log (sem a chave, sem o texto).
            log::warn!("ia: falha de rede ({})", error_kind(&e));
            return Err(AiError::SemInternet);
        }
    };
    let status = resp.status().as_u16();
    let json: Value = resp.body_mut().read_json().unwrap_or(Value::Null);
    if status == 200 {
        return Ok(json);
    }
    log::warn!("ia: a API respondeu {status} ({})", json["error"]["type"].as_str().unwrap_or("?"));
    Err(map_status(status, &json))
}

fn error_kind(e: &ureq::Error) -> &'static str {
    match e {
        ureq::Error::Timeout(_) => "tempo esgotado",
        ureq::Error::HostNotFound => "endereço não encontrado",
        ureq::Error::ConnectionFailed => "sem conexão",
        ureq::Error::Io(_) => "entrada/saída",
        _ => "outro",
    }
}

/// Pergunta ao Teia. `dia` ("AAAA-MM-DD") e `hora` ("HH:MM") vêm do relógio local.
/// Devolve a fala dele, ou a frase do erro (sempre algo para mostrar no balão).
#[tauri::command]
pub async fn ai_ask(
    window: WebviewWindow,
    app: AppHandle,
    tipo: Tipo,
    texto: String,
    dia: String,
    hora: String,
) -> Result<String, String> {
    let label = window.label();
    if label != CHAT_LABEL && label != windows_manager::pet_label(0) {
        return Err("operação não permitida nesta janela".into());
    }
    if !stats::is_valid_day(&dia) || !is_valid_hhmm(&hora) {
        return Err("data inválida".into());
    }
    let texto = clean_input(&texto, MAX_INPUT_CHARS);
    if tipo == Tipo::Conversa && texto.is_empty() {
        return Err(AiError::TextoVazio.message());
    }

    let state: State<'_, AppState> = app.state();
    let (cfg, ctx) = {
        let cfg = state.config.lock().unwrap().clone();
        let st = state.stats.lock().unwrap();
        check_allowed(&cfg, &st, &dia).map_err(|e| e.message())?;
        let ctx = AppContext { nome: cfg.usuario.nome.clone(), copos: st.cups_on(&dia), meta: cfg.agua.meta_copos, hora };
        (cfg, ctx)
    };
    let key = read_key().ok_or_else(|| AiError::SemChave.message())?;

    // Conta antes de chamar (o pedido custa mesmo se der erro no meio).
    {
        let mut st = state.stats.lock().unwrap();
        if st.ia.dia != dia {
            st.ia = stats::IaUso { dia: dia.clone(), usadas: 0 };
        }
        st.ia.usadas += 1;
        let _ = stats::save(&state.config_dir, &st);
    }

    let provider = Provider::from_key(&key);
    let tipo_log = if tipo == Tipo::Conversa { "conversa" } else { "comentário" };
    let result = match provider {
        Provider::Claude => {
            let (model, body, fallback) = build_request(&cfg.ia, &ctx, tipo, &texto);
            log::info!("ia: pedido ({tipo_log}, Claude, modelo {model})");
            tauri::async_runtime::spawn_blocking(move || call_api(&key, fallback, &body).and_then(|r| extract_reply(&r))).await
        }
        Provider::OpenAi => {
            let (model, body) = build_openai_request(&cfg.ia, &ctx, tipo, &texto);
            log::info!("ia: pedido ({tipo_log}, OpenAI, modelo {model})");
            tauri::async_runtime::spawn_blocking(move || call_openai(&key, &body).and_then(|r| extract_openai_reply(&r))).await
        }
    }
    .unwrap_or(Err(AiError::Outro));

    match result {
        Ok(reply) => {
            log::info!("ia: resposta ok ({} caracteres)", reply.chars().count());
            // Conversa pela janelinha: o Teia também fala no balão.
            if tipo == Tipo::Conversa {
                let _ = app.emit_to(windows_manager::pet_label(0), "ai-say", &reply);
            }
            Ok(reply)
        }
        Err(e) => Err(e.message()),
    }
}

// ---------------------------------------------------------------- janela de conversa

/// Abre a janelinha "Conversar com o Teia" (ou traz para a frente).
pub fn open_chat(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(CHAT_LABEL) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    let result = tauri::WebviewWindowBuilder::new(app, CHAT_LABEL, tauri::WebviewUrl::App("chat.html".into()))
        .title("Conversar com o Teia")
        .additional_browser_args(crate::WEBVIEW_ARGS)
        .inner_size(380.0, 420.0)
        .min_inner_size(320.0, 300.0)
        .center()
        .focused(true)
        .build();
    match result {
        Ok(w) => {
            let _ = w.set_focus();
        }
        Err(e) => log::error!("janela de conversa: {e}"),
    }
}

// ---------------------------------------------------------------- testes

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx() -> AppContext {
        AppContext { nome: "Ana".into(), copos: 3, meta: 8, hora: "14:05".into() }
    }

    #[test]
    fn desligada_por_padrao_e_nada_de_rede() {
        let cfg = Config::default();
        assert_eq!(check_allowed(&cfg, &Stats::default(), "2026-12-16"), Err(AiError::Desligada));
    }

    #[test]
    fn limite_diario_vale_so_no_mesmo_dia() {
        let mut cfg = Config::default();
        cfg.ia.ativa = true;
        cfg.ia.limite_mensagens_dia = 2;
        let mut st = Stats::default();
        st.ia = stats::IaUso { dia: "2026-12-16".into(), usadas: 2 };
        assert_eq!(check_allowed(&cfg, &st, "2026-12-16"), Err(AiError::LimiteDiario(2)));
        assert_eq!(check_allowed(&cfg, &st, "2026-12-17"), Ok(()));
    }

    #[test]
    fn chave_plausivel() {
        assert!(is_plausible_key("sk-ant-api03-abcdefghijklmnopqrstuvwxyz"));
        assert!(!is_plausible_key("curta"));
        assert!(!is_plausible_key("sk-ant com espaço no meio da chave"));
    }

    #[test]
    fn pedido_usa_o_modelo_padrao_e_so_dados_do_app() {
        let ia = Ia::default();
        let (model, body, fallback) = build_request(&ia, &ctx(), Tipo::Comentario, "");
        assert_eq!(model, DEFAULT_MODEL);
        assert!(fallback);
        assert_eq!(body["fallbacks"], "default");
        assert_eq!(body["output_config"]["effort"], "low");
        let system = body["system"].as_str().unwrap();
        assert!(system.contains("3 de 8 copos") && system.contains("14:05") && system.contains("Ana"));
        assert!(system.contains("no máximo 2 frases"));
        // Nada de temperatura (rejeitada na versão atual da API).
        assert!(body.get("temperature").is_none());
    }

    #[test]
    fn modelo_antigo_sem_parametros_novos() {
        let mut ia = Ia::default();
        ia.modelo = "claude-haiku-4-5".into();
        let (_, body, fallback) = build_request(&ia, &ctx(), Tipo::Conversa, "oi");
        assert!(!fallback);
        assert!(body.get("fallbacks").is_none());
        assert!(body.get("output_config").is_none());
        assert_eq!(body["messages"][0]["content"], "oi");
    }

    #[test]
    fn resposta_fica_com_ate_2_frases() {
        let r = json!({ "stop_reason": "end_turn", "content": [
            { "type": "thinking", "thinking": "" },
            { "type": "text", "text": "Boa! Já são 4 copos.  Continua assim. E almoça bem." }
        ]});
        assert_eq!(extract_reply(&r).unwrap(), "Boa! Já são 4 copos.");
        assert_eq!(limit_sentences("Versão 2.5 saiu. Legal!", 1, 280), "Versão 2.5 saiu.");
        let long = "a".repeat(400);
        assert_eq!(limit_sentences(&long, 2, 280).chars().count(), 280);
    }

    #[test]
    fn recusa_e_erros_viram_frases() {
        assert_eq!(extract_reply(&json!({ "stop_reason": "refusal", "content": [] })), Err(AiError::Recusou));
        assert_eq!(map_status(401, &Value::Null), AiError::ChaveRecusada);
        assert_eq!(map_status(529, &Value::Null), AiError::Ocupada);
        assert_eq!(map_status(429, &Value::Null), AiError::MuitosPedidos);
        let cap = json!({ "error": { "type": "rate_limit_error", "details": { "error_code": "enforced_spend_limit_reached" } } });
        assert_eq!(map_status(429, &cap), AiError::SemCredito);
        assert!(AiError::LimiteDiario(30).message().contains("30"));
    }

    #[test]
    fn provedor_pela_chave_e_modelo_certo() {
        assert_eq!(Provider::from_key("sk-ant-api03-xxxxxxxxxxxxxxxxxxxx"), Provider::Claude);
        assert_eq!(Provider::from_key("sk-proj-xxxxxxxxxxxxxxxxxxxxxxxx"), Provider::OpenAi);
        assert_eq!(resolve_model(Provider::OpenAi, ""), OPENAI_DEFAULT_MODEL);
        assert_eq!(resolve_model(Provider::OpenAi, "claude-opus-5-5"), OPENAI_DEFAULT_MODEL, "modelo do Claude com chave da OpenAI");
        assert_eq!(resolve_model(Provider::OpenAi, "gpt-6-sol"), "gpt-6-sol");
        assert_eq!(resolve_model(Provider::Claude, "gpt-6-luna"), DEFAULT_MODEL);
        assert_eq!(resolve_model(Provider::Claude, ""), DEFAULT_MODEL);
    }

    #[test]
    fn pedido_openai_so_com_dados_do_app() {
        let (model, body) = build_openai_request(&Ia::default(), &ctx(), Tipo::Conversa, "oi");
        assert_eq!(model, "gpt-6-luna");
        assert_eq!(body["messages"][0]["role"], "system");
        assert!(body["messages"][0]["content"].as_str().unwrap().contains("3 de 8 copos"));
        assert_eq!(body["messages"][1]["content"], "oi");
        assert_eq!(body["reasoning_effort"], "low");
        assert!(body.get("max_tokens").is_none() && body.get("temperature").is_none());
        let r = json!({ "choices": [{ "message": { "content": "Opa! Bora beber água. Já!", "refusal": null } }] });
        assert_eq!(extract_openai_reply(&r).unwrap(), "Opa! Bora beber água.");
        let recusa = json!({ "choices": [{ "message": { "content": null, "refusal": "não posso" } }] });
        assert_eq!(extract_openai_reply(&recusa), Err(AiError::Recusou));
        let quota = json!({ "error": { "code": "insufficient_quota" } });
        assert_eq!(map_openai_status(429, &quota), AiError::SemCredito);
        assert_eq!(map_openai_status(401, &Value::Null), AiError::Recusada("OpenAI 401".into()));
        let bad = json!({ "error": { "code": "invalid_api_key", "message": "Incorrect API key provided: sk-abc" } });
        let msg = map_openai_status(401, &bad).message();
        assert!(msg.contains("OpenAI 401: invalid_api_key") && !msg.contains("sk-abc"), "{msg}");
        assert!(map_openai_status(404, &json!({ "error": { "code": "model_not_found" } })).message().contains("model_not_found"));
    }

    #[test]
    fn entrada_limpa() {
        assert_eq!(clean_input("  oi\n\n tudo\tbem? \u{7}", 500), "oi tudo bem?");
        assert_eq!(clean_input(&"x".repeat(900), MAX_INPUT_CHARS).len(), MAX_INPUT_CHARS);
    }
}
