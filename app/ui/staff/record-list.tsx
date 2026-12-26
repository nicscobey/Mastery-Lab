import { LocalTime } from "@/app/ui/local-time";
import { recordText, type StaffNote } from "@/lib/staff";

/** Everything staff did, newest first. Nobody can change it. */
export function RecordList({ notes }: { notes: StaffNote[] }) {
  if (notes.length === 0) return <p className="px-4 py-3 text-sm text-slate-600">Nothing yet.</p>;
  return (
    <ul className="divide-y divide-slate-200 text-sm" data-testid="staff-record">
      {notes.map((n) => (
        <li key={n.id} className="px-4 py-2.5">
          <p className="wrap-anywhere">{recordText(n)}</p>
          <p className="text-slate-600">
            {n.who ?? "Someone who left"} · <LocalTime value={n.at} />
          </p>
        </li>
      ))}
    </ul>
  );
}
