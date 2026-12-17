// Janela de configurações: menu lateral + página. Tudo é salvo sozinho.

import { useEffect, useState } from "react";
import { AlertTriangle, Bot, Check, Coffee, GlassWater, Loader2, Settings2, Sparkles, Sun, UtensilsCrossed } from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import { takeStartupWarning } from "@/bridge";
import { cn } from "@/lib/utils";
import { AiPage, BreaksPage, CharacterPage, LunchPage, SystemPage, TodayPage, WaterPage } from "./pages";
import { useConfig, type ConfigApi } from "./use-config";

const PAGES = [
  { id: "hoje", label: "Hoje", icon: Sun, Page: TodayPage },
  { id: "agua", label: "Água", icon: GlassWater, Page: WaterPage },
  { id: "almoco", label: "Almoço", icon: UtensilsCrossed, Page: LunchPage },
  { id: "pausas", label: "Pausas", icon: Coffee, Page: BreaksPage },
  { id: "personagem", label: "Personagem", icon: Bot, Page: CharacterPage },
  { id: "ia", label: "IA", icon: Sparkles, Page: AiPage },
  { id: "sistema", label: "Sistema", icon: Settings2, Page: SystemPage },
] as const;

function SaveIndicator({ state, error }: { state: string; error: string }) {
  if (state === "saving") return <span className="flex items-center gap-1.5"><Loader2 className="size-3 animate-spin" /> Salvando…</span>;
  if (state === "error") return <span className="text-destructive" title={error}>Não foi possível salvar</span>;
  if (state === "saved") return <span className="flex items-center gap-1.5"><Check className="size-3 text-success" /> Salvo</span>;
  return <span>Tudo vale na hora</span>;
}

export function App() {
  const cfg = useConfig();
  const [page, setPage] = useState<(typeof PAGES)[number]["id"]>("hoje");
  const [warning, setWarning] = useState<string | null>(null);
  useEffect(() => void takeStartupWarning().then(setWarning), []);

  if (!cfg.config) return null;
  const api = cfg as ConfigApi;
  const { Page } = PAGES.find((p) => p.id === page)!;
  const name = api.config.personagem.nome || "Teia";

  return (
    <div className="flex h-full">
      <aside className="flex w-52 shrink-0 flex-col border-r bg-sidebar px-3 py-4">
        <div className="mb-5 flex items-center gap-2.5 px-2">
          <img src="/logo.png" alt="" className="size-9 shrink-0" draggable={false} />
          <div className="leading-tight">
            <p className="text-sm font-semibold">Spider-Pet</p>
            <p className="text-xs text-muted-foreground">com o {name}</p>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5">
          {PAGES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setPage(id)}
              aria-current={page === id ? "page" : undefined}
              className={cn(
                "flex h-8 items-center gap-2.5 rounded-md px-2 text-sm text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
                page === id && "bg-accent font-medium text-accent-foreground",
              )}
            >
              <Icon className="size-4" />
              {label}
            </button>
          ))}
        </nav>
        <div className="mt-auto px-2 text-xs text-muted-foreground" aria-live="polite">
          <SaveIndicator state={cfg.save} error={cfg.error} />
        </div>
      </aside>
      <ScrollArea className="h-full flex-1">
        <main className="mx-auto max-w-2xl px-8 py-7">
          {warning && (
            <div className="mb-4 flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
              <p>{warning}</p>
            </div>
          )}
          <Page api={api} />
        </main>
      </ScrollArea>
    </div>
  );
}
