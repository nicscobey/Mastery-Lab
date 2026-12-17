"use client";

import { PageTrouble } from "@/app/ui/page-trouble";

/** Every signed-in page without its own (the menu stays on screen). */
export default function AppError({ retry }: { error: unknown; retry: () => void }) {
  return <PageTrouble retry={retry} back={{ href: "/", label: "Back to Home" }} />;
}
