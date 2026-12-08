import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const DESCRIPTION =
  "Ask questions about your own data in any language and get the answer, a chart and the SQL behind it.";

export const metadata: Metadata = {
  // Share cards need absolute URLs; the image comes from app/opengraph-image.tsx.
  metadataBase: new URL("https://schemy.alperenkurt.dev"),
  title: "Schemy",
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "Schemy",
    title: "Schemy · Ask your data. Get the answer.",
    description: DESCRIPTION,
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "Schemy · Ask your data. Get the answer.",
    description: DESCRIPTION,
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
