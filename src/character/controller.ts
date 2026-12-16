// Controlador do personagem. Roda SÓ na janela principal (pet-0).
//
// A cada quadro:
//   1. avança a física em passos fixos de 1/120 s (Simulation + stepBody);
//   2. o comportamento escolhe a velocidade desejada;
//   3. o animador gera a pose;
//   4. desenha direto na própria janela e envia o `PetFrame` SÓ para as janelas
//      dos monitores onde o personagem aparece (mais um quadro ao sair, para elas
//      esconderem). Com um monitor só, não há nenhuma troca de mensagens.
//
// Como existe uma única simulação, o personagem tem uma única posição no espaço
// virtual e as janelas nunca discordam sobre onde ele está.

import {
  cancelPull, cursorPositionV, emitFrameTo, frontendLog, pullBlockedReason, pullCursor, type PointV, type PullResult,
  setSleepingLabel, userIdleSeconds,
} from "../bridge";
import { rectsIntersect } from "../config/coords";
import type { Config, Layout } from "../config/types";
import { type Body, type BodyParams, defaultParams, Simulation, stepBody } from "../physics/body";
import { World } from "../physics/world";
import { BOX, BOX_H, BOX_W, type PetFrame } from "../renderer/frame";
import type { PetHooks, ReminderDirector, ScriptStep } from "../reminders/director";
import { Animator } from "./animator";
import { Behavior } from "./behavior";
import type { Aim } from "./pose";
import { planSwing, SwingAction } from "./swing";
import { chooseSwingTarget } from "./targets";
import { WebAction, type WebOutcome } from "./web";

const BASE_HEIGHT_V = 160;
const IDLE_CHECK_MS = 5000;
/** Depois de adormecer, continua em FPS cheio por este tempo para a transição ficar suave. */
const SLEEP_SETTLE_S = 1.2;
const REMINDER_CHECK_MS = 1000;

type SleepReason = "idle" | "tray" | null;

export class PetController implements PetHooks {
  private world: World;
  private body: Body;
  private params: BodyParams;
  private sim = new Simulation();
  private anim = new Animator();
  private behavior = new Behavior();
  private facing = 0.35;
  private landImpact = 0;
  private seq = 0;
  private sleepReason: SleepReason = null;
  private sleepTime = 0;
  private running = false;
  private timer: number | undefined;
  private idleTimer: number | undefined;
  private lastTick = 0;
  /** Monitores (≠ 0) que receberam o último quadro. */
  private remoteVisible = new Set<number>();
  private reminderTimer: number | undefined;
  private director: ReminderDirector | null = null;
  /** Em interação (lembrete/reação): não passeia, fica de frente. */
  private interacting = false;
  private script: ScriptStep[] = [];
  private scriptTime = 0;
  private lastIdle = 0;
  private web: WebAction | null = null;
  /** Balanço na teia em andamento (marco 5). */
  private swing: SwingAction | null = null;
  private webDone: ((o: WebOutcome) => void) | null = null;
  private cursorInFlight = false;

  constructor(
    layout: Layout,
    private config: Config,
    /** Desenha na janela principal (pet-0), sem passar pelo Rust. */
    private readonly drawLocal: (f: PetFrame) => void,
  ) {
    this.world = new World(layout);
    this.params = defaultParams(this.heightV, config.fisica.gravidade);
    // Entrada: cai do alto do monitor principal e pousa agachado.
    const spawn = this.world.spawnPoint();
    const top = layout.monitors.find((m) => m.isPrimary)?.workArea.y ?? spawn.y - 600;
    this.body = { x: spawn.x, y: top + this.heightV * 1.3, vx: 0, vy: 0, grounded: false, dir: -1 };
    this.anim.request("fall", true);
  }

  private get heightV(): number {
    return BASE_HEIGHT_V * this.config.personagem.escala;
  }

  get sleeping(): boolean {
    return this.sleepReason !== null;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTick = performance.now();
    this.schedule(0);
    this.idleTimer = window.setInterval(() => void this.checkIdle(), IDLE_CHECK_MS);
    // Lembretes têm o próprio relógio: funcionam mesmo com o laço em 0 fps (dormindo).
    this.reminderTimer = window.setInterval(() => this.director?.tick(), REMINDER_CHECK_MS);
  }

  stop(): void {
    this.running = false;
    window.clearTimeout(this.timer);
    window.clearInterval(this.idleTimer);
    window.clearInterval(this.reminderTimer);
  }

