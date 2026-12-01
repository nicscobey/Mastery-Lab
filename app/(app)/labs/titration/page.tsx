import type { Metadata } from "next";
import { Card } from "@/app/ui/card";

export const metadata: Metadata = {
  title: "Titration Lab",
};

// Placeholder for Salty's titration lab (docs/titration-lab.md). Inside the
// signed-in layout; the proxy sends signed-out visitors to /login. Not in
// the navigation yet.
export default function TitrationLabPage() {
  return (
    <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Titration Lab</h1>
      <Card className="mt-6 p-6">
        <p className="text-slate-600">Coming soon: Salty&rsquo;s titration lab.</p>
      </Card>
    </main>
  );
}
