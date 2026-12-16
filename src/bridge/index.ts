// Ponte com o Rust: todas as chamadas `invoke` e eventos passam por aqui,
// para o resto do frontend não depender diretamente do Tauri.

import { invoke } from "@tauri-apps/api/core";
import { emitTo, listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { Bootstrap, Config, Layout, TrayAction } from "../config/types";
import type { PetFrame } from "../renderer/frame";

export const getBootstrap = () => invoke<Bootstrap>("get_bootstrap");
export const takeStartupWarning = () => invoke<string | null>("take_startup_warning");
export const configDirPath = () => invoke<string>("config_dir_path");
export const saveConfig = (config: Config) => invoke<Config>("save_config", { config });
export const resetConfig = () => invoke<Config>("reset_config");
export const frontendLog = (level: "info" | "warn" | "error", message: string) =>
  invoke<void>("frontend_log", { level, message }).catch(() => {});

/** Manda erros não tratados para o log do Rust (aparecem no terminal do `tauri dev`). */
export function forwardErrors(): void {
  window.addEventListener("error", (e) => void frontendLog("error", `${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener("unhandledrejection", (e) => void frontendLog("error", `promessa rejeitada: ${String(e.reason)}`));
}
export const userIdleSeconds = () => invoke<number>("user_idle_seconds");
export const setSleepingLabel = (sleeping: boolean) => invoke<void>("set_sleeping_label", { sleeping });

/** A janela principal envia o quadro do personagem para a janela de outro monitor. */
export const emitFrameTo = (monitorId: number, frame: PetFrame) => emitTo(`pet-${monitorId}`, "pet-frame", frame);
export const onFrame = (fn: (f: PetFrame) => void): Promise<UnlistenFn> =>
  listen<PetFrame>("pet-frame", (e) => fn(e.payload));

export const onConfigChanged = (fn: (c: Config) => void): Promise<UnlistenFn> =>
  listen<Config>("config-changed", (e) => fn(e.payload));
export const onLayoutChanged = (fn: (l: Layout) => void): Promise<UnlistenFn> =>
  listen<Layout>("layout-changed", (e) => fn(e.payload));
export const onPaused = (fn: (paused: boolean) => void): Promise<UnlistenFn> =>
  listen<boolean>("pet-paused", (e) => fn(e.payload));
export const onTrayAction = (fn: (a: TrayAction) => void): Promise<UnlistenFn> =>
  listen<TrayAction>("tray-action", (e) => fn(e.payload));
