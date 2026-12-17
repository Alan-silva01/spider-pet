// Comportamento autônomo: escolhe a próxima ação com pesos e memória curta
// (não repete a mesma ação três vezes seguidas).
//
// Ficar parado, andar, correr e (marco 5) balançar na teia para longe. Dormir é
// decidido pelo controlador (ociosidade/bandeja). O destino do balanço é escolhido
// pelo controlador (`chooseSwingTarget`), que conhece os monitores.

export type ActionKind = "idle" | "walk" | "run" | "swing" | "climb" | "zip" | "dance";

export interface Action {
  kind: ActionKind;
  /** Duração máxima (s). */
  duration: number;
  /** Sentido (1 = direita, −1 = esquerda); 0 para parado. */
  dir: 1 | -1 | 0;
  /** Velocidade em alturas por segundo. */
  speedH: number;
}

// climb/zip/swing: o controlador assume; se não houver parede/janela/espaço, ele
// descansa 0,3 s e sorteia de novo.
const WEIGHTS: Record<ActionKind, number> = { idle: 4, walk: 4, run: 1, swing: 1.4, climb: 1.2, zip: 1, dance: 0.8 };

export type Rng = () => number;

export class Behavior {
  private history: ActionKind[] = [];
  current: Action = { kind: "idle", duration: 2, dir: 0, speedH: 0 };
  elapsed = 0;
  /** Sentido preferido depois de bater numa borda. */
  private avoidDir: 1 | -1 | 0 = 0;

  constructor(private readonly rng: Rng = Math.random) {}

  /** Avança o relógio; escolhe nova ação quando a atual termina. */
  update(dt: number): Action {
    this.elapsed += dt;
    if (this.elapsed >= this.current.duration) this.next();
    return this.current;
  }

  /** Bateu numa borda: encerra a ação e prefere o outro lado na próxima. */
  blocked(dir: 1 | -1): void {
    this.avoidDir = dir;
    this.current = { kind: "idle", duration: 0.6 + this.rng() * 1.2, dir: 0, speedH: 0 };
    this.elapsed = 0;
    this.remember("idle");
  }

  /** Força uma pausa (ex.: acabou de acordar ou de pousar). */
  rest(seconds: number): void {
    this.current = { kind: "idle", duration: seconds, dir: 0, speedH: 0 };
    this.elapsed = 0;
  }

  next(): Action {
    const kind = this.pick();
    this.remember(kind);
    let dir: 1 | -1 | 0 = 0;
    // Parado ou dançando não gasta o "outro lado" de depois de uma borda.
    if (kind !== "idle" && kind !== "dance") {
      if (this.avoidDir !== 0) {
        dir = this.avoidDir === 1 ? -1 : 1;
        this.avoidDir = 0;
      } else {
        dir = this.rng() < 0.5 ? -1 : 1;
      }
    }
    const r = this.rng();
    this.current =
      kind === "idle"
        ? { kind, duration: 2.5 + r * 5, dir: 0, speedH: 0 }
        : kind === "walk"
          ? { kind, duration: 2 + r * 5, dir, speedH: 0.45 + this.rng() * 0.15 }
          : kind === "run"
            ? { kind, duration: 1.2 + r * 2, dir, speedH: 1.5 + this.rng() * 0.4 }
            : kind === "dance"
              ? { kind, duration: 4, dir: 0, speedH: 0 }
            : // Manobras: o controlador assume; a duração é só um limite de segurança.
              { kind, duration: 8, dir, speedH: 0 };
    this.elapsed = 0;
    return this.current;
  }

  /** Sorteio por peso, sem permitir a 3ª repetição seguida. */
  private pick(): ActionKind {
    const banned = this.history.length >= 2 && this.history[0] === this.history[1] ? this.history[0] : null;
    const options = (Object.keys(WEIGHTS) as ActionKind[]).filter((k) => k !== banned);
    const total = options.reduce((s, k) => s + WEIGHTS[k], 0);
    let roll = this.rng() * total;
    for (const k of options) {
      roll -= WEIGHTS[k];
      if (roll < 0) return k;
    }
    return options[options.length - 1];
  }

  private remember(kind: ActionKind): void {
    this.history.unshift(kind);
    this.history.length = Math.min(this.history.length, 2);
  }
}
