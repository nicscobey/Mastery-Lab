import Link from "next/link";
import { Card } from "@/app/ui/card";

export function StudentHome({ displayName }: { displayName: string }) {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
        Welcome, {displayName}
      </h1>
      <p className="mt-2 max-w-xl text-slate-600">
        Your classes and practice reviews will appear here.
      </p>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        <Card className="p-6">
          <h2 className="text-base font-semibold text-slate-900">
            Join a class
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Your teacher will give you an 8-character class code. Joining
            classes is coming in the next update.
          </p>
        </Card>
        <Card className="p-6">
          <h2 className="text-base font-semibold text-slate-900">
            Are you a teacher?
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Teacher accounts are by invitation. If you received an invitation
            code, redeem it to unlock teacher tools.
          </p>
          <Link
            href="/invite"
            className="mt-4 inline-block text-sm font-medium text-indigo-700 hover:text-indigo-800"
          >
            Redeem a teacher invitation &rarr;
          </Link>
        </Card>
      </div>
    </>
  );
}
