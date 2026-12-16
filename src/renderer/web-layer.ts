// Desenha o fio de teia na janela do monitor (SVG do tamanho da janela, sem receber clique).
// A teia pode atravessar monitores: cada janela desenha a parte que cai nela.
//
// Visual: fio claro com leve brilho; frouxo ele ondula (curva com "barriga"), esticado
// fica quase reto e vibra. Puxando, aparecem dois fios secundários mais finos.

import { toLocalCss } from "../config/coords";
import type { MonitorV } from "../config/types";
import type { PetFrame } from "./frame";

const NS = "http://www.w3.org/2000/svg";

export class WebLayer {
  private svg: SVGSVGElement;
  private main: SVGPathElement;
  private glow: SVGPathElement;
  private extra: SVGPathElement[];
  private visible = false;

  constructor(parent: HTMLElement) {
    this.svg = document.createElementNS(NS, "svg");
    this.svg.classList.add("web-layer");
    this.glow = this.path("web-glow");
    this.extra = [this.path("web-strand"), this.path("web-strand")];
    this.main = this.path("web-main");
    this.svg.style.display = "none";
    parent.append(this.svg);
  }

  private path(cls: string): SVGPathElement {
    const p = document.createElementNS(NS, "path");
    p.classList.add(cls);
    this.svg.append(p);
    return p;
  }

  draw(f: PetFrame, m: MonitorV): void {
    const w = f.web;
    if (!w) {
      if (this.visible) {
        this.svg.style.display = "none";
        this.visible = false;
      }
      return;
    }
    if (!this.visible) {
      this.svg.style.display = "block";
      this.visible = true;
    }
    const a = toLocalCss(m, w.from);
    const b = toLocalCss(m, w.to);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // Perpendicular (aponta "para baixo" na maior parte dos casos: a barriga cai).
    let nx = -dy / len;
    let ny = dx / len;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const time = f.seq / 30;
    const slack = len * 0.08 * (1 - w.tension);
    const wobble = Math.sin(time * (w.pulling ? 40 : 9)) * (w.pulling ? 1.2 : 3) * (0.3 + (1 - w.tension));
    const sag = slack + wobble;
    const cx = (a.x + b.x) / 2 + nx * sag;
    const cy = (a.y + b.y) / 2 + ny * sag;
    const d = `M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${cx.toFixed(1)},${cy.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`;
    this.main.setAttribute("d", d);
    this.glow.setAttribute("d", d);

    // Fios secundários: saem da mão um pouco abertos e se juntam na ponta.
    this.extra.forEach((p, i) => {
      if (!w.pulling) {
        p.setAttribute("d", "");
        return;
      }
      const s = i === 0 ? 1 : -1;
      const off = 5 * m.cssPerV;
      const sx = a.x + nx * off * s;
      const sy = a.y + ny * off * s;
      const qx = (sx + b.x) / 2 + nx * (off * 0.6 * s + wobble * 0.5);
      const qy = (sy + b.y) / 2 + ny * (off * 0.6 * s + wobble * 0.5);
      p.setAttribute("d", `M${sx.toFixed(1)},${sy.toFixed(1)} Q${qx.toFixed(1)},${qy.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}`);
    });
  }
}
