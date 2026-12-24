import { getSchoolOffice } from "@/lib/observers-data";

const strong = "font-semibold text-slate-900";

/** "No code? Contact the school office at 555-0100 or office@school.org." */
export async function OfficeLine({ before }: { before: string }) {
  const { phone, email } = await getSchoolOffice();
  return (
    <p className="text-slate-600">
      {before} Contact the school office{(phone || email) && " at "}
      {phone && <span className={`${strong} whitespace-nowrap`}>{phone}</span>}
      {phone && email && " or "}
      {email && (
        <a href={`mailto:${email}`} className={`${strong} underline underline-offset-2 wrap-anywhere`}>
          {email}
        </a>
      )}
      .
    </p>
  );
}

/** The office's phone and email in a box, for someone who can't get in. */
export async function OfficeBox() {
  const { phone, email } = await getSchoolOffice();
  return (
    <div className="rounded-lg border border-itemline bg-slate-50 px-4 py-3 text-sm" data-testid="office-box">
      <p>Following a student? The school office can give you a new way in, by phone or in person.</p>
      {phone && <p className="mt-1 font-semibold">{phone}</p>}
      {email && (
        <a href={`mailto:${email}`} className="font-semibold underline underline-offset-2 wrap-anywhere">
          {email}
        </a>
      )}
    </div>
  );
}
