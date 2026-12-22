"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { inputClass } from "@/app/ui/form-styles";
import { ToastProvider, useToast } from "@/app/ui/toast";
import { saveItemCategory } from "@/lib/class-grade-actions";

type Item = { activityId: string; title: string };
type Props = { courseId: string; items: Item[]; categories: { id: string; name: string }[] };

/**
 * Graded items that don't count in the class grade because they're in no
 * category, each with its fix beside it (docs/class-grade-design.md).
 */
export function UncategorizedItems(props: Props) {
  // The provider stays when the last item is fixed, so its toast can still show.
  return (
    <ToastProvider>
      {props.items.length > 0 && <Notice {...props} />}
    </ToastProvider>
  );
}

function Notice({ courseId, items, categories }: Props) {
  const n = items.length;
  return (
    <details className="rounded-xl border border-amber-300 bg-amber-50 px-5 py-3 text-sm text-slate-800" data-testid="uncategorized">
      <summary className="cursor-pointer font-medium text-amber-900">
        {n === 1 ? "1 graded item isn’t" : `${n} graded items aren’t`} in the class grade: no category
      </summary>
      <p className="mt-2 text-slate-700">Every graded item needs a category. Pick one and it counts right away.</p>
      <ul className="mt-2 space-y-2">
        {items.map((i) => (
          <Row key={i.activityId} item={i} courseId={courseId} categories={categories} />
        ))}
      </ul>
    </details>
  );
}

function Row({ item, courseId, categories }: { item: Item; courseId: string; categories: Props["categories"] }) {
  const id = useId();
  const router = useRouter();
  const toast = useToast();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, start] = useTransition();
  const pick = (categoryId: string) => {
    if (!categoryId) return;
    setValue(categoryId);
    setError(null);
    start(async () => {
      const result = await saveItemCategory(courseId, item.activityId, categoryId).catch(() => ({
        error: "Not saved. Check your connection and pick it again.",
      }));
      if (result.error) {
        setValue("");
        setError(result.error);
        return;
      }
      toast({
        message: `“${item.title}” now counts in ${categories.find((c) => c.id === categoryId)?.name}. You can change that on its own page.`,
      });
      router.refresh();
    });
  };
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <label htmlFor={id} className="w-64 max-w-full truncate">
        {item.title}
      </label>
      <div className="w-48">
        <select id={id} className={inputClass} value={value} disabled={saving} onChange={(e) => pick(e.target.value)}>
          <option value="">Choose a category</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {saving && <span className="text-slate-600">Saving…</span>}
      {error && (
        <span role="alert" className="basis-full text-red-700">
          {error}
        </span>
      )}
    </li>
  );
}
