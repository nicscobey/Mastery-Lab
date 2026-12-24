"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Card } from "@/app/ui/card";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { inputClass, primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { saveContact, type OverviewResult } from "@/lib/class-overview-actions";
import { OFFICE_HOURS_MAX, ROOM_MAX, type Contact, type ContactFields } from "@/lib/class-overview";
import { TRY_AGAIN } from "@/lib/db-errors";

/**
 * How students and observers reach the teacher. They see it as soon as it's
 * saved, so it waits for the Save button (docs/ux-principles.md §5).
 */
export function ContactForm({ courseId, contact, everywhere, ownDetails, own }: { courseId: string; contact: Contact; everywhere: boolean; ownDetails: string[]; /** Off: a class someone else made, where one set of details serves everywhere. */ own: boolean }) {
  const id = useId();
  const router = useRouter();
  const [saved, setSaved] = useState<ContactFields>({
    email: contact.email ?? "",
    room: contact.room,
    officeHours: contact.officeHours,
    bookingUrl: contact.bookingUrl ?? "",
    noteHtml: contact.noteHtml,
    everywhere,
  });
  const [now, setNow] = useState(saved);
  /** The editor keeps its own text, so Cancel starts a new one. */
  const [round, setRound] = useState(0);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<{ error: string; field?: string } | null>(null);
  const changed = (Object.keys(saved) as (keyof ContactFields)[]).some((k) => saved[k] !== now[k]);

  const put = (part: Partial<ContactFields>) => {
    setNow((cur) => ({ ...cur, ...part }));
    setDone(false);
    setProblem(null);
  };
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem(null);
    const result: OverviewResult = await saveContact(courseId, now).catch(() => ({ error: TRY_AGAIN }));
    setSaving(false);
    if ("error" in result) return setProblem(result);
    setSaved(now);
    setDone(true);
    router.refresh();
  }
  const field = (name: "email" | "room" | "officeHours" | "bookingUrl", label: string, more: React.InputHTMLAttributes<HTMLInputElement> & { hint?: string } = {}) => {
    const { hint, ...rest } = more;
    return (
      <label className="block text-sm font-medium text-slate-700">
        {label}
        {hint && <span className="font-normal text-slate-600"> · {hint}</span>}
        <input
          value={now[name]}
          onChange={(e) => put({ [name]: e.target.value })}
          className={`${inputClass} font-normal`}
          aria-invalid={problem?.field === name || undefined}
          aria-describedby={problem?.field === name ? `${id}-problem` : undefined}
          autoComplete="off"
          {...rest}
        />
      </label>
    );
  };

  return (
    <Card title="Your contact details">
      <form onSubmit={save} className="space-y-3 px-5 py-4" data-testid="contact-form" noValidate>
        <p className="text-sm text-slate-600">
          Students and observers see these under your name, <strong>{contact.name}</strong>.
        </p>
        {field("email", "Email", { type: "email", hint: "empty shows none", maxLength: 254 })}
        {field("room", "Room", { maxLength: ROOM_MAX })}
        {field("officeHours", "Office hours", { maxLength: OFFICE_HOURS_MAX })}
        {field("bookingUrl", "Link to book a time", { type: "url", hint: "optional", placeholder: "https://" })}
        <FullEditor key={round} level="short" compact label="A short note (optional)" value={saved.noteHtml} onChange={(noteHtml) => put({ noteHtml })} testId="contact-note" />
        {own && <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" checked={now.everywhere} onChange={(e) => put({ everywhere: e.target.checked })} className="mt-0.5 size-4 accent-navy" />
          <span>Use these in all my classes</span>
        </label>}
        {now.everywhere && ownDetails.length > 0 && (
          <p className="text-sm text-slate-700" data-testid="replaces-note">
            This replaces the separate details in {ownDetails.join(" and ")}.
          </p>
        )}
        {problem && (
          <p id={`${id}-problem`} role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {problem.error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={primaryButtonClass} disabled={saving || !changed} aria-busy={saving}>
            {saving ? "Saving…" : "Save"}
          </button>
          {changed && !saving && (
            <button
              type="button"
              className={secondaryButtonClass}
              onClick={() => {
                setNow(saved);
                setProblem(null);
                setRound((n) => n + 1);
              }}
            >
              Cancel
            </button>
          )}
          <span role="status" className="text-sm text-slate-700" data-testid="contact-state">
            {changed ? "Not saved yet" : done ? "✓ Saved. Students and observers see it now." : ""}
          </span>
        </div>
      </form>
    </Card>
  );
}
