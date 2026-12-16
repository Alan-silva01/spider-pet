// Modo depuração (config.debug): moldura no monitor, linha do "chão" e um
// quadro com os números do espaço virtual. Ajuda a testar o marco 1 com os olhos.

import { toLocalCss } from "../config/coords";
import type { Layout, MonitorV } from "../config/types";

export class DebugOverlay {
  private root: HTMLDivElement | null = null;
  private liveBox: HTMLDivElement | null = null;
  private platBox: HTMLDivElement | null = null;

  constructor(private readonly parent: HTMLElement) {}

  /** Linha ao vivo (estado, posição, FPS). `null` esconde. */
  live(text: string | null): void {
    if (text === null) {
      this.liveBox?.remove();
      this.liveBox = null;
      return;
    }
    if (!this.liveBox) {
      this.liveBox = document.createElement("div");
      this.liveBox.className = "debug-live";
      this.parent.append(this.liveBox);
    }
    this.liveBox.textContent = text;
  }

  /** Topos de janelas onde ele pode ficar (marco 6), em verde. `null` esconde. */
  platforms(list: { x1: number; x2: number; y: number }[] | null, monitor: MonitorV | undefined): void {
    this.platBox?.remove();
    this.platBox = null;
    if (!list || !monitor) return;
    const box = document.createElement("div");
    for (const p of list) {
      const a = toLocalCss(monitor, { x: p.x1, y: p.y });
      const b = toLocalCss(monitor, { x: p.x2, y: p.y });
      const el = document.createElement("div");
      el.className = "debug-platform";
      el.style.left = `${a.x}px`;
      el.style.top = `${a.y - 1}px`;
      el.style.width = `${b.x - a.x}px`;
      box.append(el);
    }
    this.parent.append(box);
    this.platBox = box;
  }

  render(enabled: boolean, layout: Layout, monitor: MonitorV | undefined, platform: string): void {
    this.root?.remove();
    this.root = null;
    if (!enabled || !monitor) return;

    const root = document.createElement("div");
    const frame = document.createElement("div");
    frame.className = "debug-frame";

    // O chão fica no fim da área útil (acima da barra de tarefas / Dock).
    const floor = document.createElement("div");
    floor.className = "debug-floor";
    const floorY = toLocalCss(monitor, { x: monitor.workArea.x, y: monitor.workArea.y + monitor.workArea.height }).y;
    floor.style.top = `${floorY}px`;

    const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
    const b = monitor.bounds;
    const badge = document.createElement("div");
    badge.className = "debug-badge";
    badge.textContent = [
      `Spider-Pet · depuração (${platform})`,
      `monitor ${monitor.id + 1} de ${layout.monitors.length}${monitor.isPrimary ? " (principal)" : ""}: ${monitor.name}`,
      `escala ${fmt(monitor.scale)} · 1 v = ${fmt(monitor.cssPerV)} px CSS`,
      `limites v: x ${fmt(b.x)}, y ${fmt(b.y)}, ${fmt(b.width)} × ${fmt(b.height)}`,
      `janela CSS: ${window.innerWidth} × ${window.innerHeight}`,
      `área virtual total: ${fmt(layout.union.width)} × ${fmt(layout.union.height)} v`,
      `o clique deve atravessar esta janela`,
    ].join("\n");

    root.append(frame, floor, badge);
    this.parent.append(root);
    this.root = root;
  }
}
