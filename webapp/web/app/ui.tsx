import { ArrowLeft, CircleAlert, TriangleAlert } from "lucide-react";
import Link from "next/link";

// Shared look for buttons and notices, so every screen speaks the same visual language.

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:pointer-events-none disabled:opacity-40";

/** The one yellow action on a screen. */
export const btnPrimary = `${base} bg-accent px-5 py-2.5 text-accent-ink hover:bg-accent-hover`;
/** Everything else. */
export const btnSecondary = `${base} border border-line bg-surface px-5 py-2.5 hover:bg-panel`;
/** Destroys something. */
export const btnDanger = `${base} bg-danger px-5 py-2.5 text-white hover:opacity-90`;
/** Text-only, for small actions. */
export const btnQuiet = "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-muted transition-colors hover:bg-panel hover:text-foreground";

export const inputClass =
  "w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 outline-none transition-colors placeholder:text-faint focus:border-foreground";

export function Notice({ tone, children }: { tone: "warn" | "error"; children: React.ReactNode }) {
  const Icon = tone === "error" ? CircleAlert : TriangleAlert;
  const style = tone === "error" ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn";
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex gap-2.5 rounded-xl p-3.5 text-sm ${style}`}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div>{children}</div>
    </div>
  );
}

/** "Back" link at the top of a page. */
export function BackLink({ href = "/", children }: { href?: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="-ml-2 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-sm text-muted hover:bg-panel hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden />
      {children}
    </Link>
  );
}

/** A quiet section: content separated by space, not boxes. */
export function Section({ title, icon: Icon, children, aside }: {
  title: string;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          {Icon && <Icon className="size-[18px] text-muted" aria-hidden />}
          {title}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
