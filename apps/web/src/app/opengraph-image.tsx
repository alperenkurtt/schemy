import { ImageResponse } from "next/og";

// The card shown when a Schemy link is shared (LinkedIn, X, WhatsApp, Slack…).
// Built at deploy time; uses next/og's bundled Geist font.

export const alt = "Schemy: ask your data in any language and get the answer, a chart and the SQL.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Orders per month in 2025 on the Outdoor Store sample (real counts).
const MONTHS = [2547, 2284, 2593, 2423, 2510, 2472, 2546, 2634, 2495, 2420, 4904, 4878];
const PEAK = 10; // November

const C = {
  text: "#0f0f10",
  muted: "#5d5d66",
  faint: "#a1a1aa",
  line: "#ececef",
  elevated: "#f6f6f8",
  accent: "#2f6bff",
  bar: "#d5e1ff",
};

function LogoMark({ px }: { px: number }) {
  return (
    <svg width={px} height={px} viewBox="0 0 20 20" fill="none">
      <rect x="1.5" y="2.5" width="8" height="6" rx="1.5" stroke={C.accent} strokeWidth="1.5" />
      <rect x="10.5" y="11.5" width="8" height="6" rx="1.5" stroke={C.accent} strokeWidth="1.5" />
      <path d="M5.5 8.5v4.5a1.5 1.5 0 0 0 1.5 1.5h3.5" stroke={C.muted} strokeWidth="1.5" />
    </svg>
  );
}

function AnswerCard() {
  const max = Math.max(...MONTHS);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 480,
        padding: 28,
        borderRadius: 24,
        background: "white",
        border: `1px solid ${C.line}`,
        boxShadow: "0 12px 40px rgba(15,15,16,0.08)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignSelf: "flex-end",
          padding: "10px 16px",
          borderRadius: 16,
          background: C.elevated,
          fontSize: 18,
          color: C.text,
        }}
      >
        Geçen yıl en çok sipariş hangi ayda geldi?
      </div>
      <div style={{ display: "flex", marginTop: 22, fontSize: 21, color: C.text, lineHeight: 1.35 }}>
        2025’te en çok sipariş Kasım ayında geldi; bu ay için 4.904 sipariş kaydedildi.
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 150, marginTop: 22 }}>
        {MONTHS.map((n, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              flex: 1,
              height: Math.round((n / max) * 150),
              borderRadius: 5,
              background: i === PEAK ? C.accent : C.bar,
            }}
          />
        ))}
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
        {["1 query", "SQL", "Chart", "Table"].map((label) => (
          <div
            key={label}
            style={{
              display: "flex",
              padding: "5px 12px",
              borderRadius: 999,
              border: `1px solid ${C.line}`,
              fontSize: 15,
              color: C.muted,
            }}
          >
            {label}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Image() {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 80px",
          background: "white",
          color: C.text,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", width: 540 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 34, letterSpacing: "-0.02em" }}>
            <LogoMark px={38} />
            Schemy
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              marginTop: 56,
              fontSize: 76,
              lineHeight: 1.02,
              letterSpacing: "-0.05em",
            }}
          >
            <span>Ask your data.</span>
            <span style={{ color: C.faint }}>Get the answer.</span>
          </div>
          <div style={{ display: "flex", marginTop: 36, fontSize: 26, lineHeight: 1.4, color: C.muted }}>
            Any language, your own files. SQL, chart and a short answer in seconds.
          </div>
          <div style={{ display: "flex", marginTop: 40, fontSize: 22, color: C.faint }}>schemy.alperenkurt.dev</div>
        </div>
        <AnswerCard />
      </div>
    ),
    size,
  );
}
