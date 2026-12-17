// Estado da config na janela de configurações.
//
// Toda mudança aparece na hora (estado local) e vai para o Rust depois de uma pausa
// curta. O Rust valida, grava e devolve a config corrigida, que só substitui a local
// se a pessoa não mexeu em nada enquanto a resposta vinha (não atrapalha quem digita).

import { useCallback, useEffect, useRef, useState } from "react";
import { getBootstrap, onConfigChanged, resetConfig, saveConfig } from "@/bridge";
import type { Config } from "@/config/types";

export type SaveState = "idle" | "saving" | "saved" | "error";

/** Atualiza `obj` num caminho "agua.intervaloMin", copiando só o necessário. */
export function setIn<T>(obj: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split(".");
  const src = obj as Record<string, unknown>;
  return { ...src, [head]: rest.length ? setIn(src[head], rest.join("."), value) : value } as T;
}

export function getIn(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], obj);
}

export function useConfig() {
  const [config, setConfig] = useState<Config | null>(null);
  const [save, setSave] = useState<SaveState>("idle");
  const [error, setError] = useState("");
  const latest = useRef<Config | null>(null);
  const edits = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  const accept = useCallback((c: Config) => {
    latest.current = c;
    setConfig(c);
  }, []);

  useEffect(() => {
    void getBootstrap().then((b) => accept(b.config));
    const off = onConfigChanged((c) => {
      // Veio de fora (bandeja, outra janela) ou é o eco do nosso salvamento.
      if (timer.current === undefined) accept(c);
    });
    return () => void off.then((f) => f());
  }, [accept]);

  const persist = useCallback(async () => {
    timer.current = undefined;
    const sent = edits.current;
    try {
      const fixed = await saveConfig(latest.current!);
      if (edits.current === sent) accept(fixed);
      setSave("saved");
      setError("");
    } catch (e) {
      setSave("error");
      setError(String(e));
    }
  }, [accept]);

  /** Muda um campo. `delayMs`: espera antes de gravar (texto: mais; botões: nada). */
  const update = useCallback(
    (path: string, value: unknown, delayMs = 0) => {
      if (!latest.current) return;
      const next = setIn(latest.current, path, value);
      latest.current = next;
      setConfig(next);
      edits.current++;
      setSave("saving");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void persist(), delayMs);
    },
    [persist],
  );

  const reset = useCallback(async () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    edits.current++;
    accept(await resetConfig());
    setSave("saved");
  }, [accept]);

  return { config, update, reset, save, error };
}

export type ConfigApi = ReturnType<typeof useConfig> & { config: Config };
