import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/logo";

/** A centered message page (404, unexpected errors) in the app's style. */
export function StatusPage({
  code,
  title,
  text,
  action,
}: {
  code: string;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="px-6 pt-6 sm:px-8">
        <Link href="/" aria-label="Schemy home">
          <Logo className="text-[17px]" />
        </Link>
      </header>
      <main className="animate-fade-up mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
        <p className="text-sm font-medium text-accent">{code}</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-[-0.04em] text-text sm:text-5xl">{title}</h1>
        <p className="mt-4 text-muted">{text}</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          {action}
          <Link
            href="/"
            className="rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-ink-fg transition hover:opacity-90"
          >
            Back to Schemy
          </Link>
        </div>
      </main>
    </div>
  );
}
