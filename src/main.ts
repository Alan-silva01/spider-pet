// Janela do personagem (uma por monitor).
//
// - Todas as janelas DESENHAM: recebem o evento `pet-frame` e desenham a parte do
//   personagem que cai no seu monitor (PetRenderer).
// - Só a janela principal (pet-0) SIMULA: física, comportamento e animação
//   (PetController). Ela desenha direto e envia quadros às outras janelas só
//   quando o personagem está no monitor delas.

import "./ui/pet.css";
import { forwardErrors, frontendLog, getBootstrap, onConfigChanged, onFrame, onLayoutChanged, onPaused, onTrayAction } from "./bridge";
import { PetController } from "./character/controller";
import type { Config, Layout, MonitorV } from "./config/types";
import type { PetFrame } from "./renderer/frame";
import { PetRenderer } from "./renderer/pet-renderer";
import { DebugOverlay } from "./ui/debug-overlay";

interface PetState {
  monitorId: number;
  layout: Layout;
  config: Config;
  platform: string;
}

forwardErrors();

async function start(): Promise<void> {
  const boot = await getBootstrap();
  if (boot.monitorId === null) return; // não é uma janela de personagem

  const state: PetState = {
    monitorId: boot.monitorId,
    layout: boot.layout,
    config: boot.config,
    platform: boot.platform,
  };
  const monitor = (): MonitorV | undefined => state.layout.monitors.find((m) => m.id === state.monitorId);

  const stage = document.getElementById("stage")!;
  const debug = new DebugOverlay(stage);
  const redrawDebug = () => debug.render(state.config.debug, state.layout, monitor(), state.platform);
  redrawDebug();
  window.addEventListener("resize", redrawDebug);

  const m0 = monitor();
  if (!m0) return;
  const renderer = new PetRenderer(stage, m0, state.config.desempenho.qualidade);

  // FPS real de quadros recebidos (só para a depuração).
  let frames = 0;
  let fps = 0;
  let fpsT = performance.now();
  let firstDraw = true;
  const onPetFrame = (f: PetFrame) => {
    renderer.draw(f);
    if (firstDraw) {
      firstDraw = false;
      void frontendLog("info", `primeiro quadro recebido (estado ${f.anim})`);
    }
    frames++;
    const now = performance.now();
    if (now - fpsT >= 1000) {
      fps = (frames * 1000) / (now - fpsT);
      frames = 0;
      fpsT = now;
    }
    if (state.config.debug) {
      debug.live(
        `estado: ${f.anim}${f.sleeping ? " (dormindo)" : ""}\n` +
          `pé (v): ${f.x.toFixed(0)}, ${f.y.toFixed(0)} · até o chão: ${f.floorDist > 1e5 ? "∞" : f.floorDist.toFixed(0)}\n` +
          `quadros/s recebidos: ${fps.toFixed(1)}`,
      );
    }
  };
  await onFrame(onPetFrame);

  // Só a janela principal simula.
  const controller = state.monitorId === 0 ? new PetController(state.layout, state.config, onPetFrame) : null;
  if (controller && !boot.paused) controller.start();

  await onConfigChanged((c) => {
    state.config = c;
    redrawDebug();
    if (!c.debug) debug.live(null);
    renderer.setQuality(c.desempenho.qualidade);
    controller?.setConfig(c);
  });
  await onLayoutChanged((l) => {
    state.layout = l;
    redrawDebug();
    const m = monitor();
    if (m) renderer.setMonitor(m);
    controller?.setLayout(l);
  });
  await onPaused((p) => {
    if (!controller) return;
    if (p) controller.stop();
    else controller.start();
  });
  await onTrayAction((a) => {
    if (a === "sleep-toggle") controller?.toggleSleep();
    // "drink-now" e "summary": marco 3.
  });
}

start().catch((e) => void frontendLog("error", `falha ao iniciar a janela: ${String(e)}`));