  setDirector(d: ReminderDirector): void {
    this.director = d;
  }

  // ---------------------------------------------------------------- PetHooks

  canInterrupt(): boolean {
    return this.running && this.body.grounded && this.anim.state !== "land" && !this.interacting && !this.swing;
  }

  beginInteraction(): void {
    if (this.sleeping) this.wake();
    this.interacting = true;
    this.script = [];
    this.wakeLoop();
  }

  play(steps: ScriptStep[]): void {
    // Uma reação nova interrompe a teia (ex.: você clicou "Sim" no meio da puxada).
    if (this.web && this.web.phase !== "release" && this.web.phase !== "over") {
      if (this.web.mode === "pull" && this.web.phase === "hold") void cancelPull().catch(() => {});
      this.web.abort();
    }
    this.interacting = true;
    this.script = [...steps];
    this.scriptTime = 0;
    if (this.script[0]) this.anim.request(this.script[0].anim, true);
    this.wakeLoop();
  }

  endInteraction(): void {
    this.interacting = false;
    this.script = [];
    this.behavior.rest(1);
  }

  userIdleSeconds(): number {
    return this.lastIdle;
  }

  /**
   * Lança a teia no cursor e puxa o ponteiro até `target` (o botão "Sim").
   * Se não puder puxar, a teia só aponta para perto do botão. Nunca clica.
   */
  async webPull(target: PointV): Promise<WebOutcome | "skipped"> {
    if (this.web || !this.body.grounded) return "skipped";
    const [cursor, blocked] = await Promise.all([
      cursorPositionV().catch(() => null),
      pullBlockedReason().catch((e) => String(e)),
    ]);
    // O cursor já está no botão: nada a fazer.
    if (cursor && Math.hypot(cursor.x - target.x, cursor.y - target.y) < 30) return "skipped";
    const mode = cursor && !blocked ? "pull" : "point";
    if (blocked) void frontendLog("info", `teia só aponta: ${blocked}`);
    this.web = new WebAction(mode, target, cursor ?? target);
    this.anim.request("web_shoot", true);
    this.wakeLoop();
    return new Promise((resolve) => (this.webDone = resolve));
  }

  /** Resultado da puxada (evento `cursor-pull` do Rust). */
  onPullResult(r: PullResult): void {
    this.web?.pullFinished(r.status);
  }

  /** Começa um balanço para um destino escolhido pela "IA de movimento". */
  private startSwing(): void {
    const target = chooseSwingTarget(this.world, this.body, this.heightV);
    const plan = target === null ? null : planSwing(this.world, this.body, this.heightV, target);
    if (!plan) {
      // Sem balanço possível daqui (tela baixa, destino perto): faz outra coisa.
      this.behavior.rest(0.3);
      return;
    }
    this.body.dir = plan.targetX > this.body.x ? 1 : -1;
    this.swing = new SwingAction(plan, this.body, this.heightV, this.config.fisica.gravidade);
    void frontendLog("info", `balanço: de x=${this.body.x.toFixed(0)} para x=${plan.targetX.toFixed(0)}`);
    this.anim.request("web_shoot", true);
  }

  /** Atualiza a teia a cada quadro; devolve a mira do braço. */
  private updateWeb(dt: number): { aim?: Aim; line: PetFrame["web"] } {
    const w = this.web;
    if (!w) return { line: null };
    // Lê o cursor real sem travar o quadro (uma leitura por vez).
    if (w.mode === "pull" && w.phase !== "release" && !this.cursorInFlight) {
      this.cursorInFlight = true;
      void cursorPositionV()
        .then((p) => {
          if (p && this.web === w) w.cursor = p;
        })
        .catch(() => {})
        .finally(() => (this.cursorInFlight = false));
    }
    w.update(dt);
    if (w.wantsPullStart) {
      w.wantsPullStart = false;
      const dist = Math.hypot(w.cursor.x - w.target.x, w.cursor.y - w.target.y);
      const ms = Math.round(Math.min(1200, Math.max(600, 500 + dist * 0.6)));
      pullCursor(w.target, ms).catch((e) => {
        void frontendLog("info", `puxada recusada: ${String(e)}`);
        if (this.web === w) w.fallbackToPoint();
      });
    }
    this.anim.request(w.anim, w.anim !== "idle");
    const g = w.geometry(this.body.x, this.body.y, this.heightV);
    if (w.phase === "over") {
      const outcome = w.outcome ?? "done";
      this.web = null;
      this.webDone?.(outcome);
      this.webDone = null;
      return { line: null };
    }
    return { aim: g.aim, line: g.line };
  }

