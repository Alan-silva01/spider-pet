// Janela de configurações. Cada campo tem `data-path` ("agua.intervaloMin") e é ligado
// automaticamente à config. Toda mudança vai para o Rust, que valida, grava e avisa
// todas as janelas (aplicação ao vivo).

import "./ui/settings.css";
import {
  configDirPath, getBootstrap, getPermissions, getStats, onConfigChanged, onStatsChanged, openAccessibilitySettings,
  openConfigDir, resetConfig, saveConfig, setQuietUntil, takeStartupWarning,
} from "./bridge";
import type { Config, Stats } from "./config/types";
import { aiKeyDelete, aiKeySave, aiKeyStatus } from "./ai";
import { dayKey } from "./reminders/scheduler";
import { clockText } from "./reminders/template";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const status = $<HTMLSpanElement>("status");
const DAY_NAMES = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

let current: Config;
let timer: number | undefined;

// ---------------------------------------------------------------- caminhos

function getPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
}

function setPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[keys[keys.length - 1]] = value;
}

const inputs = () => Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-path]"));
const dayGroups = () => Array.from(document.querySelectorAll<HTMLFieldSetElement>("[data-days]"));

// ---------------------------------------------------------------- formulário

function buildDayPickers(): void {
  for (const fs of dayGroups()) {
    DAY_NAMES.forEach((name, i) => {
      const label = document.createElement("label");
      const box = document.createElement("input");
      box.type = "checkbox";
      box.value = String(i);
      label.append(box, name);
      fs.append(label);
      box.addEventListener("change", () => schedule(0));
    });
  }
}

function fill(c: Config): void {
  current = c;
  for (const el of inputs()) {
    if (document.activeElement === el && el.type !== "checkbox" && el.type !== "range") continue; // não atrapalha quem digita
    const v = getPath(c, el.dataset.path!);
    if (el instanceof HTMLInputElement && el.type === "checkbox") el.checked = Boolean(v);
    else el.value = String(v ?? "");
  }
  for (const out of document.querySelectorAll<HTMLOutputElement>("output[data-for]")) {
    out.textContent = `${Math.round(Number(getPath(c, out.dataset.for!)) * 100)}%`;
  }
  for (const fs of dayGroups()) {
    const days = getPath(c, fs.dataset.days!) as number[];
    fs.querySelectorAll<HTMLInputElement>("input").forEach((b) => (b.checked = days.includes(Number(b.value))));
  }
}

function collect(): Config {
  const c = structuredClone(current) as unknown as Record<string, unknown>;
  for (const el of inputs()) {
    const path = el.dataset.path!;
    let value: unknown;
    if (el instanceof HTMLInputElement && el.type === "checkbox") value = el.checked;
    else if (el instanceof HTMLInputElement && (el.type === "number" || el.type === "range")) {
      const n = Number(el.value);
      value = Number.isFinite(n) && el.value !== "" ? n : getPath(current, path);
    } else value = el.value;
    setPath(c, path, value);
  }
  for (const fs of dayGroups()) {
    const days = Array.from(fs.querySelectorAll<HTMLInputElement>("input:checked")).map((b) => Number(b.value));
    setPath(c, fs.dataset.days!, days);
  }
  return c as unknown as Config;
}

async function persist(): Promise<void> {
  try {
    fill(await saveConfig(collect()));
    status.textContent = "Salvo.";
  } catch (e) {
    status.textContent = `Não foi possível salvar: ${String(e)}`;
  }
}

function schedule(delayMs: number): void {
  window.clearTimeout(timer);
  status.textContent = "Salvando…";
  timer = window.setTimeout(persist, delayMs);
}

// ---------------------------------------------------------------- hoje

function showToday(s: Stats): void {
  const today = s.dias[dayKey(new Date())];
  const cups = today?.copos ?? 0;
  $<HTMLParagraphElement>("today-text").textContent = `${cups} de ${current.agua.metaCopos} copos de água`;
  const quiet = $<HTMLButtonElement>("quiet");
  const quietText = $<HTMLSpanElement>("quiet-text");
  if (s.silencioAte && s.silencioAte > Date.now()) {
    quiet.textContent = "Voltar a lembrar agora";
    quiet.dataset.on = "1";
    quietText.textContent = `Em silêncio até ${clockText(new Date(s.silencioAte))}.`;
  } else {
    quiet.textContent = "Me deixa em paz por 1h";
    quiet.dataset.on = "";
    quietText.textContent = "";
  }
}

