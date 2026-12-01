"use client";

import { useEffect, useState } from "react";

type Status = "checking" | "online" | "offline";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export function ApiStatus() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    // Also acts as the "wake up" ping for the sleeping free-tier backend.
    fetch(`${API_URL}/health`)
      .then((res) => setStatus(res.ok ? "online" : "offline"))
      .catch(() => setStatus("offline"));
  }, []);

  const label = {
    checking: "Waking up the backend…",
    online: "Backend online",
    offline: "Backend unreachable",
  }[status];

  const dot = {
    checking: "bg-yellow-400 animate-pulse",
    online: "bg-emerald-400",
    offline: "bg-red-500",
  }[status];

  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-1 text-sm text-neutral-400">
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
