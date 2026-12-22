import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ConfirmHost } from "@/app/ui/confirm";
import { MenuCloser } from "@/app/ui/menu";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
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
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full bg-white font-sans text-slate-900">
        {children}
        <ConfirmHost />
        <MenuCloser />
      </body>
    </html>
  );
}
