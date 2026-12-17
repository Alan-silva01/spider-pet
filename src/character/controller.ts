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
import type { Config, Layout, WindowsSnapshot } from "../config/types";
import { type Body, type BodyParams, defaultParams, Simulation, stepBody } from "../physics/body";
import { type Platform, World } from "../physics/world";
import { BOX, BOX_H, BOX_W, type PetFrame } from "../renderer/frame";
import type { PetHooks, ReminderDirector, ScriptStep } from "../reminders/director";
import { type AnimParams, Animator } from "./animator";
import { Behavior } from "./behavior";
import type { Aim, Pose } from "./pose";
import { ClimbAction } from "./climb";
import { type Maneuver, NO_EVENTS } from "./maneuver";
import { planSwing, SwingAction } from "./swing";
import { chooseSwingTarget, climbCandidates, pickRandom, zipCandidates } from "./targets";
import { planZip, ZipAction } from "./zip";
import { clip } from "./clips";
import { HandProbe } from "./hand-probe";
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
  /** Mede onde as mãos estão, para a teia sair da mão de verdade. */
  private handProbe = new HandProbe();
  /** Balanço na teia em andamento (marco 5). */
  private move: Maneuver | null = null;
  /** Avisado quando as plataformas mudam (desenho de depuração). */
  onPlatforms: ((p: Platform[]) => void) | null = null;
  /** Últimas janelas recebidas (reaplicadas se os monitores mudarem). */
  private osWindows: WindowsSnapshot = { windows: [], fullscreen: [] };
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
    // Em tela cheia (vídeo, apresentação), os lembretes esperam.
    if (this.osWindows.fullscreen.length > 0) return false;
    if (this.move && !this.move.interruptible()) return false;
    return this.running && this.body.grounded && this.anim.state !== "land" && !this.interacting;
  }

  beginInteraction(): void {
    if (this.sleeping) this.wake();
    if (this.move?.interruptible()) this.move = null; // andando até uma parede: desiste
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

  /** Janelas abertas do sistema mudaram (evento `os-windows`). */
  setOsWindows(snap: WindowsSnapshot): void {
    const b = this.body;
    // Se ele está em pé numa janela e ela foi arrastada, vai junto.
    const on = b.grounded ? this.world.platformAt(b.x, b.y) : null;
    const before = on ? this.world.windows.find((w) => w.id === on.windowId) : undefined;
    this.osWindows = snap;
    this.world.setWindows(snap.windows, this.heightV);
    this.onPlatforms?.(this.world.platforms);
    if (before && !this.move) {
      const after = snap.windows.find((w) => w.id === before.id);
      if (after) {
        const dx = after.rect.x - before.rect.x;
        const dy = after.rect.y - before.rect.y;
        if (dx !== 0 || dy !== 0) {
          b.x += dx;
          b.y += dy;
        }
      }
    }
  }

  /** Pendurado na parede: lança a teia LONGE e sai balançando (se não houver espaço, pula). */
  private leaveWall(c: ClimbAction): void {
    const b = this.body;
    const h = this.heightV;
    const dir = c.plan.dir;
    let m: Maneuver | null = null;
    const mon = this.world.layout.monitors.find((mm) => b.x >= mm.bounds.x && b.x < mm.bounds.x + mm.bounds.width);
    if (mon) {
      const wa = mon.workArea;
      // Tenta longe primeiro (6 a 11 alturas); se a tela não deixar, mais perto.
      for (const far of [6 + Math.random() * 5, 5, 3.5]) {
        const target = Math.min(wa.x + wa.width - h, Math.max(wa.x + h, b.x - dir * h * far));
        const plan = planSwing(this.world, b, h, target);
        if (plan) {
          m = new SwingAction(plan, b, h, this.config.fisica.gravidade, dir);
          break;
        }
      }
    }
    if (m) {
      this.move = m;
      void frontendLog("info", `${m.label}: saindo da parede em y=${b.y.toFixed(0)}`);
      return;
    }
    // Sem espaço para a teia: pula.
    b.vx = -dir * h * 1.1;
    b.vy = -h * 1.2;
    b.dir = dir === 1 ? -1 : 1;
    b.grounded = false;
    this.anim.request("fall", true);
  }

  /** Começa uma manobra escolhida pelo comportamento; se não der, descansa um pouco. */
  private startManeuver(kind: "swing" | "climb" | "zip"): void {
    const b = this.body;
    const h = this.heightV;
    let m: Maneuver | null = null;
    if (kind === "swing") {
      const target = chooseSwingTarget(this.world, b, h);
      const plan = target === null ? null : planSwing(this.world, b, h, target);
      if (plan) {
        b.dir = plan.targetX > b.x ? 1 : -1;
        m = new SwingAction(plan, b, h, this.config.fisica.gravidade);
      }
    } else if (kind === "climb") {
      const t = pickRandom(climbCandidates(this.world, b, h, this.params.stepUp));
      if (t) {
        const ceil = this.world.ceilingAbove(t.wallX - t.dir * 4, b.y) ?? b.y - h * 4;
        // Na borda da tela (sem topo), para numa altura sorteada e pula de volta.
        const hangY = t.windowId === null ? ceil + h * 1.2 + Math.random() * Math.max(0, b.y - ceil - h * 2.8) : -Infinity;
        // Para descer: lança a teia longe e sai balançando (pula só se não houver espaço).
        const exit = "swing";
        m = new ClimbAction({ wallX: t.wallX, dir: t.dir, hangY, hangS: 0.8 + Math.random() * 1.6, windowId: t.windowId, exit }, h, this.params);
      }
    } else {
      const to = pickRandom(zipCandidates(this.world, b, h));
      const plan = to ? planZip(this.world, b, h, to) : null;
      if (plan) m = new ZipAction(plan, b, h);
    }
    if (!m) {
      this.behavior.rest(0.3); // nada possível daqui: faz outra coisa logo
      return;
    }
    this.move = m;
    void frontendLog("info", `${m.label}: começou em x=${b.x.toFixed(0)}`);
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
    this.world.setWindows(this.osWindows.windows, this.heightV);
    this.move = null;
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

  /** Bandeja: "Dançar". Acorda se estiver dormindo; não interrompe balão nem manobra no ar. */
  dance(): void {
    if (this.director?.bubble()) return;
    if (this.move && !this.move.interruptible()) return;
    if (this.sleeping) this.wake();
    if (this.move?.interruptible()) this.move = null;
    this.body.vx = 0;
    this.play([{ anim: "dance", seconds: 8 }]);
  }

  /** Bandeja: "Fazer ele dormir" / "Acordar". */
  toggleSleep(): void {
    if (this.sleeping) this.wake();
    else this.sleep("tray");
  }

  private sleep(reason: Exclude<SleepReason, null>): void {
    if (this.sleeping || !this.body.grounded || this.move) return;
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
    // Parado no chão (respirando, triste, dormindo pegando no sono): 12 quadros/s bastam.
    // Andando, balançando, escalando ou com balão/teia: o FPS cheio.
    const calm =
      this.body.grounded && !this.move && !this.web && Math.abs(this.body.vx) < this.heightV * 0.05 &&
      (this.anim.state === "idle" || this.anim.state === "sad" || this.anim.state === "sleep") && !this.director?.bubble();
    return calm ? Math.min(d.fpsMax, 12) : d.fpsMax;
  }

  private tick(): void {
    const now = performance.now();
    const dt = (now - this.lastTick) / 1000;
    this.lastTick = now;

    this.sim.advance(dt, (fdt) => this.step(fdt));
    if (this.sleeping) this.sleepTime += dt;
    this.advanceScript(Math.min(dt, 0.25));
    const web = this.updateWeb(Math.min(dt, 0.25));
    const mv = this.move;

    const animParams = {
      speedH: Math.abs(this.body.vx) / this.heightV,
      landImpact: this.landImpact,
      aim: web.aim,
      ...(mv ? mv.params(this.body) : {}),
    };
    const pose = this.anim.update(Math.min(dt, 0.25), animParams);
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
      web: this.gluedToHand(web.line ?? (mv ? mv.line(this.body) : null), pose, !web.line && mv !== null, animParams.aim, animParams.wallThrow),
    };
    this.dispatch(frame);

    const fps = this.currentFps();
    if (fps > 0) this.schedule(1000 / fps);
    // fps 0 dormindo: o laço para; `wake()` religa.
  }

  /**
   * Prende a ponta da teia na mão de verdade (medida na pose deste quadro).
   * Pendurado (balanço, zip): entre as duas mãos. Lançando/puxando: a mão mais perto do alvo.
   */
  private gluedToHand(
    line: PetFrame["web"],
    pose: Pose,
    maneuver: boolean,
    aim: Aim | undefined,
    wallThrow: AnimParams["wallThrow"],
  ): PetFrame["web"] {
    if (!line) return null;
    const st = this.anim.state;
    // Soltou a corda (voo/queda): a ponta solta já está indo embora; não prende.
    if (maneuver && st !== "swing" && st !== "web_shoot") return line;
    const hands = this.handProbe.hands(this.body.x, this.body.y, this.heightV, this.facing, pose);
    let from: { x: number; y: number };
    if (maneuver && st === "swing") {
      from = { x: (hands.L.x + hands.R.x) / 2, y: (hands.L.y + hands.R.y) / 2 };
    } else if (st === "web_shoot" && wallThrow) {
      from = hands[wallThrow.dir === 1 ? "R" : "L"]; // o braço do lado da câmera
    } else if (st === "web_shoot" && aim) {
      // Arremesso do Mixamo: lança com a mão de trás do perfil (direita para alvo à direita).
      // Pose calculada (sem o clipe): o braço do lado do alvo.
      const throwing = clip("throw") ? (aim.side === "L" ? "R" : "L") : aim.side;
      from = hands[throwing];
    } else {
      const d = (p: { x: number; y: number }) => Math.hypot(p.x - line.to.x, p.y - line.to.y);
      from = d(hands.L) <= d(hands.R) ? hands.L : hands.R;
    }
    return { ...line, from };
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
    if (!this.move && !this.sleeping && !this.interacting && this.anim.state !== "land") {
      const action = this.behavior.update(dt);
      if (action.kind === "swing" || action.kind === "climb" || action.kind === "zip") this.startManeuver(action.kind);
      else targetVx = action.dir * action.speedH * this.heightV;
    }

    const mv = this.move;
    let ev = NO_EVENTS;
    if (mv && mv.kinematic()) mv.after(b, ev, dt, this.world);
    else {
      ev = stepBody(b, mv ? mv.input(b) : { targetVx }, this.world, this.params, dt);
      mv?.after(b, ev, dt, this.world);
    }
    if (mv?.done) {
      void frontendLog("info", `${mv.label}: terminou em x=${b.x.toFixed(0)}, y=${b.y.toFixed(0)}`);
      this.move = null;
      if (mv instanceof ClimbAction && mv.followUp) this.leaveWall(mv);
      else this.behavior.rest(1 + Math.random() * 1.5);
    }

    if (ev.blocked && targetVx !== 0 && !this.move) {
      // Bateu na borda da tela andando: às vezes resolve subir por ela.
      if (Math.random() < 0.4) this.startManeuver("climb");
      if (!this.move) this.behavior.blocked(targetVx > 0 ? 1 : -1);
    }
    if (ev.leftGround) this.anim.request("fall", true);
    if (ev.landedSpeed !== null) {
      // Intensidade do pouso: 0 (degrau) a 1 (queda de uma tela inteira).
      this.landImpact = Math.min(1, ev.landedSpeed / (this.heightV * 8));
      if (this.landImpact > 0.12) {
        this.anim.request("land", true);
        // Pouso forte (de herói, agachado) leva mais tempo para levantar.
        this.behavior.rest(this.landImpact > 0.5 ? 1.8 : 0.8 + this.landImpact);
      }
    }

    // Estado de animação a partir da física.
    if (this.move) {
      const want = this.move.anim(b);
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
    } else if (this.behavior.current.kind === "dance" && !this.director?.bubble()) {
      this.anim.request("dance");
    } else if (this.anim.landDone()) {
      this.anim.request("idle");
    }
  }

  /** Vira o corpo suavemente: de lado andando, três-quartos parado, quase de frente dormindo. */
  private updateFacing(dt: number): void {
    const b = this.body;
    const moving = Math.abs(b.vx) > this.heightV * 0.05;
    // Balançando: de frente (o corpo gira no plano da tela). Em interação: quase de frente.
    // Arremessando a teia até o cursor: de perfil para o alvo.
    const w = this.web;
    if (w && (w.phase === "windup" || w.phase === "shoot") && w.windup > 0) {
      const end = w.mode === "pull" ? w.cursor : w.target;
      const side = end.x >= b.x ? 1 : -1;
      this.facing += (side * (Math.PI / 2) - this.facing) * (1 - Math.exp(-dt * 12));
      return;
    }
    const special = this.move?.facing(b);
    if (special !== null && special !== undefined) {
      this.facing += (special - this.facing) * (1 - Math.exp(-dt * 10));
      return;
    }
    const target = this.interacting ? b.dir * 0.2 : this.sleeping ? b.dir * 0.5 : moving ? b.dir * 1.25 : b.dir * 0.4;
    this.facing += (target - this.facing) * (1 - Math.exp(-dt * 8));
  }
}
