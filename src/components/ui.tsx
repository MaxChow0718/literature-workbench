import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

export type Tone = "neutral" | "green" | "blue" | "amber" | "red" | "violet";

export function PageHeader({
  title,
  eyebrow,
  description,
  actions,
}: {
  title: string;
  eyebrow?: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="lw-page-header">
      <div className="lw-page-header-main max-w-5xl">
        {eyebrow ? <div className="lw-page-eyebrow">{eyebrow}</div> : null}
        <h1 className="lw-page-title">{title}</h1>
        {description ? <div className="lw-page-description">{description}</div> : null}
      </div>
      {actions ? <div className="lw-page-actions">{actions}</div> : null}
    </header>
  );
}

export function Button({
  className = "",
  variant = "primary",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  return <button {...props} className={`lw-button lw-button-${variant} ${className}`} />;
}

export function Input({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`lw-control h-10 px-3 ${className}`} />;
}

export function Select({ className = "", ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`lw-control h-10 px-3 ${className}`} />;
}

export function Textarea({ className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`lw-control min-h-24 resize-y px-3 py-2.5 leading-6 ${className}`} />;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-semibold text-[var(--muted-strong)]">{label}</span>
      {children}
    </label>
  );
}

export function Panel({ children, className = "", ...props }: { children: ReactNode; className?: string } & HTMLAttributes<HTMLElement>) {
  return (
    <section {...props} className={`lw-panel ${className}`}>
      {children}
    </section>
  );
}

export function PanelHeader({ title, action, description }: { title: string; action?: ReactNode; description?: ReactNode }) {
  return (
    <div className="lw-panel-heading">
      <div className="min-w-0">
        <h2 className="truncate text-sm font-bold text-[var(--foreground)]">{title}</h2>
        {description ? <div className="mt-1 text-xs leading-5 text-[var(--muted)]">{description}</div> : null}
      </div>
      {action ? <div className="lw-panel-actions">{action}</div> : null}
    </div>
  );
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  const styles = {
    neutral: "bg-[var(--panel-strong)] text-[var(--muted-strong)]",
    green: "bg-[var(--accent-soft)] text-[var(--accent-hover)]",
    blue: "bg-[var(--info-soft)] text-[var(--info)]",
    amber: "bg-[var(--warning-soft)] text-[var(--warning)]",
    red: "bg-[var(--danger-soft)] text-[var(--danger)]",
    violet: "bg-[var(--violet-soft)] text-[var(--violet)]",
  };
  return <span className={`lw-badge ${styles[tone]}`}>{children}</span>;
}

export function ProgressMeter({
  value = 0,
  label,
  detail,
  tone = "green",
  indeterminate = false,
  compact = false,
  showValue = true,
  className = "",
}: {
  value?: number;
  label?: ReactNode;
  detail?: ReactNode;
  tone?: Tone;
  indeterminate?: boolean;
  compact?: boolean;
  showValue?: boolean;
  className?: string;
}) {
  const normalizedValue = Math.max(0, Math.min(100, Math.round(Number.isFinite(value) ? value : 0)));
  const toneClass = {
    neutral: "lw-progress-neutral",
    green: "lw-progress-green",
    blue: "lw-progress-blue",
    amber: "lw-progress-amber",
    red: "lw-progress-red",
    violet: "lw-progress-violet",
  }[tone];

  return (
    <div className={`min-w-0 ${className}`}>
      {label || showValue ? (
        <div className={`mb-1.5 flex items-center justify-between gap-3 ${compact ? "text-xs" : "text-sm"}`}>
          {label ? <div className="min-w-0 font-semibold text-[var(--foreground)]">{label}</div> : <span />}
          {showValue ? (
            <div className="shrink-0 font-semibold tabular-nums text-[var(--muted-strong)]">
              {indeterminate ? "处理中" : `${normalizedValue}%`}
            </div>
          ) : null}
        </div>
      ) : null}
      <div
        className={`lw-progress-track ${compact ? "lw-progress-track-compact" : ""}`}
        role="progressbar"
        aria-label={typeof label === "string" ? label : indeterminate ? "任务正在处理" : "完成度"}
        aria-valuemin={indeterminate ? undefined : 0}
        aria-valuemax={indeterminate ? undefined : 100}
        aria-valuenow={indeterminate ? undefined : normalizedValue}
        aria-valuetext={indeterminate ? "正在处理" : `${normalizedValue}%`}
      >
        <div
          className={`lw-progress-value ${toneClass} ${indeterminate ? "lw-progress-indeterminate" : ""}`}
          style={indeterminate ? undefined : { width: `${normalizedValue}%` }}
        />
      </div>
      {detail ? <div className={`mt-1.5 leading-5 text-[var(--muted)] ${compact ? "text-xs" : "text-sm"}`}>{detail}</div> : null}
    </div>
  );
}

