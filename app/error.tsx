"use client";

import { PageTrouble } from "@/app/ui/page-trouble";

/** Sign in, sign up, printing, and the signed-in frame itself. */
export default function RootError({ retry }: { error: unknown; retry: () => void }) {
  return <PageTrouble retry={retry} back={{ href: "/", label: "Back to Home" }} />;
}
