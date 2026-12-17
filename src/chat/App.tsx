// Janelinha "Conversar com o Teia" (IA opcional). A resposta aparece aqui e no balão dele.

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { askAi } from "@/ai";
import { getBootstrap, onConfigChanged } from "@/bridge";
import type { Config } from "@/config/types";
import { cn } from "@/lib/utils";

type Msg = { who: "voce" | "teia" | "erro"; text: string };

export function App() {
  const [config, setConfig] = useState<Config | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void getBootstrap().then((b) => setConfig(b.config));
    const off = onConfigChanged(setConfig);
    return () => void off.then((f) => f());
  }, []);
  useEffect(() => end.current?.scrollIntoView({ block: "end", behavior: "smooth" }), [msgs, busy]);

  const name = config?.personagem.nome || "Teia";
  const on = config?.ia.ativa ?? true;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setMsgs((m) => [...m, { who: "voce", text: t }]);
    setText("");
    setBusy(true);
    try {
      const answer = await askAi("conversa", t);
      setMsgs((m) => [...m, { who: "teia", text: answer }]);
    } catch (err) {
      setMsgs((m) => [...m, { who: "erro", text: String(err) }]);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto px-4 pt-4">
        {!on && (
          <div className="mb-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
            A IA está desligada. Ligue em <b>Configurações → IA</b> e cole a sua chave.
          </div>
        )}
        {msgs.length === 0 && on && (
          <div className="flex h-full flex-col items-center justify-center gap-2 pb-8 text-center">
            <div className="grid size-10 place-items-center rounded-full bg-primary/10 text-primary"><Sparkles className="size-5" /></div>
            <p className="font-medium">Fale com o {name}</p>
            <p className="max-w-60 text-xs text-muted-foreground">Ex.: "me dá uma ideia de almoço". A resposta também aparece no balão dele.</p>
          </div>
        )}
        <div className="flex flex-col gap-2 pb-3">
          {msgs.map((m, i) => (
            <div
              key={i}
              className={cn(
                "max-w-[85%] select-text rounded-2xl px-3 py-2 text-sm leading-relaxed",
                m.who === "voce" && "self-end rounded-br-md bg-primary text-primary-foreground",
                m.who === "teia" && "self-start rounded-bl-md bg-muted",
                m.who === "erro" && "self-start rounded-bl-md border border-destructive/30 bg-destructive/10 text-destructive",
              )}
            >
              {m.text}
            </div>
          ))}
          {busy && (
            <div className="flex items-center gap-2 self-start rounded-2xl rounded-bl-md bg-muted px-3 py-2 text-sm text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> {name} está pensando…
            </div>
          )}
          <div ref={end} />
        </div>
      </div>
      <form onSubmit={send} className="border-t p-3">
        <div className="flex gap-2">
          <Input
            ref={input}
            autoFocus
            maxLength={500}
            autoComplete="off"
            placeholder={`Mensagem para o ${name}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={!on}
          />
          <Button type="submit" size="icon" disabled={!text.trim() || busy || !on} aria-label="Enviar">
            <ArrowUp />
          </Button>
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">Vai para a IA só o que você escrever (e copos de hoje e a hora). Nada da sua tela.</p>
      </form>
    </div>
  );
}