export function Callout({
  title,
  children,
  tone = "neutral",
  action,
  className = "",
}: {
  title?: string;
  children: ReactNode;
  tone?: Exclude<Tone, "violet" | "blue">;
  action?: ReactNode;
  className?: string;
}) {
  const styles = {
    neutral: "border-[var(--line)] bg-[var(--panel-subtle)] text-[var(--muted-strong)]",
    green: "border-[#b9ded6] bg-[var(--accent-soft)] text-[var(--accent-hover)]",
    amber: "border-[#efce9e] bg-[var(--warning-soft)] text-[#8f4d0c]",
    red: "border-[#efc0bc] bg-[var(--danger-soft)] text-[#a8322b]",
  };
  return (
    <div className={`rounded-[7px] border px-4 py-3 text-sm leading-6 ${styles[tone]} ${className}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          {title ? <div className="mb-1 font-bold text-[var(--foreground)]">{title}</div> : null}
          <div>{children}</div>
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </div>
    </div>
  );
}

export type WorkflowStep = {
  title: string;
  description: ReactNode;
  status?: "done" | "active" | "todo" | "warning";
  action?: ReactNode;
};

export function WorkflowGuide({
  title = "推荐路径",
  description,
  steps,
  className = "",
}: {
  title?: string;
  description?: ReactNode;
  steps: WorkflowStep[];
  className?: string;
}) {
  return (
    <Panel className={`overflow-hidden ${className}`}>
      <div className="flex flex-col gap-2 border-b border-[var(--line)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm font-bold text-[var(--foreground)]">{title}</div>
        {description ? <div className="max-w-3xl text-xs leading-5 text-[var(--muted)]">{description}</div> : null}
      </div>
      <div className="grid md:grid-cols-2 xl:grid-cols-4">
        {steps.map((step, index) => {
          const status = step.status ?? "todo";
          const tone: Tone = status === "done" || status === "active" ? "green" : status === "warning" ? "amber" : "neutral";
          return (
            <div key={`${step.title}-${index}`} className={`relative min-h-[122px] px-4 py-4 ${index ? "border-t border-[var(--line)] md:border-l md:border-t-0" : ""} ${status === "active" ? "bg-[var(--accent-soft)]" : "bg-white"}`}>
              <div className="flex items-center justify-between gap-3">
                <span className={`flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold ${status === "active" ? "bg-[var(--accent)] text-white" : "border border-[var(--line)] bg-white text-[var(--muted-strong)]"}`}>{index + 1}</span>
                <Badge tone={tone}>{statusLabel(status)}</Badge>
              </div>
              <div className="mt-3 text-sm font-bold text-[var(--foreground)]">{step.title}</div>
              <div className="mt-1.5 text-xs leading-5 text-[var(--muted)]">{step.description}</div>
              {step.action ? <div className="mt-2">{step.action}</div> : null}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function statusLabel(status: NonNullable<WorkflowStep["status"]>) {
  return ({ done: "完成", active: "当前", todo: "待做", warning: "需处理" } as const)[status];
}
