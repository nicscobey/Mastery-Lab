import { CopyButton } from "@/app/ui/copy-button";
import { LocalTime } from "@/app/ui/local-time";
import type { MyFamily, StudentObservers } from "@/lib/family-view";

const foot = "border-t border-itemline px-4 py-3 text-sm text-slate-700";

function Invited({ list }: { list: MyFamily["invited"] }) {
  return list.map((p, i) => (
    <li key={i} className="px-4 py-3">
      <p className="font-semibold wrap-anywhere">{p.name}</p>
      <p className="text-slate-600">
        Invited <LocalTime value={p.invitedAt} monthDay />, hasn’t joined yet
      </p>
    </li>
  ));
}

/** Profile › Who can see my work: a student looks, the school office changes. */
export function WhoCanSee({ family }: { family: MyFamily }) {
  const none = family.parents.length + family.invited.length === 0;
  return (
    <div data-testid="family-access">
      {none ? (
        <p className="px-4 py-3 text-sm text-slate-600">No observers. The school office can invite a parent, guardian or tutor to follow you.</p>
      ) : (
        <ul className="divide-y divide-slate-200 text-sm" data-testid="family-parents">
          {family.parents.map((p, i) => (
            <li key={i} className="px-4 py-3">
              <p className="font-semibold wrap-anywhere">{p.name}</p>
              <p className="text-slate-600">
                since <LocalTime value={p.linkedAt} monthDay />
              </p>
            </li>
          ))}
          <Invited list={family.invited} />
        </ul>
      )}
      <p className={foot}>
        {none ? "An observer sees what you see" : "They see what you see"}: your classes, what’s due, your scores and your grades. They can’t change anything. The school office adds and removes people.
      </p>
    </div>
  );
}

/** On a student's page, for their teacher: who follows them, with an email to write to. */
export function StudentFollowers({ observers, firstName }: { observers: StudentObservers; firstName: string }) {
  if (observers.joined.length + observers.invited.length === 0) return <p className="px-4 py-3 text-sm text-slate-600">Nobody follows {firstName}. The school office invites observers.</p>;
  return (
    <>
      <ul className="divide-y divide-slate-200 text-sm">
        {observers.joined.map((p) => (
          <li key={p.email} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="font-semibold wrap-anywhere">{p.name}</p>
              <p className="text-slate-600 wrap-anywhere">
                {p.email} · joined <LocalTime value={p.linkedAt} monthDay />
              </p>
            </div>
            <CopyButton label="Copy email" text={p.email} />
          </li>
        ))}
        <Invited list={observers.invited} />
      </ul>
      <p className={foot}>They see what {firstName} sees. The school office adds and removes people.</p>
    </>
  );
}
