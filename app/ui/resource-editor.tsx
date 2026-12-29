"use client";

import { SeeAsStudent } from "@/app/ui/see-as-student";
import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { useFollow, useFollowAfter } from "@/app/ui/use-follow";
import { useCarefulSave } from "@/app/ui/careful-save";
import { FullEditor } from "@/app/ui/editor/full-editor";
import { plainSpec, useHold, type FieldSpec } from "@/app/ui/open-work";
import { textChange } from "@/lib/open-work";
import { SaveStatusPill, SaveStatusProvider, SavedCheck, useAutosave } from "@/app/ui/save-status";
import { useFileUploads } from "@/app/ui/use-file-uploads";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { OverPage } from "@/app/ui/over-page";
import { saveResource, setResourceLinks, setResourcePinned, setResourceVisible } from "@/lib/resource-actions";
import type { FileMap } from "@/lib/rich-render";
import type { LinkableItem } from "@/lib/resources-data";
import { shownKind } from "@/lib/lessons/kind";

// One resource's page for its teacher (docs/resources-design.md §4): title,
// "Resource · Draft / Visible", the saved pill and who can see it, the Full
// editor across the page, and "Show it with" (the items students see it
// beside). A draft saves as it changes; once students can see it, changes
// wait for Save changes (app/ui/save-changes.tsx).

const KIND_LABEL: Record<LinkableItem["kind"] | "lesson", string> = { lesson: "Lesson", practice: "Practice", test: "Assessment", lab: "Lab", video: "Video" };

export function ResourceEditor({
  courseId,
  resourceId,
  title,
  html,
  files,
  visible,
  linkedTo,
  items,
  units,
  breadcrumb,
  previewHref,
  more,
  isNew = false,
  pinned = false,
}: {
  isNew?: boolean;
  /** Pinned to the top of the class page (R4). */
  pinned?: boolean;
  courseId: string;
  resourceId: string;
  title: string;
  html: string;
  files: FileMap;
  visible: boolean;
  linkedTo: string[];
  items: LinkableItem[];
  units: { id: string; title: string }[];
  breadcrumb: ReactNode;
  previewHref: string;
  more: ReactNode;
}) {
  return (
    <SaveStatusProvider>
      <Inner
        courseId={courseId}
        resourceId={resourceId}
        title={title}
        html={html}
        files={files}
        visible={visible}
        linkedTo={linkedTo}
        items={items}
        units={units}
        breadcrumb={breadcrumb}
        previewHref={previewHref}
        more={more}
        isNew={isNew}
        pinned={pinned}
      />
    </SaveStatusProvider>
  );
}

