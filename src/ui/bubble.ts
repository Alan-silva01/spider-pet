// Balão de diálogo ao lado da cabeça do personagem.
//
// A janela deixa o clique atravessar. Quando o balão aparece, este módulo informa
// ao Rust o retângulo dele (em v): só ali a janela passa a aceitar clique
// (ver src-tauri/src/cursor.rs). Quando o balão some, a área é removida.

import { setHitRegions } from "../bridge";
import { fromLocalCss, toLocalCss } from "../config/coords";
import type { MonitorV, RectV } from "../config/types";
import type { BubbleData, PetFrame } from "../renderer/frame";

const MARGIN = 8;
const HIT_PADDING = 6;

export class BubbleView {
  private el: HTMLDivElement | null = null;
  private textEl: HTMLParagraphElement | null = null;
  private key = "";
  private text = "";
  private pos = { left: NaN, top: NaN, side: "" };
  private hit: RectV | null = null;

  private targetSent = { key: "", x: NaN, y: NaN };

  constructor(
    private readonly parent: HTMLElement,
    private readonly onAnswer: (key: string, button: string) => void,
    /** Centro do botão "Sim" em v (alvo da teia, marco 4). */
    private readonly onTarget: (key: string, p: { x: number; y: number }) => void = () => {},
  ) {}

  update(f: PetFrame, m: MonitorV): void {
    const b = f.bubble;
    const hCss = f.heightV * m.cssPerV;
    const head = toLocalCss(m, { x: f.x, y: f.y - f.heightV * 0.92 });
    // A cabeça está nesta tela? Se não, quem mostra o balão é a janela do outro monitor.
    const here = head.x >= 0 && head.x < window.innerWidth && head.y >= 0 && head.y < window.innerHeight;
    if (!b || !here) {
      this.hide();
      return;
    }
    if (b.key !== this.key) this.build(b);
    if (b.text !== this.text && this.textEl) {
      this.text = b.text;
      this.textEl.textContent = b.text; // textContent: nada de HTML vindo da config
    }
    this.place(head, hCss, m);
  }

  hide(): void {
    if (!this.el) return;
    this.el.remove();
    this.el = null;
    this.textEl = null;
    this.key = "";
    this.text = "";
    this.pos = { left: NaN, top: NaN, side: "" };
    this.setHit(null);
  }

  private build(b: BubbleData): void {
    this.hide();
    const el = document.createElement("div");
    el.className = "bubble";
    el.setAttribute("role", "dialog");
    const p = document.createElement("p");
    p.textContent = b.text;
    const row = document.createElement("div");
    row.className = "bubble-buttons";
    for (const btn of b.buttons) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = btn.label;
      button.dataset.id = btn.id;
      if (btn.primary) button.classList.add("primary");
      button.addEventListener("click", () => {
        // Evita clique duplo enquanto a resposta vai e volta.
        row.querySelectorAll("button").forEach((x) => (x.disabled = true));
        el.classList.add("answered");
        this.onAnswer(b.key, btn.id);
      });
      row.append(button);
    }
    el.append(p, row);
    this.parent.append(el);
    this.el = el;
    this.textEl = p;
    this.key = b.key;
    this.text = b.text;
  }

  /** Ao lado da cabeça, do lado que couber; nunca sai da tela. */
  private place(head: { x: number; y: number }, hCss: number, m: MonitorV): void {
    const el = this.el!;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const gap = hCss * 0.2;
    let side = "right";
    let left = head.x + gap;
    if (left + w > window.innerWidth - MARGIN) {
      side = "left";
      left = head.x - gap - w;
    }
    left = Math.max(MARGIN, Math.min(left, window.innerWidth - w - MARGIN));
    const top = Math.max(MARGIN, Math.min(head.y - h * 0.75, window.innerHeight - h - MARGIN));

    if (Math.abs(left - this.pos.left) < 0.5 && Math.abs(top - this.pos.top) < 0.5 && side === this.pos.side) return;
    this.pos = { left, top, side };
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    el.dataset.side = side;

    const a = fromLocalCss(m, { x: left - HIT_PADDING, y: top - HIT_PADDING });
    const z = fromLocalCss(m, { x: left + w + HIT_PADDING, y: top + h + HIT_PADDING });
    this.setHit({ x: a.x, y: a.y, width: z.x - a.x, height: z.y - a.y });

    // Onde fica o botão "Sim". Medido pelo layout (offsets), não por getBoundingClientRect:
    // o balão entra com uma animação de escala (85% → 100%), e medir no meio dela
    // deixava o alvo do cursor fora do botão.
    const sim = el.querySelector<HTMLButtonElement>('button[data-id="sim"]');
    const off = sim ? offsetWithin(sim, el) : null;
    if (sim && off) {
      const c = fromLocalCss(m, {
        x: Math.round(left) + off.x + sim.offsetWidth / 2,
        y: Math.round(top) + off.y + sim.offsetHeight / 2,
      });
      const t = this.targetSent;
      if (t.key !== this.key || Math.abs(t.x - c.x) > 1 || Math.abs(t.y - c.y) > 1) {
        this.targetSent = { key: this.key, x: c.x, y: c.y };
        this.onTarget(this.key, c);
      }
    }
  }

  private setHit(r: RectV | null): void {
    const same =
      r && this.hit && Math.abs(r.x - this.hit.x) < 1 && Math.abs(r.y - this.hit.y) < 1 &&
      Math.abs(r.width - this.hit.width) < 1 && Math.abs(r.height - this.hit.height) < 1;
    if (same || (!r && !this.hit)) return;
    this.hit = r;
    void setHitRegions(r ? [r] : []).catch(() => {});
  }
}

/** Posição de `child` dentro de `ancestor`, sem transformações (escala, animação). */
export function offsetWithin(child: HTMLElement, ancestor: HTMLElement): { x: number; y: number } | null {
  let x = 0;
  let y = 0;
  let n: HTMLElement | null = child;
  while (n && n !== ancestor) {
    x += n.offsetLeft;
    y += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
  }
  return n === ancestor ? { x: x + ancestor.clientLeft, y: y + ancestor.clientTop } : null;
}
