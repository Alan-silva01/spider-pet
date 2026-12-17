// Páginas da janela de configurações (uma por item do menu lateral).

import { useEffect, useState } from "react";
import { BellOff, Bell, Check, ExternalLink, FolderOpen, KeyRound, RotateCcw, ShieldCheck, Trash2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { aiKeyDelete, aiKeySave, aiKeyStatus } from "@/ai";
import { configDirPath, getPermissions, getStats, onStatsChanged, openAccessibilitySettings, openConfigDir, setQuietUntil, type Permissions } from "@/bridge";
import type { Stats } from "@/config/types";
import { dayKey } from "@/reminders/scheduler";
import { clockText } from "@/reminders/template";
import { DaysField, Group, NumberField, PageHeader, Row, SwitchField, TextField, TimeField } from "./fields";
import type { ConfigApi } from "./use-config";

type P = { api: ConfigApi };

/** Botão com confirmação (restaurar padrões, apagar chave). */
function Confirm({ trigger, title, description, action, onConfirm }: {
  trigger: React.ReactNode; title: string; description: string; action: string; onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent className="max-w-sm">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={onConfirm}>{action}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------------------------------------------------------------- Hoje

export function TodayPage({ api }: P) {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => {
    void getStats(dayKey(new Date())).then(setStats);
    const off = onStatsChanged(setStats);
    return () => void off.then((f) => f());
  }, []);
  // A meta pode mudar aqui mesmo: recarrega para o texto bater.
  const goal = api.config.agua.metaCopos;
  const cups = stats?.dias[dayKey(new Date())]?.copos ?? 0;
  const pct = Math.min(100, Math.round((cups / Math.max(1, goal)) * 100));
  const quietUntil = stats?.silencioAte && stats.silencioAte > Date.now() ? stats.silencioAte : null;
  const name = api.config.personagem.nome || "Teia";

  return (
    <>
      <PageHeader title="Hoje" description={`Como está o seu dia com o ${name}.`} />
      {!api.config.sistema.onboardingFeito && (
        <div className="mb-4 rounded-xl border border-primary/30 bg-primary/5 p-5">
          <h2 className="font-semibold">Bem-vindo ao Spider-Pet</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            O {name} vai morar na sua tela e lembrar você de beber água, almoçar e fazer pausas. Tudo aqui vale na hora, sem reiniciar.
          </p>
          <Button size="sm" className="mt-3" onClick={() => api.update("sistema.onboardingFeito", true)}>Entendi</Button>
        </div>
      )}
      <div className="grid gap-4">
        <Group>
          <div className="py-5">
            <div className="flex items-end justify-between">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Água</p>
                <p className="mt-1 text-3xl font-semibold tabular-nums">
                  {cups}<span className="text-lg font-normal text-muted-foreground"> / {goal} copos</span>
                </p>
              </div>
              <span className="text-sm tabular-nums text-muted-foreground">{pct}%</span>
            </div>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </Group>
        <Group>
          <Row
            label={quietUntil ? "Lembretes em silêncio" : "Lembretes ligados"}
            hint={quietUntil ? `Voltam às ${clockText(new Date(quietUntil))}.` : "Precisa de foco? Silencie por uma hora."}
          >
            <Button
              variant={quietUntil ? "default" : "outline"}
              size="sm"
              onClick={async () => setStats(await setQuietUntil(quietUntil ? null : Date.now() + 60 * 60_000))}
            >
              {quietUntil ? <><Bell /> Voltar a lembrar</> : <><BellOff /> Silenciar por 1h</>}
            </Button>
          </Row>
        </Group>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Água

export function WaterPage({ api }: P) {
  const off = !api.config.agua.ativo;
  return (
    <>
      <PageHeader title="Água" description="Lembretes para beber água ao longo do dia." />
      <div className="grid gap-4">
        <Group>
          <SwitchField api={api} path="agua.ativo" label="Lembrar de beber água" />
          <NumberField api={api} path="agua.intervaloMin" label="Intervalo" min={5} max={480} step={5} unit="min" disabled={off} />
          <NumberField api={api} path="agua.metaCopos" label="Meta do dia" min={1} max={30} unit="copos" disabled={off} />
          <NumberField api={api} path="agua.sonecaMin" label={'"Depois" adia por'} min={1} max={240} unit="min" disabled={off} />
        </Group>
        <Group title="Horário">
          <TimeField api={api} path="agua.inicio" label="Começa às" disabled={off} />
          <TimeField api={api} path="agua.fim" label="Termina às" disabled={off} />
          <DaysField api={api} path="agua.dias" disabled={off} />
        </Group>
        <Group title="Mensagem" description={<>Variáveis: <code>{"{nome}"}</code> <code>{"{copos}"}</code> <code>{"{meta}"}</code> <code>{"{hora}"}</code></>}>
          <TextField api={api} path="agua.mensagem" label="Texto do balão" maxLength={120} stack disabled={off} />
        </Group>
        <Group title="Teia puxa o cursor" description='Leva o seu mouse até o botão "Sim". Ele nunca clica por você; mexer o mouse ou apertar a tecla cancela.'>
          <SwitchField api={api} path="agua.puxarCursor" label="Puxar o cursor até o botão" disabled={off} />
          <TextField api={api} path="sistema.atalhoCancelar" label="Tecla para cancelar" hint="Ex.: Escape, Shift+Escape. Só fica reservada durante a puxada." maxLength={40} mono disabled={off || !api.config.agua.puxarCursor} />
        </Group>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Almoço

export function LunchPage({ api }: P) {
  const off = !api.config.almoco.ativo;
  return (
    <>
      <PageHeader title="Almoço" description="Um aviso na hora de parar para comer." />
      <div className="grid gap-4">
        <Group>
          <SwitchField api={api} path="almoco.ativo" label="Lembrar do almoço" />
          <TimeField api={api} path="almoco.hora" label="Horário" disabled={off} />
          <DaysField api={api} path="almoco.dias" disabled={off} />
        </Group>
        <Group title="Mensagem">
          <TextField api={api} path="almoco.mensagem" label="Texto do balão" maxLength={120} stack disabled={off} />
        </Group>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Pausas

export function BreaksPage({ api }: P) {
  const p = api.config.pausas;
  return (
    <>
      <PageHeader title="Pausas" description="Descanso para os olhos, o corpo e a postura." />
      <div className="grid gap-4">
        <Group>
          <SwitchField api={api} path="pausas.olhos2020" label="Descansar os olhos" hint="Regra 20-20-20: a cada 20 min, olhar para longe por 20 s." />
          <NumberField api={api} path="pausas.alongarMin" label="Alongar a cada" hint="0 desliga." min={0} max={240} step={5} unit="min" />
          <SwitchField api={api} path="pausas.postura" label="Lembrar da postura" />
          <NumberField api={api} path="pausas.posturaMin" label="Postura a cada" min={10} max={240} step={5} unit="min" disabled={!p.postura} />
        </Group>
        <Group title="Horário das pausas">
          <TimeField api={api} path="pausas.inicio" label="Começa às" />
          <TimeField api={api} path="pausas.fim" label="Termina às" />
          <DaysField api={api} path="pausas.dias" />
        </Group>
        <Group title="Hora de dormir">
          <SwitchField api={api} path="pausas.dormir" label="Avisar a hora de dormir" />
          <TimeField api={api} path="pausas.horaDormir" label="Horário" disabled={!p.dormir} />
        </Group>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Personagem

export function CharacterPage({ api }: P) {
  const c = api.config;
  return (
    <>
      <PageHeader title="Personagem" description="Quem mora na sua tela e como ele se comporta." />
      <div className="grid gap-4">
        <Group>
          <TextField api={api} path="usuario.nome" label="Seu nome" hint="Usado nas mensagens ({nome})." maxLength={40} />
          <TextField api={api} path="personagem.nome" label="Nome do personagem" maxLength={30} />
          <Row label="Tamanho" hint={`${Math.round(c.personagem.escala * 100)}%`}>
            <Slider
              className="w-48"
              min={0.5}
              max={2}
              step={0.05}
              value={[c.personagem.escala]}
              onValueChange={([v]) => api.update("personagem.escala", v, 120)}
            />
          </Row>
          <NumberField api={api} path="personagem.dormirAposMin" label="Dorme depois de" hint="Minutos sem você mexer no computador." min={1} max={240} unit="min" />
        </Group>
        <Group title="Movimento">
          <SwitchField api={api} path="fisica.colidirJanelas" label="Andar sobre as janelas" hint="Lê só a posição e o tamanho das janelas; nunca o título ou o conteúdo." />
          <SwitchField api={api} path="fisica.ocultarEmTelaCheia" label="Sumir em tela cheia" hint="Vídeos e apresentações. Os lembretes esperam você sair." />
          <NumberField api={api} path="fisica.gravidade" label="Gravidade" min={200} max={6000} step={100} />
        </Group>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- IA

export function AiPage({ api }: P) {
  const off = !api.config.ia.ativa;
  const [provider, setProvider] = useState<string | null | undefined>(undefined);
  const [key, setKey] = useState("");
  const [msg, setMsg] = useState("");
  const refresh = () => void aiKeyStatus().then(setProvider).catch(() => setProvider(null));
  useEffect(refresh, []);

  return (
    <>
      <PageHeader title="IA" description="Opcional. Converse com o personagem e receba comentários quando beber água." />
      <div className="grid gap-4">
        <Group>
          <SwitchField
            api={api}
            path="ia.ativa"
            label="Ligar a IA"
            hint="Vai para a IA só o que você digitar e números do app (copos, meta, hora). Nunca a tela, janelas ou arquivos. Desligada, o app não usa a internet."
          />
        </Group>
        <Group
          title="Chave da API"
          description="Fica no cofre do sistema (Chaves no macOS, Gerenciador de Credenciais no Windows), nunca no arquivo de configuração. Começando com sk-ant- é Claude; outra é OpenAI."
          action={
            provider === undefined ? null : provider ? (
              <Badge variant="secondary" className="gap-1 text-success"><Check className="size-3" /> {provider}</Badge>
            ) : (
              <Badge variant="outline" className="text-muted-foreground">sem chave</Badge>
            )
          }
        >
          <div className="flex gap-2 py-4">
            <div className="relative flex-1">
              <KeyRound className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="password"
                className="h-8 pl-8 font-mono text-xs"
                placeholder={provider ? "cole uma chave nova para trocar" : "cole a chave aqui"}
                autoComplete="off"
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
            </div>
            <Button
              size="sm"
              disabled={!key.trim()}
              onClick={async () => {
                try {
                  await aiKeySave(key);
                  setKey("");
                  setMsg("Chave guardada no cofre do sistema.");
                } catch (e) {
                  setMsg(String(e));
                }
                refresh();
              }}
            >
              Guardar
            </Button>
            {provider && (
              <Confirm
                title="Apagar a chave?"
                description="A chave da IA será removida do cofre do sistema."
                action="Apagar"
                onConfirm={async () => {
                  try {
                    await aiKeyDelete();
                    setMsg("Chave apagada.");
                  } catch (e) {
                    setMsg(String(e));
                  }
                  refresh();
                }}
                trigger={<Button size="sm" variant="ghost" aria-label="Apagar chave"><Trash2 /></Button>}
              />
            )}
          </div>
          {msg && <p className="pb-3 text-xs text-muted-foreground">{msg}</p>}
        </Group>
        <Group title="Comportamento">
          <Row label="Personalidade" hint="Como ele fala com você." stack disabled={off}>
            <Textarea
              className="min-h-16 resize-none text-sm"
              maxLength={200}
              disabled={off}
              value={api.config.ia.personalidade}
              onChange={(e) => api.update("ia.personalidade", e.target.value, 450)}
            />
          </Row>
          <NumberField api={api} path="ia.limiteMensagensDia" label="Mensagens por dia" min={1} max={500} disabled={off} />
          <TextField api={api} path="ia.modelo" label="Modelo" hint="Vazio = automático." placeholder="automático" maxLength={80} mono disabled={off} />
        </Group>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Sistema

export function SystemPage({ api }: P) {
  const [perms, setPerms] = useState<Permissions | null>(null);
  const [dir, setDir] = useState("");
  useEffect(() => {
    const read = () => void getPermissions().then(setPerms).catch(() => {});
    read();
    void configDirPath().then(setDir);
    // A pessoa pode liberar nos Ajustes com esta janela aberta.
    const t = window.setInterval(read, 3000);
    return () => window.clearInterval(t);
  }, []);

  return (
    <>
      <PageHeader title="Sistema" description="Permissões, desempenho e arquivos." />
      <div className="grid gap-4">
        {perms?.platform === "macos" && (
          <Group title="Permissões">
            <Row
              label={<span className="flex items-center gap-2">Acessibilidade {perms.accessibility
                ? <Badge variant="secondary" className="text-success"><ShieldCheck className="size-3" /> liberada</Badge>
                : <Badge variant="outline" className="text-muted-foreground">não liberada</Badge>}</span>}
              hint='Deixa a teia mover o seu cursor até o "Sim". Ele nunca clica nem digita. Sem ela, a teia só aponta.'
            >
              {!perms.accessibility && (
                <Button size="sm" variant="outline" onClick={() => void openAccessibilitySettings()}>
                  Abrir Ajustes <ExternalLink />
                </Button>
              )}
            </Row>
          </Group>
        )}
        {perms?.platform === "windows" && (
          <Group title="Windows">
            <p className="py-4 text-xs leading-relaxed text-muted-foreground">
              Não há permissão para pedir. Janelas abertas como administrador podem não aceitar o cursor movido pelo app.
            </p>
          </Group>
        )}
        <Group title="Atalhos">
          <TextField
            api={api}
            path="sistema.atalhoSair"
            label="Fechar o app"
            hint="Funciona em qualquer lugar. Ex.: Alt+Space (⌥ Option+Espaço no Mac), Control+Space, Control+Alt+Shift+KeyQ. Vazio desliga."
            placeholder="desligado"
            maxLength={40}
            mono
          />
        </Group>
        <Group title="Desempenho">
          <Row label="Qualidade" hint="Baixa gasta menos placa de vídeo.">
            <Select value={api.config.desempenho.qualidade} onValueChange={(v) => api.update("desempenho.qualidade", v)}>
              <SelectTrigger size="sm" className="w-28"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="baixa">Baixa</SelectItem>
                <SelectItem value="media">Média</SelectItem>
                <SelectItem value="alta">Alta</SelectItem>
              </SelectContent>
            </Select>
          </Row>
          <NumberField api={api} path="desempenho.fpsMax" label="Quadros por segundo" min={15} max={60} step={5} unit="fps" />
          <NumberField api={api} path="desempenho.fpsDormindo" label="Quadros dormindo" hint="0 = parado." min={0} max={5} unit="fps" />
          <NumberField api={api} path="fisica.taxaJanelasHz" label="Leitura das janelas" min={5} max={30} unit="×/s" />
        </Group>
        <Group title="Avançado">
          <SwitchField api={api} path="debug" label="Modo depuração" hint="Moldura em cada monitor, linha do chão e números." />
          <Row label="Arquivo de configuração" hint={<code className="break-all text-[11px]">{dir}</code>}>
            <Button size="sm" variant="outline" onClick={() => void openConfigDir()}><FolderOpen /> Abrir pasta</Button>
          </Row>
          <Row label="Restaurar padrões" hint="Volta todas as configurações ao original.">
            <Confirm
              title="Restaurar os padrões?"
              description="Todas as configurações voltam ao original. A contagem de copos e a chave da IA não são apagadas."
              action="Restaurar"
              onConfirm={() => void api.reset()}
              trigger={<Button size="sm" variant="outline"><RotateCcw /> Restaurar</Button>}
            />
          </Row>
        </Group>
      </div>
    </>
  );
}
