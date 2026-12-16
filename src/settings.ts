// Janela de configurações (marco 1: campos básicos; marco 3 completa).
// Cada mudança é enviada ao Rust, que valida, grava e avisa todas as janelas.

import "./ui/settings.css";
import { configDirPath, getBootstrap, onConfigChanged, resetConfig, saveConfig, takeStartupWarning } from "./bridge";
import type { Config } from "./config/types";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const fields = {
  usuarioNome: $<HTMLInputElement>("usuario-nome"),
  personagemNome: $<HTMLInputElement>("personagem-nome"),
  debug: $<HTMLInputElement>("debug"),
};
const status = $<HTMLSpanElement>("status");

let current: Config;
let timer: number | undefined;

function fill(c: Config): void {
  current = c;
  // Não sobrescreve o campo que a pessoa está editando.
  if (document.activeElement !== fields.usuarioNome) fields.usuarioNome.value = c.usuario.nome;
  if (document.activeElement !== fields.personagemNome) fields.personagemNome.value = c.personagem.nome;
  fields.debug.checked = c.debug;
}

function collect(): Config {
  return {
    ...current,
    usuario: { ...current.usuario, nome: fields.usuarioNome.value },
    personagem: { ...current.personagem, nome: fields.personagemNome.value },
    debug: fields.debug.checked,
  };
}

async function persist(): Promise<void> {
  try {
    fill(await saveConfig(collect()));
    status.textContent = "Salvo.";
  } catch (e) {
    status.textContent = `Não foi possível salvar: ${String(e)}`;
  }
}

/** Texto: espera a pessoa parar de digitar. Caixa de seleção: salva na hora. */
function schedule(delayMs: number): void {
  window.clearTimeout(timer);
  status.textContent = "Salvando…";
  timer = window.setTimeout(persist, delayMs);
}

async function start(): Promise<void> {
  const boot = await getBootstrap();
  fill(boot.config);
  $<HTMLElement>("config-path").textContent = await configDirPath();

  const warning = await takeStartupWarning();
  if (warning) {
    const box = $<HTMLDivElement>("warning");
    box.textContent = warning;
    box.hidden = false;
  }

  fields.usuarioNome.addEventListener("input", () => schedule(400));
  fields.personagemNome.addEventListener("input", () => schedule(400));
  fields.usuarioNome.addEventListener("blur", () => fill(current));
  fields.personagemNome.addEventListener("blur", () => fill(current));
  fields.debug.addEventListener("change", () => schedule(0));

  $<HTMLButtonElement>("reset").addEventListener("click", async () => {
    if (!window.confirm("Voltar todas as configurações para o padrão?")) return;
    fill(await resetConfig());
    status.textContent = "Padrões restaurados.";
  });

  await onConfigChanged(fill);
}

start().catch((e) => {
  status.textContent = `Erro ao carregar: ${String(e)}`;
});