function Inner(props: Parameters<typeof ResourceEditor>[0]) {
  const { courseId, resourceId, breadcrumb, previewHref, more } = props;
  const [shown, setShown] = useState(props.visible);
  const [visibleError, setVisibleError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  // It can be shown or hidden on Units and Materials too.
  useFollow(props.visible, setShown, pending);
  const uploads = useFileUploads(props.files);
  const holdTitle = useHold(textSpec("title", props.title));
  const holdBody = useHold(textSpec("html", props.html));
  const titleSave = useAutosave((t: string) => saveResource(courseId, resourceId, { title: t }), { delay: 600, hold: holdTitle });
  const bodySave = useAutosave(useCarefulSave("resource", courseId, resourceId, props.html), { delay: 1000, hold: holdBody });
  const [titleText, setTitleText] = useState(holdTitle.start);
  const [startHtml] = useState(holdBody.start);
  const titleId = useId();

  const toggle = () => {
    const next = !shown;
    setVisibleError(null);
    start(async () => {
      const res = await setResourceVisible(courseId, resourceId, next);
      if (res.error) setVisibleError(res.error);
      else setShown(next);
    });
  };

  return (
    <div className="space-y-6">
      <header className="page-top pt-3 pb-3 lg:sticky lg:-top-12 lg:z-[26] lg:pointer-coarse:-top-15" data-testid="resource-header">
        {breadcrumb}
        <div className="mt-2 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
            <label htmlFor={titleId} className="sr-only">
              Resource title
            </label>
            <input
              id={titleId}
              value={titleText}
              maxLength={200}
              onChange={(e) => {
                setTitleText(e.target.value);
                if (e.target.value.trim()) titleSave.schedule(e.target.value);
              }}
              onBlur={() => titleText.trim() && titleSave.saveNow()}
              className="title-input flex-1 sm:min-w-64"
              autoFocus={props.isNew}
              onFocus={(e) => props.isNew && e.currentTarget.select()}
              data-testid="resource-title"
            />
            <span
              className={`rounded-md px-2 py-0.5 text-xs font-semibold ${shown ? "bg-brand-50 text-brand-800" : "bg-slate-100 text-slate-700"}`}
              data-testid="resource-status"
            >
              Resource · {shown ? "Visible" : "Draft"}
            </span>
            <SaveStatusPill audience={"Students can’t see this draft"} />
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Link href={previewHref} className={secondaryButtonClass} data-testid="resource-preview">
              Preview as student
            </Link>
            <SeeAsStudent />
            <button
              type="button"
              className={shown ? secondaryButtonClass : primaryButtonClass}
              onClick={toggle}
              disabled={pending} aria-busy={pending}
              data-testid="resource-visible"
            >
              {pending ? (shown ? "Moving to draft…" : "Showing…") : shown ? "Back to draft" : "Show to students"}
            </button>
            {more}
          </div>
        </div>
        {!titleText.trim() && (
          <p className="mt-1 text-sm text-red-700" role="alert">
            Give the resource a title. Until then the last title stays.
          </p>
        )}
        <div className="min-h-5">
          <SavedCheck state={titleSave.state} error={titleSave.error} />
        </div>
        {visibleError && (
          <p className="mt-1 text-sm text-red-700" role="alert" data-testid="resource-visible-error">
            {visibleError}
          </p>
        )}
        <OverPage />
      </header>

      <section aria-label="Resource text" data-testid="resource-body">
        <FullEditor
          level="full"
          label="Resource"
          value={startHtml}
          onChange={(h) => bodySave.schedule(h)}
          onBlur={() => bodySave.saveNow()}
          placeholder="Notes, a study guide, a how-to… Use headings: long resources get a table of contents."
          testId="resource-editor"
          files={uploads}
        />
        <div className="mt-1 min-h-5">
          <SavedCheck state={bodySave.state} error={bodySave.error} />
        </div>
      </section>

      <PinField courseId={courseId} resourceId={resourceId} initial={props.pinned ?? false} />

      <ShowWith courseId={courseId} resourceId={resourceId} initial={props.linkedTo} items={props.items} units={props.units} />
    </div>
  );
}

const textSpec = (part: "title" | "html", saved: string): FieldSpec<string> => ({
  key: part,
  op: "text",
  saved,
  send: (v) => ({ [part]: v }),
  read: (sent) => (sent as Record<string, string>)[part],
  lines: (was, now) => (part === "title" ? [{ label: "Title", was, now }] : textChange("Text", was, now)),
});

/** "Pin to the top of the class page": for class-wide resources (a supply list, a safety contract). */
function PinField({ courseId, resourceId, initial }: { courseId: string; resourceId: string; initial: boolean }) {
  const hold = useHold(plainSpec("pinned", "Pin to the top of the class page", initial, (v) => (v ? "Pinned" : "Not pinned")));
  const [pinned, setPinned] = useState(hold.start);
  const save = useAutosave((v: boolean) => setResourcePinned(courseId, resourceId, v), { delay: 0, hold });
  return (
    <section className="panel px-5 py-4" data-testid="pin-field">
      <label className="flex min-h-11 cursor-pointer items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 size-4"
          checked={pinned}
          onChange={(e) => {
            setPinned(e.target.checked);
            save.schedule(e.target.checked);
          }}
          data-testid="resource-pinned"
        />
        <span>
          <span className="font-medium text-slate-900">Pin to the top of the class page</span>
          <span className="block text-sm text-slate-600">
            For something the whole class needs all year, like a supply list or a safety contract. Students see it there once it&rsquo;s visible.
          </span>
        </span>
      </label>
      <div className="min-h-5">
        <SavedCheck state={save.state} error={save.error} />
      </div>
    </section>
  );
}

/** "Show it with": a checklist of the class's items, grouped by unit. */
function ShowWith({
  courseId,
  resourceId,
  initial,
  items,
  units,
}: {
  courseId: string;
  resourceId: string;
  initial: string[];
  items: LinkableItem[];
  units: { id: string; title: string }[];
}) {
  const names = (ids: string[]) => ids.map((x) => items.find((i) => i.activityId === x)?.title ?? "Another item").join(", ") || "Nothing";
  const hold = useHold({ ...plainSpec<string[]>("links", "Show it with", initial, names), parts: true });
  const [chosen, setChosen] = useState<string[]>(hold.start);
  // The list the ticks not saved yet were made on: what another window ticked since stays.
  const madeOn = useRef(chosen);
  const save = useAutosave((ids: string[]) => setResourceLinks(courseId, resourceId, ids, madeOn.current), {
    delay: 300,
    hold: { ...hold, put: (ids) => hold.put(ids, madeOn.current) },
  });
  const settled = save.state === "idle" || save.state === "saved";
  useFollowAfter(initial, setChosen, !settled || hold.edit !== undefined);
  const live = items.filter((i) => !i.archived || initial.includes(i.activityId));
  const groups = [...units.map((u) => ({ id: u.id as string | null, title: u.title })), { id: null, title: "No unit" }]
    .map((g) => ({ ...g, items: live.filter((i) => i.unitId === g.id) }))
    .filter((g) => g.items.length > 0);

  return (
    <section className="panel" aria-labelledby="show-with-title" data-testid="show-with">
      <div className="bar px-5 py-4">
        <h2 id="show-with-title" className="text-xl font-bold">
          Show it with
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Students see a link to this resource on each item you tick: &ldquo;Stuck? Review&rdquo; on practice, &ldquo;Study first&rdquo; before an assessment, and
          beside the item on their Home. It shows only once the resource is visible.
        </p>
      </div>
      {groups.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-600">This class has no practice, assessments, lessons, labs or videos yet.</p>
      ) : (
        <div className="divide-y divide-slate-100">
          {groups.map((g) => (
            <fieldset key={g.id ?? "none"} className="px-5 py-3">
              <legend className="text-sm font-medium text-slate-700">{g.title}</legend>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {g.items.map((i) => (
                  <li key={i.activityId}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-2 text-sm hover:bg-slate-50">
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={chosen.includes(i.activityId)}
                        onChange={(e) => {
                          const next = e.target.checked ? [...chosen, i.activityId] : chosen.filter((x) => x !== i.activityId);
                          if (settled) madeOn.current = chosen;
                          setChosen(next);
                          save.schedule(next);
                        }}
                        data-testid="show-with-item"
                      />
                      <span className="min-w-0 flex-1 truncate text-slate-900">{i.title}</span>
                      <span className="shrink-0 text-xs text-slate-500">
                        {KIND_LABEL[shownKind(i)]}
                        {i.archived ? " · Archived" : ""}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
          ))}
        </div>
      )}
      <div className="min-h-5 px-5 pb-3">
        <SavedCheck state={save.state} error={save.error} />
      </div>
    </section>
  );
}
