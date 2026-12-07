import Link from "next/link";
import { Card } from "@/app/ui/card";

/** Shown instead of a "new practice / skill" form when the teacher has no open class. */
export function NeedsClass() {
  return (
    <Card className="mt-6 p-6">
      <p className="text-sm text-slate-600">Practice and skills belong to a class. Create a class first.</p>
      <Link href="/classes/new" className="mt-3 inline-block text-sm font-medium text-brand-700 hover:text-brand-800">
        New class
      </Link>
    </Card>
  );
}
