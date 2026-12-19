// "Message N" (docs/review/message-students.md; roadmap item 6): opens a new
// email to students, in Gmail or the computer's email app. Nothing is sent
// until the teacher presses Send there. Students go in Bcc, so they don't see
// each other's addresses. Never put grades or scores in the subject: the
// link is kept in the browser's history.

/** Past this, a link may be cut short by the browser or Gmail: copy the emails instead. */
export const MAX_LINK = 1900;

const unique = (emails: string[]) => [...new Set(emails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes("@")))];

/** Gmail's new-message window, in the teacher's own account when we know it. */
export function gmailLink(bcc: string[], subject: string, from: string | null): string {
  const account = from ? `u/${encodeURIComponent(from)}/` : "";
  return `https://mail.google.com/mail/${account}?view=cm&fs=1&bcc=${encodeURIComponent(unique(bcc).join(","))}&su=${encodeURIComponent(subject)}`;
}

/** The computer's own email app. */
export function mailtoLink(bcc: string[], subject: string): string {
  return `mailto:?bcc=${encodeURIComponent(unique(bcc).join(","))}&subject=${encodeURIComponent(subject)}`;
}

/** What "Message N" can offer for these students. */
export function messagePlan(students: { name: string; email: string | null }[], subject: string, from: string | null) {
  const emails = unique(students.flatMap((s) => (s.email ? [s.email] : [])));
  const missing = students.filter((s) => !s.email).map((s) => s.name);
  const gmail = emails.length ? gmailLink(emails, subject, from) : null;
  const mailto = emails.length ? mailtoLink(emails, subject) : null;
  const tooLong = gmail !== null && gmail.length > MAX_LINK;
  return { emails, missing, gmail: tooLong ? null : gmail, mailto: tooLong ? null : mailto, tooLong };
}
