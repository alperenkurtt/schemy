"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";

import { StatusPage } from "@/components/status-page";

// Shown when the page itself crashes (not for failed questions: those show in the answer).
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <StatusPage
      code="Error"
      title="Something went wrong."
      text="The page hit an unexpected problem. Trying again usually fixes it."
      action={
        <button
          type="button"
          onClick={() => retry()}
          className="rounded-full border border-line-strong px-5 py-2.5 text-sm font-medium text-text transition hover:bg-hover"
        >
          Try again
        </button>
      }
    />
  );
}
