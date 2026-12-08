import { Link } from "@tanstack/react-router";
import { BarChart3, FileSpreadsheet, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

import { Logo } from "./logo";

const POINTS = [
  { icon: FileSpreadsheet, title: "Bring your statements", text: "Import CSV and Excel bank statements in a guided flow." },
  { icon: BarChart3, title: "See where money goes", text: "Income, expenses and category trends in one place." },
  { icon: ShieldCheck, title: "Stay on budget", text: "Set category budgets and savings goals, and track progress." },
];

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="grid min-h-svh bg-background pt-safe pb-safe lg:grid-cols-2">
      <div className="flex flex-col px-6 py-8 sm:px-10">
        <Link to="/" aria-label="FinTrack home" className="w-fit">
          <Logo />
        </Link>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">{title}</h1>
            <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
            <div className="mt-8">{children}</div>
            <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div>
          </div>
        </div>
      </div>

      <aside className="hidden border-l bg-surface lg:flex lg:items-center lg:justify-center lg:p-12">
        <div className="max-w-md">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary-strong">FinTrack</p>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-foreground">
            A clear view of your income, spending and savings.
          </h2>
          <ul className="mt-8 space-y-5">
            {POINTS.map((point) => (
              <li key={point.title} className="flex gap-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-md border bg-card text-primary shadow-card">
                  <point.icon className="size-5" />
                </span>
                <div>
                  <p className="text-sm font-medium text-foreground">{point.title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{point.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}

/** Shown after a valid auth form is submitted: accounts are not connected in this phase. */
export function AuthNotConnectedNotice({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2.5 text-sm text-foreground">
      {children}
    </div>
  );
}
