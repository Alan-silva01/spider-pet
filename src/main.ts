// Janela do personagem (uma por monitor).
// Marco 1: carrega config e layout, reage a mudanças ao vivo e mostra a depuração.
// O personagem 3D entra no marco 2 (src/renderer, src/character).

import "./ui/pet.css";
import { getBootstrap, onConfigChanged, onLayoutChanged, onPaused, onTrayAction } from "./bridge";
import type { Config, Layout, MonitorV } from "./config/types";
import { DebugOverlay } from "./ui/debug-overlay";

interface PetState {
  monitorId: number;
  layout: Layout;
  config: Config;
  paused: boolean;
  platform: string;
}

async function start(): Promise<void> {
  const boot = await getBootstrap();
  if (boot.monitorId === null) return; // não é uma janela de personagem

  const state: PetState = {
    monitorId: boot.monitorId,
    layout: boot.layout,
    config: boot.config,
    paused: boot.paused,
    platform: boot.platform,
  };

  const stage = document.getElementById("stage")!;
  const debug = new DebugOverlay(stage);
  const monitor = (): MonitorV | undefined => state.layout.monitors.find((m) => m.id === state.monitorId);
  const redraw = () => debug.render(state.config.debug, state.layout, monitor(), state.platform);

  redraw();
  window.addEventListener("resize", redraw);

  await onConfigChanged((c) => {
    state.config = c;
    redraw();
  });
  await onLayoutChanged((l) => {
    state.layout = l;
    redraw();
  });
  await onPaused((p) => {
    state.paused = p;
  });
  await onTrayAction((a) => {
    // Marcos 2 e 3 ligam estas ações ao personagem e ao contador de copos.
    console.info(`[spider-pet] ação da bandeja: ${a}`);
  });
}

start().catch((e) => console.error("[spider-pet] falha ao iniciar a janela", e));
