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
  };
  almoco: { ativo: boolean; hora: string; mensagem: string };
  pausas: { olhos2020: boolean; alongarMin: number; postura: boolean };
  fisica: { gravidade: number; colidirJanelas: boolean; taxaJanelasHz: number; ocultarEmTelaCheia: boolean };
  desempenho: { fpsMax: number; fpsDormindo: number; qualidade: "baixa" | "media" | "alta" };
  sistema: { iniciarComSistema: boolean; atalhoCancelar: string };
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
}

export type TrayAction = "sleep-toggle" | "drink-now" | "summary";
