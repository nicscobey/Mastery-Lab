"use client";

import { PageTrouble } from "@/app/ui/page-trouble";

export default function ClassError({ retry }: { error: unknown; retry: () => void }) {
  return <PageTrouble retry={retry} back={{ href: "/classes", label: "Back to My Classes" }} />;
}
