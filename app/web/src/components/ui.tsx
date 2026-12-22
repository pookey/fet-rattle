import { Link } from "react-router";
import { clsx } from "clsx";
import { Loader2, X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 aria-label="Loading" className={clsx("size-5 animate-spin text-accent-600", className)} />;
}

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <div className="grid size-12 place-items-center rounded-full bg-accent-50 text-accent-600 dark:bg-accent-500/10">{icon}</div>
      <h3 className="text-base font-semibold">{title}</h3>
      {children && <div className="muted max-w-md text-sm">{children}</div>}
    </div>
  );
}

export function Modal({ open, onOpenChange, title, description, children, wide }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode; wide?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-sm" />
        <Dialog.Content className={clsx("card fixed top-1/2 left-1/2 z-50 flex max-h-[85vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col p-0 shadow-xl", wide ? "max-w-3xl" : "max-w-lg")}>
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div>
              <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
              {description ? <Dialog.Description className="muted mt-0.5 text-sm">{description}</Dialog.Description> : <Dialog.Description className="sr-only">{title}</Dialog.Description>}
            </div>
            <Dialog.Close className="btn-ghost -mr-2 p-1.5" aria-label="Close">
              <X className="size-4" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Stat({ label, value, icon, to }: { label: string; value: ReactNode; icon?: ReactNode; to?: string }) {
  const inner = (
    <>
      {icon && <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-50 text-accent-600 dark:bg-accent-500/10">{icon}</div>}
      <div className="min-w-0">
        <div className="text-2xl font-semibold tabular-nums">{value}</div>
        <div className="muted truncate text-sm">{label}</div>
      </div>
    </>
  );
  return to ? (
    <Link to={to} className="card flex items-center gap-3 p-4 transition-colors hover:border-accent-300 dark:hover:border-accent-500/50">
      {inner}
    </Link>
  ) : (
    <div className="card flex items-center gap-3 p-4">{inner}</div>
  );
}

export function Alert({ tone = "info", title, children }: { tone?: "info" | "error" | "success" | "warning"; title?: string; children?: ReactNode }) {
  const tones = {
    info: "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950/50 dark:text-sky-100",
    error: "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-100",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-100",
    warning: "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-100",
  };
  return (
    <div role={tone === "error" ? "alert" : "status"} className={clsx("rounded-lg border px-4 py-3 text-sm", tones[tone])}>
      {title && <div className="font-semibold">{title}</div>}
      {children && <div className={clsx(title && "mt-1", "whitespace-pre-wrap")}>{children}</div>}
    </div>
  );
}

export function timeAgo(when: string | number | Date): string {
  const t = new Date(when).getTime();
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function plural(n: number, one: string, many = one + "s") {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

/** FET's four modes, as people would say them. */
export const MODE_NAMES: Record<string, string> = {
  Official: "Days and hours",
  Mornings_Afternoons: "Mornings and afternoons",
  Block_Planning: "Block planning",
  Terms: "Terms",
};
