import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from "react";

export type Tone = "neutral" | "green" | "amber" | "red" | "violet";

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
    <div className="mb-5 flex flex-col gap-3 border-b border-[#d9ded7] pb-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="max-w-4xl">
        {eyebrow ? <div className="mb-1 text-xs font-medium uppercase tracking-wide text-[#0f766e]">{eyebrow}</div> : null}
        <h1 className="text-2xl font-semibold tracking-normal text-[#18212f]">{title}</h1>
        {description ? <div className="mt-2 text-sm leading-6 text-[#667085]">{description}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Button({
  className = "",
  variant = "primary",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  const styles = {
    primary: "border-[#0f766e] bg-[#0f766e] text-white hover:bg-[#0b5f59]",
    secondary: "border-[#cbd5d1] bg-white text-[#344054] hover:bg-[#f3f5f2]",
    ghost: "border-transparent bg-transparent text-[#344054] hover:bg-[#f0f2ee]",
    danger: "border-[#b42318] bg-[#b42318] text-white hover:bg-[#8f1c14]",
  };

  return (
    <button
      {...props}
      className={`inline-flex min-h-9 items-center justify-center gap-2 rounded-md border px-3 py-2 text-sm font-medium transition ${styles[variant]} ${className}`}
    />
  );
}

export function Input({ className = "", ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`h-10 w-full rounded-md border border-[#cbd5d1] bg-white px-3 text-sm outline-none transition placeholder:text-[#98a2b3] focus:border-[#0f766e] focus:ring-2 focus:ring-[#99f6e4] ${className}`}
    />
  );
}

export function Select({ className = "", ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={`h-10 w-full rounded-md border border-[#cbd5d1] bg-white px-3 text-sm outline-none transition focus:border-[#0f766e] focus:ring-2 focus:ring-[#99f6e4] ${className}`}
    />
  );
}

export function Textarea({ className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`min-h-24 w-full rounded-md border border-[#cbd5d1] bg-white px-3 py-2 text-sm leading-6 outline-none transition placeholder:text-[#98a2b3] focus:border-[#0f766e] focus:ring-2 focus:ring-[#99f6e4] ${className}`}
    />
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-[#475467]">{label}</span>
      {children}
    </label>
  );
}

export function Panel({ children, className = "", ...props }: { children: ReactNode; className?: string } & HTMLAttributes<HTMLElement>) {
  return (
    <section {...props} className={`rounded-md border border-[#d9ded7] bg-white ${className}`}>
      {children}
    </section>
  );
}

export function PanelHeader({ title, action, description }: { title: string; action?: ReactNode; description?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 border-b border-[#e4e7e2] px-4 py-3">
      <div>
        <h2 className="text-sm font-semibold text-[#1f2933]">{title}</h2>
        {description ? <div className="mt-1 text-xs leading-5 text-[#667085]">{description}</div> : null}
      </div>
      {action}
    </div>
  );
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  const styles = {
    neutral: "bg-[#eef1ed] text-[#475467]",
    green: "bg-[#dff4ec] text-[#0f766e]",
    amber: "bg-[#fff1d6] text-[#92400e]",
    red: "bg-[#fee4e2] text-[#b42318]",
    violet: "bg-[#ede9fe] text-[#6d28d9]",
  };
  return <span className={`inline-flex items-center rounded px-2 py-0.5 text-xs font-medium ${styles[tone]}`}>{children}</span>;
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
  tone?: Exclude<Tone, "violet">;
  action?: ReactNode;
  className?: string;
}) {
  const styles = {
    neutral: "border-[#d9ded7] bg-[#fafbf8] text-[#475467]",
    green: "border-[#b7e2d4] bg-[#eefaf5] text-[#0f766e]",
    amber: "border-[#fed7aa] bg-[#fff8e6] text-[#92400e]",
    red: "border-[#fecdca] bg-[#fff5f5] text-[#b42318]",
  };
  return (
    <div className={`rounded-md border px-4 py-3 text-sm leading-6 ${styles[tone]} ${className}`}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          {title ? <div className="mb-1 font-semibold text-[#18212f]">{title}</div> : null}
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
      <PanelHeader title={title} description={description} />
      <div className="grid gap-3 p-4 md:grid-cols-2 xl:grid-cols-4">
        {steps.map((step, index) => {
          const status = step.status ?? "todo";
          const styles = {
            done: "border-[#b7e2d4] bg-[#f2fbf7]",
            active: "border-[#99d6cd] bg-[#eefaf7]",
            todo: "border-[#e4e7e2] bg-white",
            warning: "border-[#fed7aa] bg-[#fffaf0]",
          }[status];
          const badgeTone: Tone = status === "done" ? "green" : status === "warning" ? "amber" : status === "active" ? "green" : "neutral";
          return (
            <div key={`${step.title}-${index}`} className={`rounded-md border p-4 ${styles}`}>
              <div className="mb-3 flex items-start justify-between gap-3">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#d9ded7] bg-white text-sm font-semibold text-[#0f766e]">{index + 1}</span>
                <Badge tone={badgeTone}>{statusLabel(status)}</Badge>
              </div>
              <div className="font-semibold text-[#18212f]">{step.title}</div>
              <div className="mt-2 text-sm leading-6 text-[#667085]">{step.description}</div>
              {step.action ? <div className="mt-3">{step.action}</div> : null}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function statusLabel(status: NonNullable<WorkflowStep["status"]>) {
  const labels = {
    done: "完成",
    active: "当前",
    todo: "待做",
    warning: "需处理",
  };
  return labels[status];
}
