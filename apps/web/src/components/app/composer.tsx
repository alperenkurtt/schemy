"use client";

import { ArrowRight, Square } from "lucide-react";
import { useState } from "react";

const MAX_LENGTH = 500;

/** The pill-shaped question field: large on the home view, compact for follow-ups. */
export function Composer({
  busy,
  onAsk,
  onStop,
  placeholder,
  size = "large",
  autoFocus = false,
}: {
  busy: boolean;
  onAsk: (question: string) => void;
  onStop: () => void;
  placeholder: string;
  size?: "large" | "compact";
  autoFocus?: boolean;
}) {
  const [value, setValue] = useState("");
  const large = size === "large";

  function submit() {
    const q = value.trim();
    if (!q || busy) return;
    onAsk(q);
    setValue("");
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className={`relative w-full ${large ? "" : "rounded-full shadow-[0_10px_40px_rgb(0_0_0/0.08)]"}`}
    >
      <input
        autoFocus={autoFocus}
        value={value}
        maxLength={MAX_LENGTH}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        aria-label="Question"
        className={`w-full rounded-full border border-line pl-6 text-text outline-none transition placeholder:text-faint focus:border-line-strong ${
          large
            ? "h-16 bg-elevated pr-16 text-[17px] focus:bg-surface focus:shadow-[0_10px_40px_rgb(0_0_0/0.07)]"
            : "h-14 bg-surface pr-14 text-[15px]"
        }`}
      />
      {busy ? (
        <button
          type="button"
          onClick={onStop}
          aria-label="Stop"
          className={`absolute top-2 right-2 grid place-items-center rounded-full bg-hover text-text ${large ? "h-12 w-12" : "h-10 w-10"}`}
        >
          <Square size={14} fill="currentColor" />
        </button>
      ) : (
        <button
          type="submit"
          aria-label="Ask"
          disabled={!value.trim()}
          className={`absolute top-2 right-2 grid place-items-center rounded-full bg-ink text-ink-fg transition hover:opacity-85 disabled:opacity-25 ${
            large ? "h-12 w-12" : "h-10 w-10"
          }`}
        >
          <ArrowRight size={large ? 20 : 18} />
        </button>
      )}
    </form>
  );
}
