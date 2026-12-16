// Janelinha "Conversar com o Teia" (IA opcional). A resposta aparece aqui e no balão dele.

import "./ui/settings.css";
import { askAi } from "./ai";
import { getBootstrap, onConfigChanged } from "./bridge";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const log = $<HTMLOListElement>("log");
const form = $<HTMLFormElement>("form");
const input = $<HTMLInputElement>("text");
const send = $<HTMLButtonElement>("send");

function add(who: "voce" | "teia" | "erro", text: string): void {
  const li = document.createElement("li");
  li.className = who;
  li.textContent = text; // texto puro (nunca HTML)
  log.append(li);
  li.scrollIntoView({ block: "end" });
}

function showOff(on: boolean): void {
  $<HTMLParagraphElement>("off").hidden = on;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || send.disabled) return;
  add("voce", text);
  input.value = "";
  send.disabled = true;
  send.textContent = "Pensando…";
  try {
    add("teia", await askAi("conversa", text));
  } catch (err) {
    add("erro", String(err));
  } finally {
    send.disabled = false;
    send.textContent = "Enviar";
    input.focus();
  }
});

void getBootstrap().then((b) => showOff(b.config.ia.ativa));
void onConfigChanged((c) => showOff(c.ia.ativa));
input.focus();
