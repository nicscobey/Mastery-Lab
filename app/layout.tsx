import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import localFont from "next/font/local";
import { ConfirmHost } from "@/app/ui/confirm";
import { EarlyTyping } from "@/app/ui/early-typing";
import { MenuCloser } from "@/app/ui/menu";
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
        <EarlyTyping />
        {children}
        <ConfirmHost />
        <MenuCloser />
      </body>
    </html>
  );
}