  /** Avança a sequência de animações da reação. */
  private advanceScript(dt: number): void {
    if (this.script.length === 0) return;
    this.scriptTime += dt;
    if (this.scriptTime < this.script[0].seconds) return;
    this.script.shift();
    this.scriptTime = 0;
    if (this.script[0]) {
      this.anim.request(this.script[0].anim, true);
    } else if (!this.director?.bubble()) {
      // Acabou a reação e não há balão aberto: volta a passear.
      this.endInteraction();
    }
  }

  setLayout(layout: Layout): void {
    this.world = new World(layout);
    // Se o monitor onde ele estava sumiu, cai de novo no principal.
    if (!this.world.isInside(this.body.x, this.body.y)) {
      const spawn = this.world.spawnPoint();
      Object.assign(this.body, { x: spawn.x, y: spawn.y - this.heightV * 2, vx: 0, vy: 0, grounded: false });
      this.anim.request("fall", true);
    }
  }

  setConfig(config: Config): void {
    this.config = config;
    this.params = defaultParams(this.heightV, config.fisica.gravidade);
  }

  /** Bandeja: "Fazer ele dormir" / "Acordar". */
  toggleSleep(): void {
    if (this.sleeping) this.wake();
    else this.sleep("tray");
  }

  private sleep(reason: Exclude<SleepReason, null>): void {
    if (this.sleeping || !this.body.grounded || this.swing) return;
    this.sleepReason = reason;
    this.sleepTime = 0;
    this.anim.request("sleep", true);
    void setSleepingLabel(true).catch(() => {});
  }

  private wake(): void {
    if (!this.sleeping) return;
    this.sleepReason = null;
    this.anim.request("idle", true);
    this.behavior.rest(1.5);
    void setSleepingLabel(false).catch(() => {});
    this.wakeLoop();
  }

  /** Volta o laço ao FPS normal na hora (ele pode estar em 1 fps ou parado). */
  private wakeLoop(): void {
    if (!this.running) return;
    window.clearTimeout(this.timer);
    this.schedule(0);
  }

  /** Dorme depois de N minutos sem mouse/teclado; acorda quando você volta. */
  private async checkIdle(): Promise<void> {
    let idle: number;
    try {
      idle = await userIdleSeconds();
    } catch {
      return;
    }
    this.lastIdle = idle;
    if (this.interacting) return;
    if (!this.sleeping && idle >= this.config.personagem.dormirAposMin * 60) this.sleep("idle");
    else if (this.sleepReason === "idle" && idle < 3) this.wake();
  }

  private schedule(delayMs: number): void {
    if (!this.running) return;
    this.timer = window.setTimeout(() => this.tick(), delayMs);
  }

  private currentFps(): number {
    const d = this.config.desempenho;
    if (this.sleeping && this.sleepTime > SLEEP_SETTLE_S) return d.fpsDormindo; // 0 = parado
    return d.fpsMax;
  }

  private tick(): void {
    const now = performance.now();
    const dt = (now - this.lastTick) / 1000;
    this.lastTick = now;

    this.sim.advance(dt, (fdt) => this.step(fdt));
    if (this.sleeping) this.sleepTime += dt;
    this.advanceScript(Math.min(dt, 0.25));
    const web = this.updateWeb(Math.min(dt, 0.25));
    const sw = this.swing;

    const pose = this.anim.update(Math.min(dt, 0.25), {
      speedH: Math.abs(this.body.vx) / this.heightV,
      landImpact: this.landImpact,
      aim: sw && sw.phase === "shoot" ? sw.aim(this.body) : web.aim,
      ropeAngle: sw ? sw.angle(this.body) : undefined,
    });
    this.updateFacing(dt);

    const floor = this.world.floorBelow(this.body.x, this.body.y);
    const frame: PetFrame = {
      seq: this.seq++,
      x: this.body.x,
      y: this.body.y,
      heightV: this.heightV,
      facing: this.facing,
      pose,
      floorDist: floor === null ? 1e6 : Math.max(0, floor - this.body.y),
      sleeping: this.sleeping,
      anim: this.anim.state,
      bubble: this.director?.bubble() ?? null,
      props: { cup: this.script[0]?.cup === true },
      web: web.line ?? (sw ? sw.line(this.body) : null),
    };
    this.dispatch(frame);

    const fps = this.currentFps();
    if (fps > 0) this.schedule(1000 / fps);
    // fps 0 dormindo: o laço para; `wake()` religa.
  }