// ---------------------------------------------------------------- permissões

async function showPermissions(): Promise<void> {
  const p = await getPermissions();
  $<HTMLDivElement>("perms-mac").hidden = p.platform !== "macos";
  $<HTMLDivElement>("perms-win").hidden = p.platform !== "windows";
  if (p.platform !== "macos") return;
  const pill = $<HTMLSpanElement>("perm-ax");
  pill.textContent = p.accessibility ? "liberada" : "não liberada";
  pill.className = `pill ${p.accessibility ? "ok" : "no"}`;
  $<HTMLButtonElement>("perm-ax-open").hidden = p.accessibility;
}

// ---------------------------------------------------------------- início

async function start(): Promise<void> {
  buildDayPickers();
  const boot = await getBootstrap();
  fill(boot.config);
  $<HTMLElement>("config-path").textContent = await configDirPath();

  const warning = await takeStartupWarning();
  if (warning) {
    const box = $<HTMLDivElement>("warning");
    box.textContent = warning;
    box.hidden = false;
  }

  for (const el of inputs()) {
    const isText = el instanceof HTMLInputElement && (el.type === "text" || el.type === "number");
    el.addEventListener(isText ? "input" : "change", () => schedule(isText ? 450 : 0));
    if (el instanceof HTMLInputElement && el.type === "range") {
      el.addEventListener("input", () => {
        const out = document.querySelector<HTMLOutputElement>(`output[data-for="${el.dataset.path}"]`);
        if (out) out.textContent = `${Math.round(Number(el.value) * 100)}%`;
        schedule(120);
      });
    }
    if (isText) el.addEventListener("blur", () => fill(current));
  }

  $<HTMLButtonElement>("reset").addEventListener("click", async () => {
    if (!window.confirm("Voltar todas as configurações para o padrão?")) return;
    fill(await resetConfig());
    status.textContent = "Padrões restaurados.";
  });
  $<HTMLButtonElement>("open-dir").addEventListener("click", () => {
    openConfigDir().catch((e) => (status.textContent = `Não foi possível abrir: ${String(e)}`));
  });
  $<HTMLButtonElement>("quiet").addEventListener("click", async (e) => {
    const on = (e.currentTarget as HTMLButtonElement).dataset.on === "1";
    showToday(await setQuietUntil(on ? null : Date.now() + 60 * 60_000));
  });

  // Boas-vindas: só na primeira vez.
  $<HTMLElement>("welcome").hidden = boot.config.sistema.onboardingFeito;
  $<HTMLButtonElement>("welcome-ok").addEventListener("click", async () => {
    fill(await saveConfig({ ...current, sistema: { ...current.sistema, onboardingFeito: true } }));
    $<HTMLElement>("welcome").hidden = true;
  });
  $<HTMLButtonElement>("perm-ax-open").addEventListener("click", () => void openAccessibilitySettings());

  // Chave da IA: vai direto para o cofre do sistema (o campo é limpo em seguida).
  const keyInput = $<HTMLInputElement>("ai-key");
  const showKey = async () => {
    const has = await aiKeyStatus().catch(() => false);
    const pill = $<HTMLSpanElement>("ai-key-status");
    pill.textContent = has ? "chave guardada" : "sem chave";
    pill.className = `pill ${has ? "ok" : "no"}`;
  };
  $<HTMLButtonElement>("ai-key-save").addEventListener("click", async () => {
    try {
      await aiKeySave(keyInput.value);
      keyInput.value = "";
      status.textContent = "Chave guardada no cofre do sistema.";
    } catch (e) {
      status.textContent = String(e);
    }
    await showKey();
  });
  $<HTMLButtonElement>("ai-key-delete").addEventListener("click", async () => {
    if (!window.confirm("Apagar a chave da IA do cofre do sistema?")) return;
    try {
      await aiKeyDelete();
      status.textContent = "Chave apagada.";
    } catch (e) {
      status.textContent = String(e);
    }
    await showKey();
  });
  await showKey();
  await showPermissions();
  // A pessoa pode liberar nos Ajustes com esta janela aberta: confere de vez em quando.
  window.setInterval(() => void showPermissions().catch(() => {}), 3000);

  showToday(await getStats(dayKey(new Date())));
  await onStatsChanged(showToday);
  await onConfigChanged((c) => {
    fill(c);
    void getStats(dayKey(new Date())).then(showToday);
  });
}

start().catch((e) => {
  status.textContent = `Erro ao carregar: ${String(e)}`;
});
