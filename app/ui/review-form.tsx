"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { useActionState } from "@/app/ui/use-action-state";
import { ClassChoice, type ClassChoiceOption } from "@/app/ui/class-choice";
import { inputClass, primaryButtonClass } from "@/app/ui/form-styles";
import { useFreshAfterSubmit } from "@/app/ui/use-fresh-after-submit";
import { saveReview } from "@/lib/review-actions";

type Review = { id: string; title: string; description: string | null };
type Placement = {
  classes: ClassChoiceOption[];
  courseId: string | null;
  unitId: string | null;
  cancelHref: string;
  submitLabel?: string;
};

/** Editing a practice (`review` and `cancelHref`), or (with `placement`) creating one in a class. */
export function ReviewForm(props: { review: Review; cancelHref: string } | { review?: undefined; placement: Placement }) {
  const { generation, markSubmitted } = useFreshAfterSubmit();
  return (
    <ReviewFields
      key={generation}
      review={props.review}
      placement={props.review ? undefined : props.placement}
      cancelHref={props.review ? props.cancelHref : props.placement.cancelHref}
      onSubmit={markSubmitted}
    />
  );
}

function ReviewFields({
  review,
  placement,
  cancelHref,
  onSubmit,
}: {
  review?: Review;
  placement?: Placement;
  cancelHref: string;
  onSubmit: () => void;
}) {
  const id = useId();
  const [state, action, pending] = useActionState(saveReview.bind(null, review?.id ?? null), undefined);
  // Controlled, so a server-side error doesn't wipe what was typed.
  const [title, setTitle] = useState(review?.title ?? "");
  const [description, setDescription] = useState(review?.description ?? "");

  return (
    <form action={action} onSubmit={onSubmit} className="space-y-4">
      {!review && placement && (
        <ClassChoice classes={placement.classes} courseId={placement.courseId} unitId={placement.unitId} />
      )}
      <div>
        <label htmlFor={`${id}-title`} className="block text-sm font-medium text-slate-700">
          Title
        </label>
        <input
          id={`${id}-title`}
          name="title"
          type="text"
          required
          maxLength={200}
          placeholder="e.g. Unit 3: The mole"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={inputClass}
        />
      </div>
      <div>
        <label htmlFor={`${id}-description`} className="block text-sm font-medium text-slate-700">
          Description <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <textarea
          id={`${id}-description`}
          name="description"
          rows={3}
          maxLength={2000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={inputClass}
        />
      </div>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} aria-busy={pending} className={primaryButtonClass}>
          {pending ? "Saving…" : review ? "Save changes" : (placement?.submitLabel ?? "Create practice")}
        </button>
        <Link href={cancelHref} className="btn btn-plain">
          Cancel
        </Link>
      </div>
    </form>
  );
}
