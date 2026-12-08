import type { Metadata } from "next";

import { StatusPage } from "@/components/status-page";

export const metadata: Metadata = {
  title: "Page not found · Schemy",
};

export default function NotFound() {
  return (
    <StatusPage code="404" title="This page doesn’t exist." text="The link may be old or mistyped. Your data is still a question away." />
  );
}
