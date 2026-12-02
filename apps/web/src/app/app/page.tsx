import type { Metadata } from "next";

import { AskApp } from "@/components/app/ask-app";

export const metadata: Metadata = {
  title: "Ask · Schemy",
};

export default function AppPage() {
  return <AskApp />;
}
