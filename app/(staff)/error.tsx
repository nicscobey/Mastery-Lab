"use client";

import { PageTrouble } from "@/app/ui/page-trouble";
import { STAFF } from "@/lib/paths";

export default function StaffError({ retry }: { error: unknown; retry: () => void }) {
  return <PageTrouble retry={retry} back={{ href: STAFF, label: "Back to Schools" }} />;
}
