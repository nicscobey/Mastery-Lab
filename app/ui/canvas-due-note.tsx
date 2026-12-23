import { LocalTime } from "@/app/ui/local-time";

/** Says where a Due that's already filled in came from (lib/canvas-due.ts). */
export function CanvasDueNote({ dueAt }: { dueAt: string }) {
  return (
    <p className="text-sm text-slate-600" data-testid="canvas-due">
      Due is filled in from Canvas: <LocalTime value={dueAt} />. Change it if you need to.
    </p>
  );
}
