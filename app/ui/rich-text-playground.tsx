"use client";

import { useState } from "react";
import { secondaryButtonClass } from "@/app/ui/form-styles";
import { RichText } from "@/app/ui/rich-text";
import { RichTextEditor } from "@/app/ui/rich-text-editor";
import { SavedCheck, SaveStatusPill, SaveStatusProvider, useAutosave } from "@/app/ui/save-status";
import { ToastProvider, useToast } from "@/app/ui/toast";
import { saveRichTextForTest } from "@/lib/dev-actions";

// The test-only page's content (app/(app)/dev/rich-text): the editor saving as
// you type, what the server kept, and what students would see.

export function RichTextPlayground() {
  return (
    <ToastProvider>
      <SaveStatusProvider>
        <Playground />
      </SaveStatusProvider>
    </ToastProvider>
  );
}

function Playground() {
  const toast = useToast();
  const [saved, setSaved] = useState("");
  const save = useAutosave(async (html: string) => {
    const result = await saveRichTextForTest(html);
    if (result.error) return { error: result.error, retry: result.retry };
    setSaved(result.html ?? "");
  });
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Rich text (test page)</h1>
        <SaveStatusPill audience="Only you can see this draft" />
      </div>
      <div>
        <RichTextEditor label="Instructions" value="" placeholder="What students should know before they start" onChange={(html) => save.schedule(html)} testId="editor" />
        <SavedCheck state={save.state} error={save.error} className="mt-1 inline-block" />
      </div>
      <section>
        <h2 className="text-sm font-semibold text-slate-900">What students see</h2>
        <div className="mt-2 rounded-lg border border-slate-200 bg-white p-4">
          <RichText html={saved} testId="preview" />
        </div>
        <pre data-testid="saved-html" className="mt-2 overflow-x-auto rounded bg-slate-50 p-2 text-xs whitespace-pre-wrap text-slate-600">
          {saved}
        </pre>
      </section>
      <button type="button" className={secondaryButtonClass} onClick={() => toast({ message: "Skill removed.", undo: () => toast({ message: "Undone." }) })}>
        Show a toast with Undo
      </button>
    </div>
  );
}
