import { PageTop } from "@/app/ui/page-top";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { itemLinkTarget } from "@/lib/item-links";

export const metadata: Metadata = {
  title: "Opening…",
};

// An item link from rich text (lib/item-links.ts): opens the item for whoever
// clicked it, or says plainly why it can't.

export default function GoPage({ params }: PageProps<"/go/[kind]/[id]">) {
  return (
    <main className="mx-auto max-w-xl px-4 pb-12 sm:px-6">
      <Suspense fallback={<p className="text-slate-600">Opening…</p>}>{params.then(({ kind, id }) => <Go kind={kind} id={id} />)}</Suspense>
    </main>
  );
}

async function Go({ kind, id }: { kind: string; id: string }) {
  const user = await requireUser();
  const target = await itemLinkTarget(user.id, kind, id);
  if (target) redirect(target);
  return (
    <>
      <PageTop>
        <h1 className="page-title">This link doesn&apos;t open for you</h1>
      </PageTop>
      <p className="mt-2 text-slate-700">
        {user.isTeacher
          ? "It goes to something that isn't in your classes, or that was removed."
          : "It goes to something that isn't open in your class yet, or that was removed. Ask your teacher."}
      </p>
      <p className="mt-4">
        <Link href="/" className="font-medium text-brand-700 underline">
          Go to Home
        </Link>
      </p>
    </>
  );
}
