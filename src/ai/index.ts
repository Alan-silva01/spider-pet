// IA opcional (marco 8). Toda a parte de rede e a chave ficam no Rust (src-tauri/src/ai.rs);
// aqui só pedimos e mostramos. Vai junto só o texto digitado e o dia/hora local
// (o Rust soma copos e meta). Nada da tela, janelas, arquivos ou teclas.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { dayKey } from "../reminders/scheduler";
import { clockText } from "../reminders/template";

export type AiKind = "conversa" | "comentario";

/** Pergunta ao Teia. Resolve com a fala; rejeita com a frase de erro (já em português). */
export function askAi(tipo: AiKind, texto = ""): Promise<string> {
  const now = new Date();
  return invoke<string>("ai_ask", { tipo, texto, dia: dayKey(now), hora: clockText(now) });
}

/** De qual provedor é a chave guardada ("Claude" ou "OpenAI"), ou `null` sem chave. */
export const aiKeyStatus = () => invoke<"Claude" | "OpenAI" | null>("ai_key_status");
export const aiKeySave = (key: string) => invoke<void>("ai_key_save", { key });
export const aiKeyDelete = () => invoke<void>("ai_key_delete");

/** A resposta de uma conversa também aparece no balão do personagem (janela principal). */
export const onAiSay = (fn: (text: string) => void): Promise<UnlistenFn> => listen<string>("ai-say", (e) => fn(e.payload));
