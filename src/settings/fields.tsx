// Peças dos formulários: cada uma liga um controle do shadcn/ui a um caminho da config.

import { useEffect, useId, useState, type ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import { getIn, type ConfigApi } from "./use-config";

const DAYS = ["D", "S", "T", "Q", "Q", "S", "S"];
const DAY_NAMES = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

/** Cabeçalho de cada página. */
export function PageHeader({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-5">
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
    </div>
  );
}

/** Grupo de ajustes num cartão, com linhas separadas por um traço. */
export function Group({ title, description, action, children }: { title?: string; description?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <Card className="gap-0 py-0 shadow-none">
      {title && (
        <CardHeader className="flex flex-row items-start justify-between gap-4 border-b px-5 py-4 [.border-b]:pb-4">
          <div className="space-y-1">
            <CardTitle className="text-sm">{title}</CardTitle>
            {description && <CardDescription className="text-xs leading-relaxed">{description}</CardDescription>}
          </div>
          {action}
        </CardHeader>
      )}
      <CardContent className="divide-y px-5">{children}</CardContent>
    </Card>
  );
}

/** Uma linha: rótulo e explicação à esquerda, controle à direita. */
export function Row({ label, hint, htmlFor, children, disabled, stack }: {
  label: ReactNode; hint?: ReactNode; htmlFor?: string; children: ReactNode; disabled?: boolean; stack?: boolean;
}) {
  return (
    <div className={cn("flex gap-x-6 gap-y-2 py-3.5", stack ? "flex-col" : "items-center justify-between", disabled && "opacity-50")}>
      <div className="min-w-0 space-y-0.5">
        <Label htmlFor={htmlFor} className="text-sm font-medium">{label}</Label>
        {hint && <p className="text-xs leading-relaxed text-muted-foreground">{hint}</p>}
      </div>
      <div className={cn("shrink-0", stack && "w-full")}>{children}</div>
    </div>
  );
}

type FieldProps = { api: ConfigApi; path: string; label: ReactNode; hint?: ReactNode; disabled?: boolean };

export function SwitchField({ api, path, label, hint, disabled }: FieldProps) {
  const id = useId();
  return (
    <Row label={label} hint={hint} htmlFor={id} disabled={disabled}>
      <Switch id={id} checked={Boolean(getIn(api.config, path))} disabled={disabled} onCheckedChange={(v) => api.update(path, v)} />
    </Row>
  );
}

/** Número: o rascunho fica livre enquanto digita; só grava valores válidos. */
export function NumberField({ api, path, label, hint, disabled, min, max, step = 1, unit }: FieldProps & {
  min: number; max: number; step?: number; unit?: string;
}) {
  const id = useId();
  const value = Number(getIn(api.config, path));
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);
  return (
    <Row label={label} hint={hint} htmlFor={id} disabled={disabled}>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="number"
          inputMode="numeric"
          className="h-8 w-20 text-right tabular-nums"
          min={min}
          max={max}
          step={step}
          value={draft}
          disabled={disabled}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => {
            setDraft(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value !== "" && Number.isFinite(n) && n >= min && n <= max) api.update(path, n, 450);
          }}
        />
        {unit && <span className="w-8 text-xs text-muted-foreground">{unit}</span>}
      </div>
    </Row>
  );
}

export function TimeField({ api, path, label, hint, disabled }: FieldProps) {
  const id = useId();
  return (
    <Row label={label} hint={hint} htmlFor={id} disabled={disabled}>
      <Input
        id={id}
        type="time"
        className="h-8 w-28 tabular-nums"
        value={String(getIn(api.config, path) ?? "")}
        disabled={disabled}
        onChange={(e) => e.target.value && api.update(path, e.target.value, 300)}
      />
    </Row>
  );
}

export function TextField({ api, path, label, hint, disabled, maxLength, placeholder, stack, mono }: FieldProps & {
  maxLength: number; placeholder?: string; stack?: boolean; mono?: boolean;
}) {
  const id = useId();
  return (
    <Row label={label} hint={hint} htmlFor={id} disabled={disabled} stack={stack}>
      <Input
        id={id}
        className={cn("h-8", stack ? "w-full" : "w-56", mono && "font-mono text-xs")}
        maxLength={maxLength}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        value={String(getIn(api.config, path) ?? "")}
        disabled={disabled}
        onChange={(e) => api.update(path, e.target.value, 450)}
      />
    </Row>
  );
}

export function DaysField({ api, path, disabled }: { api: ConfigApi; path: string; disabled?: boolean }) {
  const days = (getIn(api.config, path) as number[]) ?? [];
  return (
    <Row label="Dias" hint="Em quais dias da semana lembrar." disabled={disabled}>
      <ToggleGroup
        type="multiple"
        variant="outline"
        size="sm"
        disabled={disabled}
        value={days.map(String)}
        onValueChange={(v) => api.update(path, v.map(Number).sort((a, b) => a - b))}
      >
        {DAYS.map((d, i) => (
          <ToggleGroupItem
            key={i}
            value={String(i)}
            aria-label={DAY_NAMES[i]}
            title={DAY_NAMES[i]}
            className="w-8 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
          >
            {d}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Row>
  );
}
