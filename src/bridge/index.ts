// Ponte com o Rust: todas as chamadas `invoke` e eventos passam por aqui,
// para o resto do frontend não depender diretamente do Tauri.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { Bootstrap, Config, Layout, TrayAction } from "../config/types";

export const getBootstrap = () => invoke<Bootstrap>("get_bootstrap");
export const takeStartupWarning = () => invoke<string | null>("take_startup_warning");
export const configDirPath = () => invoke<string>("config_dir_path");
export const saveConfig = (config: Config) => invoke<Config>("save_config", { config });
export const resetConfig = () => invoke<Config>("reset_config");

export const onConfigChanged = (fn: (c: Config) => void): Promise<UnlistenFn> =>
  listen<Config>("config-changed", (e) => fn(e.payload));
export const onLayoutChanged = (fn: (l: Layout) => void): Promise<UnlistenFn> =>
  listen<Layout>("layout-changed", (e) => fn(e.payload));
export const onPaused = (fn: (paused: boolean) => void): Promise<UnlistenFn> =>
  listen<boolean>("pet-paused", (e) => fn(e.payload));
export const onTrayAction = (fn: (a: TrayAction) => void): Promise<UnlistenFn> =>
  listen<TrayAction>("tray-action", (e) => fn(e.payload));
