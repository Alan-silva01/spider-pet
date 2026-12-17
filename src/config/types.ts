// Espelho em TypeScript de `src-tauri/src/config.rs` e `monitors.rs`.
// O Rust é a fonte da verdade: ele valida tudo antes de gravar.

export interface Config {
  versao: number;
  usuario: { nome: string; idioma: string };
  personagem: { nome: string; escala: number; modelo: string; dormirAposMin: number };
  agua: {
    ativo: boolean;
    intervaloMin: number;
    metaCopos: number;
    inicio: string;
    fim: string;
    puxarCursor: boolean;
    mensagem: string;
    /** 0 = domingo ... 6 = sábado */
    dias: number[];
    sonecaMin: number;
  };
  almoco: { ativo: boolean; hora: string; mensagem: string; dias: number[] };
  pausas: {
    olhos2020: boolean;
    /** 0 = desligado */
    alongarMin: number;
    postura: boolean;
    posturaMin: number;
    inicio: string;
    fim: string;
    dias: number[];
    dormir: boolean;
    horaDormir: string;
  };
  fisica: { gravidade: number; colidirJanelas: boolean; taxaJanelasHz: number; ocultarEmTelaCheia: boolean };
  desempenho: { fpsMax: number; fpsDormindo: number; qualidade: "baixa" | "media" | "alta" };
  sistema: { iniciarComSistema: boolean; atalhoCancelar: string; /** vazio = desligado */ atalhoSair: string; onboardingFeito: boolean };
  ia: { ativa: boolean; provedor: string; modelo: string; personalidade: string; limiteMensagensDia: number };
  debug: boolean;
}

/** Retângulo em unidades virtuais (v). Ver docs/ARQUITETURA.md. */
export interface RectV {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface MonitorV {
  id: number;
  name: string;
  bounds: RectV;
  workArea: RectV;
  scale: number;
  /** Quantos pixels CSS desta janela valem 1 v. */
  cssPerV: number;
  isPrimary: boolean;
  physicalX: number;
  physicalY: number;
  physicalWidth: number;
  physicalHeight: number;
}

/** Janela aberta do sistema: só posição e tamanho (nunca título ou conteúdo). */
export interface OsWindow {
  id: number;
  rect: RectV;
}

/** Janelas da frente para o fundo + monitores em tela cheia. */
export interface WindowsSnapshot {
  windows: OsWindow[];
  fullscreen: number[];
}

export interface Layout {
  monitors: MonitorV[];
  union: RectV;
  referenceScale: number;
}

export interface Bootstrap {
  monitorId: number | null;
  layout: Layout;
  config: Config;
  paused: boolean;
  platform: string;
  /** O Rust desenha o personagem (placa de vídeo), não o WebView. */
  nativeRender: boolean;
}

export type TrayAction = "sleep-toggle" | "drink-now" | "remind-water" | "summary" | "dance";

/** Espelho de `src-tauri/src/stats.rs`. */
export interface Stats {
  dias: Record<string, { copos: number; respostas: { ts: number; resposta: string }[] }>;
  agenda: Record<string, number>;
  diarios: Record<string, string>;
  silencioAte: number | null;
}

export type WaterAnswer = "sim" | "depois" | "ignorado" | "agora";
