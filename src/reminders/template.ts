// Mensagens com variáveis: {nome}, {copos}, {meta}, {hora}.
// Variável desconhecida fica como está (ex.: "{xyz}"), para o usuário perceber o erro de digitação.

export interface TemplateVars {
  nome: string;
  copos: number;
  meta: number;
  hora: string;
}

export function fillTemplate(tpl: string, vars: TemplateVars): string {
  return tpl.replace(/\{(nome|copos|meta|hora)\}/g, (_, k: keyof TemplateVars) => String(vars[k]));
}

/** "14:05" no horário local. */
export function clockText(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
