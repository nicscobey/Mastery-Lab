import Link from "next/link";
import { notFound } from "next/navigation";
import { ObservedSubPage } from "@/app/ui/observers/observed-page";
import { PageTop, backLinkClass } from "@/app/ui/page-top";
import { AttendanceDates, ConductDates } from "@/app/ui/record/dates";
import { RecordFrom } from "@/app/ui/record/record-note";
import { requireUser } from "@/lib/auth";
import { isUuid } from "@/lib/classes";
import { whose } from "@/lib/class-overview";
import { getSchoolOffice } from "@/lib/observers-data";
import { spanName, throughText, type StudentRecord } from "@/lib/student-record";
import { getMissedDays, getStudentRecord } from "@/lib/student-record-data";

// Attendance and conduct, every date: an observer's page about a student, and
// the student's own (docs/attendance-conduct-design.md). "Not found" when
// there are no records or they aren't this person's to see: a tutor's conduct
// page is the same as one that doesn't exist.

type Kind = "attendance" | "conduct";
type Search = Promise<Record<string, string | string[] | undefined>>;

const titles = { attendance: "attendance", conduct: "conduct reports" } as const;

async function recordFor(studentId: string, kind: Kind): Promise<StudentRecord> {
  const r = isUuid(studentId) ? await getStudentRecord(studentId) : null;
  if (!r || (kind === "conduct" && !r.conduct)) notFound();
  return r;
}

function Say({ r, kind }: { r: StudentRecord; kind: Kind }) {
  return (
    <>
      {spanName(r)}, newest first. {kind === "attendance" ? `Attendance through ${throughText(r.through)}: today’s shows tomorrow, once the school has checked it.` : "A report shows once home has been contacted."} <RecordFrom r={r} />
    </>
  );
}

async function Dates({ r, kind, student, studentId, search }: { r: StudentRecord; kind: Kind; student: { id: string; name: string } | null; studentId: string; search: Search }) {
  const [query, missed, office] = await Promise.all([search, kind === "attendance" ? getMissedDays(studentId) : [], getSchoolOffice()]);
  const start = typeof query.class === "string" ? query.class : null;
  // The key: another student, or another class's link, starts over.
  const key = `${studentId}:${start}`;
  return (
    <>
      {kind === "attendance" ? <AttendanceDates key={key} record={r} student={student} start={start} missed={missed} /> : <ConductDates key={key} record={r} start={start} />}
      <p className="text-sm text-slate-900">
        Does something look wrong? The school office can fix it{r.source === "blackbaud" && " in Blackbaud"}
        {office.phone || office.email ? (
          <>
            : <strong className="wrap-anywhere">{[office.phone, office.email].filter(Boolean).join(" or ")}</strong>.
          </>
        ) : (
          "."
        )}
      </p>
    </>
  );
}

/** For an observer. */
export async function ObservedRecordPage({ studentId, kind, search }: { studentId: string; kind: Kind; search: Search }) {
  await requireUser();
  const r = await recordFor(studentId, kind);
  return (
    <ObservedSubPage studentId={studentId} page={kind} title={(v) => `${whose(v.name)} ${titles[kind]}`} say={<Say r={r} kind={kind} />}>
      {(v) => <Dates r={r} kind={kind} student={{ id: studentId, name: v.name }} studentId={studentId} search={search} />}
    </ObservedSubPage>
  );
}

/** The student's own. */
export async function MyRecordPage({ kind, search }: { kind: Kind; search: Search }) {
  const user = await requireUser();
  const r = await recordFor(user.id, kind);
  return (
    <div data-testid="my-record">
      <PageTop>
        <Link href="/" className={backLinkClass}>
          ← Home
        </Link>
        <h1 className="page-title">My {titles[kind]}</h1>
        <p className="mt-1 text-sm text-slate-600">
          <Say r={r} kind={kind} />
        </p>
      </PageTop>
      <div className="space-y-4">
        <Dates r={r} kind={kind} student={null} studentId={user.id} search={search} />
      </div>
    </div>
  );
}
