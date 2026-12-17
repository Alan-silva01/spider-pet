// Janela do personagem (uma por monitor).
//
// - Todas as janelas DESENHAM: recebem o evento `pet-frame` e desenham a parte do
//   personagem que cai no seu monitor (PetRenderer). No macOS quem desenha o boneco é
//   o Rust (NativePet manda os quadros); o WebView fica só com balão, teia e "Zzz".
// - Só a janela principal (pet-0) SIMULA: física, comportamento e animação
//   (PetController). Ela desenha direto e envia quadros às outras janelas só
//   quando o personagem está no monitor delas.

import { askAi, onAiSay } from "./ai";
import "./ui/pet.css";
import {
  forwardErrors, frontendLog, getBootstrap, getStats, onBubbleAnswer, onBubbleTarget, onConfigChanged, onCursorPull, onFrame,
  onLayoutChanged, onNativeRenderOff, onOsWindows, onPaused, onStatsChanged, onTrayAction, sendBubbleAnswer, sendBubbleTarget,
} from "./bridge";
import { PetController } from "./character/controller";
import { ReminderDirector } from "./reminders/director";
import { dayKey } from "./reminders/scheduler";
import { BubbleView } from "./ui/bubble";
import { WebLayer } from "./renderer/web-layer";
import type { Config, Layout, MonitorV } from "./config/types";
import type { PetFrame } from "./renderer/frame";
import { NativePet } from "./renderer/native-pet";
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
  const isMain = state.monitorId === 0;
  // macOS: o Rust desenha o Teia (placa de vídeo); só a principal manda os quadros.
  renderer.setNative(boot.nativeRender);
  let nativePet = boot.nativeRender && isMain ? new NativePet(state.config.desempenho.qualidade) : null;
  await onNativeRenderOff(() => {
    renderer.setNative(false);
    nativePet?.dispose();
    nativePet = null;
  });
  let director: ReminderDirector | null = null;
  // Clique num botão do balão: na principal vai direto; nas outras, vira evento para a principal.
  const bubble = new BubbleView(
    stage,
    (key, button) => {
      if (isMain) director?.answer(key, button);
      else void sendBubbleAnswer({ key, button });
    },
    (key, p) => {
      if (isMain) director?.setPullTarget(key, p);
      else void sendBubbleTarget({ key, ...p });
    },
  );
  const webLayer = new WebLayer(stage);

  // FPS real de quadros recebidos (só para a depuração).
  let frames = 0;
  let fps = 0;
  let fpsT = performance.now();
  let firstDraw = true;
  const onPetFrame = (f: PetFrame) => {
    nativePet?.draw(f);
    renderer.draw(f);
    const m = monitor();
    if (m) {
      webLayer.draw(f, m);
      bubble.update(f, m);
    }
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
  const controller = isMain ? new PetController(state.layout, state.config, onPetFrame) : null;
  if (controller) {
    // Lembretes: só a janela principal decide. Começa com o contador salvo (sobrevive a reinícios).
    const stats = await getStats(dayKey(new Date())).catch(() => ({ dias: {}, agenda: {}, diarios: {}, silencioAte: null }));
    director = new ReminderDirector(controller, state.config, stats);
    controller.setDirector(director);
    await onBubbleAnswer((a) => director?.answer(a.key, a.button));
    await onBubbleTarget((t) => director?.setPullTarget(t.key, { x: t.x, y: t.y }));
    await onCursorPull((r) => {
      void frontendLog("info", `puxada: ${r.status}${r.reason ? ` (${r.reason})` : ""}`);
      controller.onPullResult(r);
    });
    await onStatsChanged((s) => director?.setStats(s));
    // IA opcional: respostas da janelinha de conversa e comentário depois de beber.
    await onAiSay((text) => director?.say(text));
    director.setAiComment(() => askAi("comentario").catch(() => null));
    controller.onPlatforms = (p) => debug.platforms(state.config.debug ? p : null, monitor());
    // Janelas abertas (só posição e tamanho) → plataformas, paredes e tela cheia.
    await onOsWindows((snap) => controller.setOsWindows(snap));
    if (!boot.paused) controller.start();
  }

  await onConfigChanged((c) => {
    state.config = c;
    redrawDebug();
    if (!c.debug) debug.live(null);
    renderer.setQuality(c.desempenho.qualidade);
    nativePet?.setQuality(c.desempenho.qualidade);
    controller?.setConfig(c);
    director?.setConfig(c);
    // A meta de copos pode ter mudado: atualiza a bandeja.
    if (isMain) void getStats(dayKey(new Date())).catch(() => {});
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
    else if (a === "drink-now") director?.drinkNow();
    else if (a === "remind-water") director?.remindNow("agua");
    else if (a === "summary") director?.summary();
    else if (a === "dance") controller?.dance();
  });
}

start().catch((e) => void frontendLog("error", `falha ao iniciar a janela: ${String(e)}`));
