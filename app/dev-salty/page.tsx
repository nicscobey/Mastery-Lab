import { notFound } from "next/navigation";
import { SaltyPortraitCapture } from "@/app/ui/labs/shell/salty/portrait-capture";

// Development only: Salty's portrait in one mood, without his goggles, for
// making practice's still pictures (scripts/salty-portraits.mjs). Never in a
// production build.
export default function SaltyCapturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <SaltyPortraitCapture />;
}
