"use client";

import { useEffect, useState } from "react";

type Status = "checking" | "online" | "offline";

export function ApiStatus() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    // Goes through the /api proxy (see next.config.ts).
    // Also acts as the "wake up" ping for the sleeping free-tier backend.
    fetch("/api/health")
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
    online: "bg-good",
    offline: "bg-bad",
  }[status];

  return (
    <span className="inline-flex items-center gap-2 text-xs text-faint">
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}
