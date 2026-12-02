import { ArrowRight } from "lucide-react";
import Link from "next/link";

import { ApiStatus } from "@/components/api-status";
import { Logo } from "@/components/logo";

// Placeholder home page; the real landing page comes in stage 5.
export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 text-center">
      <Logo className="text-lg" />
      <h1 className="max-w-xl text-4xl font-semibold tracking-tight text-text sm:text-5xl">
        Ask your data anything, in any language.
      </h1>
      <p className="max-w-md text-muted">
        Get the answer, the chart and the SQL behind it — from a CSV, Excel, SQLite or Parquet file.
      </p>
      <Link
        href="/app"
        className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 font-medium text-accent-fg transition hover:opacity-90"
      >
        Try it on sample data <ArrowRight size={16} />
      </Link>
      <ApiStatus />
    </main>
  );
}
