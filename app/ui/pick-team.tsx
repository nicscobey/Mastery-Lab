"use client";

import { useId, useState } from "react";
import { useTransition } from "@/app/ui/use-transition";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { LocalTime } from "@/app/ui/local-time";
import { Message } from "@/app/ui/message";
import { spotsLeft, type TeamsToPick } from "@/lib/my-groups";
import { pickTeam } from "@/lib/team-actions";

// "Pick your team" for a student (docs/some-students-design.md §4).

export function PickTeam({ data, me }: { data: TeamsToPick; me: string }) {
  const id = useId();
  const [busy, start] = useTransition();
  const [starting, setStarting] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mine = data.teams.find((t) => t.id === data.mine);
  const pick = (teamId: string | null, newName: string | null = null) =>
    start(async () => {
      setError(null);
      try {
        const r = await pickTeam(data.courseId, data.setId, teamId, newName);
        if (r.error) return setError(r.error);
        setStarting(false);
        setName("");
      } catch {
        setError("Couldn't reach STEMwise. Check your connection, then try again.");
      }
    });
  const until = <LocalTime value={data.until} weekday />;

  return (
    <div className="max-w-2xl space-y-4" aria-busy={busy}>
      {mine ? (
        <Message kind="good" role="status">
          <p className="font-semibold">
            You’re on {mine.name}. {data.open && <>You can switch until {until}.</>}
          </p>
        </Message>
      ) : (
        <Message kind="info">
          {data.open ? (
            <p>
              Pick by <span className="font-semibold">{until}</span>. After that, {data.teacher} places anyone who’s left.
            </p>
          ) : (
            <p>The time to pick a team has passed. {data.teacher} places anyone who’s left.</p>
          )}
        </Message>
      )}
      {error && (
        <Message kind="bad" role="alert">
          {error}
        </Message>
      )}
      {data.teams.map((t) => {
        const on = t.id === data.mine;
        return (
          <section key={t.id} className="panel px-4 py-3" aria-labelledby={`${id}-${t.id}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h2 id={`${id}-${t.id}`} className="min-w-0 text-base font-bold [overflow-wrap:anywhere]">
                {t.name}
              </h2>
              <p className="shrink-0 text-sm font-semibold">{spotsLeft(t.members.length, data.max)}</p>
            </div>
            <p className="mt-1 text-sm text-slate-700">{t.members.length === 0 ? "Nobody yet" : t.members.map((m) => (on && m === me ? "you" : m)).join(", ")}</p>
            {data.open && !on && t.members.length < data.max && (
              <button type="button" className={`${secondaryButtonClass} mt-3 w-full`} disabled={busy} aria-label={`${mine ? "Switch to" : "Join"} ${t.name}`} onClick={() => pick(t.id)}>
                {mine ? "Switch to this team" : "Join"}
              </button>
            )}
            {data.open && on && (
              <button type="button" className="btn btn-remove mt-3 w-full" disabled={busy} onClick={() => pick(null)}>
                Leave this team
              </button>
            )}
          </section>
        );
      })}
      {data.teams.length === 0 && <p className="text-sm text-slate-700">{data.open ? "No teams yet. Start the first one." : "There are no teams yet."}</p>}
      {data.open &&
        (starting ? (
          <form
            className="panel space-y-3 px-4 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) pick(null, name.trim());
            }}
          >
            <label className="block text-sm font-semibold" htmlFor={`${id}-new`}>
              Name of the new team
            </label>
            <input id={`${id}-new`} autoFocus className="box-input w-full px-3" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            <div className="flex gap-2">
              <button type="submit" className={`${primaryButtonClass} flex-1`} disabled={busy || !name.trim()}>
                Start it
              </button>
              <button type="button" className={secondaryButtonClass} onClick={() => setStarting(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className={`${secondaryButtonClass} w-full`} disabled={busy} onClick={() => setStarting(true)}>
            Start a new team
          </button>
        ))}
    </div>
  );
}
