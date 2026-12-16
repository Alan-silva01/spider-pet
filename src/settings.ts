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
  escala: $<HTMLInputElement>("personagem-escala"),
  dormirApos: $<HTMLInputElement>("dormir-apos"),
};
const escalaValor = $<HTMLOutputElement>("escala-valor");
const status = $<HTMLSpanElement>("status");

let current: Config;
let timer: number | undefined;

function fill(c: Config): void {
  current = c;
  // Não sobrescreve o campo que a pessoa está editando.
  if (document.activeElement !== fields.usuarioNome) fields.usuarioNome.value = c.usuario.nome;
  if (document.activeElement !== fields.personagemNome) fields.personagemNome.value = c.personagem.nome;
  fields.debug.checked = c.debug;
  fields.escala.value = String(c.personagem.escala);
  escalaValor.textContent = `${Math.round(c.personagem.escala * 100)}%`;
  if (document.activeElement !== fields.dormirApos) fields.dormirApos.value = String(c.personagem.dormirAposMin);
}

function collect(): Config {
  return {
    ...current,
    usuario: { ...current.usuario, nome: fields.usuarioNome.value },
    personagem: {
      ...current.personagem,
      nome: fields.personagemNome.value,
      escala: Number(fields.escala.value),
      dormirAposMin: Math.round(Number(fields.dormirApos.value) || current.personagem.dormirAposMin),
    },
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
  fields.escala.addEventListener("input", () => {
    escalaValor.textContent = `${Math.round(Number(fields.escala.value) * 100)}%`;
    schedule(120);
  });
  fields.dormirApos.addEventListener("input", () => schedule(500));
  fields.dormirApos.addEventListener("blur", () => fill(current));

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
