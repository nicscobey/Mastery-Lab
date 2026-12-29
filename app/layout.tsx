import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import { Suspense } from "react";
import { ConfirmHost } from "@/app/ui/confirm";
import { EarlyAway } from "@/app/ui/early-away";
import { EarlyTyping } from "@/app/ui/early-typing";
import { MenuCloser } from "@/app/ui/menu";
import { UnlockMacElsewhere } from "@/app/ui/test-lock";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

// The small numbers of formulas and units (CH₄, cm³, 10⁻³). The Geist that
// Google serves leaves most of them out, and the computer's own are too small to
// read. These are Geist's, drawn a third larger; the signs (Cl⁻) are made from its + and −.
const smallNumbers = localFont({
  src: "./fonts/geist-small-digits.woff2",
  weight: "100 900",
  variable: "--font-small-numbers",
  adjustFontFallback: false,
  declarations: [
    { prop: "size-adjust", value: "130%" },
    { prop: "unicode-range", value: "U+B2-B3, U+B9, U+2070-209C" },
  ],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const BLANK = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'/%3E";

export const metadata: Metadata = {
  title: {
    default: "STEMwise",
    template: "%s · STEMwise",
  },
  description:
    "Practice learning objectives with immediate feedback until you are proficient.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${smallNumbers.variable} ${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-white font-sans text-slate-900">
        <ShowsSooner />
        <EarlyTyping />
        <EarlyAway />
        {children}
        <ConfirmHost />
        <MenuCloser />
        <Suspense fallback={null}>
          <UnlockMacElsewhere />
        </Suspense>
      </body>
    </html>
  );
}

/**
 * Safari draws nothing of a page that's still arriving until it has about 200
 * letters or a picture of 32 by 32, so a page that only says "Loading" stayed
 * white until its data came. This blank picture is enough. Nobody sees it, and
 * screen readers skip it (docs/review/safari-shows-sooner.md).
 */
function ShowsSooner() {
  // eslint-disable-next-line @next/next/no-img-element -- blank, and it can't wait for another request
  return <img alt="" aria-hidden="true" width={40} height={40} src={BLANK} className="pointer-events-none fixed left-0 top-0 opacity-0 print:hidden" />;
}
