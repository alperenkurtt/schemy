import { ApiStatus } from "@/components/api-status";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-neutral-950 px-4 text-center">
      <h1 className="text-5xl font-semibold tracking-tight text-white">Schemy</h1>
      <p className="max-w-md text-neutral-400">
        Ask questions about your own data in any language. Get the answer, the chart and the SQL.
      </p>
      <ApiStatus />
    </main>
  );
}