  /** Desenha aqui e manda o quadro só para os monitores que precisam. */
  private dispatch(frame: PetFrame): void {
    this.drawLocal(frame);
    const h = frame.heightV;
    let box = { x: frame.x + BOX.left * h, y: frame.y - BOX.top * h, width: BOX_W * h, height: BOX_H * h };
    if (frame.web) {
      // A teia pode passar por outro monitor: ele também precisa receber o quadro.
      const l = Math.min(box.x, frame.web.to.x);
      const t = Math.min(box.y, frame.web.to.y);
      const r = Math.max(box.x + box.width, frame.web.to.x);
      const b = Math.max(box.y + box.height, frame.web.to.y);
      box = { x: l, y: t, width: r - l, height: b - t };
    }
    for (const m of this.world.layout.monitors) {
      if (m.id === 0) continue;
      const hit = rectsIntersect(box, m.bounds);
      if (hit || this.remoteVisible.has(m.id)) {
        void emitFrameTo(m.id, frame).catch(() => {});
        if (hit) this.remoteVisible.add(m.id);
        else this.remoteVisible.delete(m.id); // último quadro: a janela esconde o canvas
      }
    }
  }

  /** Um passo fixo de física + comportamento + escolha do estado de animação. */
  private step(dt: number): void {
    const b = this.body;
    let targetVx = 0;
    if (!this.swing && !this.sleeping && !this.interacting && this.anim.state !== "land") {
      const action = this.behavior.update(dt);
      if (action.kind === "swing") this.startSwing();
      else targetVx = action.dir * action.speedH * this.heightV;
    }

    const input = this.swing ? this.swing.input(b) : { targetVx };
    const ev = stepBody(b, input, this.world, this.params, dt);
    if (this.swing) {
      this.swing.after(b, ev, dt);
      if (this.swing.done) {
        // Terminou: a teia some quando a ponta voltar (já tratado em `line`) e ele descansa.
        void frontendLog("info", `balanço: pousou em x=${b.x.toFixed(0)} (destino ${this.swing.plan.targetX.toFixed(0)})`);
        this.swing = null;
        this.behavior.rest(1 + Math.random() * 1.5);
      }
    }

    if (ev.blocked && targetVx !== 0 && !this.swing) this.behavior.blocked(targetVx > 0 ? 1 : -1);
    if (ev.leftGround) this.anim.request("fall", true);
    if (ev.landedSpeed !== null) {
      // Intensidade do pouso: 0 (degrau) a 1 (queda de uma tela inteira).
      this.landImpact = Math.min(1, ev.landedSpeed / (this.heightV * 8));
      if (this.landImpact > 0.12) {
        this.anim.request("land", true);
        this.behavior.rest(0.8 + this.landImpact);
      }
    }

    // Estado de animação a partir da física.
    if (this.swing) {
      const want = this.swing.anim;
      if (this.anim.state !== want) this.anim.request(want, true);
    } else if (!b.grounded) {
      if (b.vy > this.heightV * 0.5) this.anim.request("fall");
    } else if (this.sleeping) {
      this.anim.request("sleep");
    } else if (this.web) {
      // A teia controla a animação (updateWeb).
    } else if (this.script[0]) {
      this.anim.request(this.script[0].anim);
    } else if (Math.abs(b.vx) > this.heightV * 0.05) {
      this.anim.request("locomotion");
    } else if (this.anim.state !== "land" || this.anim.stateTime > 0.45) {
      this.anim.request("idle");
    }
  }

  /** Vira o corpo suavemente: de lado andando, três-quartos parado, quase de frente dormindo. */
  private updateFacing(dt: number): void {
    const b = this.body;
    const moving = Math.abs(b.vx) > this.heightV * 0.05;
    // Balançando: de frente (o corpo gira no plano da tela). Em interação: quase de frente.
    const sw = this.swing;
    if (sw && (sw.phase === "swing" || sw.phase === "shoot")) {
      this.facing += (b.dir * 0.12 - this.facing) * (1 - Math.exp(-dt * 10));
      return;
    }
    const target = this.interacting ? b.dir * 0.2 : this.sleeping ? b.dir * 0.5 : moving ? b.dir * 1.25 : b.dir * 0.4;
    this.facing += (target - this.facing) * (1 - Math.exp(-dt * 8));
  }
}
