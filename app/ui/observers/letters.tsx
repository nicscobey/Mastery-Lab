"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { followedNames, joinPath, spacedCode, untilText, type MadeInvitation } from "@/lib/observers";
import type { SchoolOffice } from "@/lib/observers-data";

// The letter for someone the school reaches on paper: what STEMwise is, a
// square to scan and the code, one page each. An invitation's code is known
// only while the page that made it is open, so the letters are part of that
// page and only the printer shows them.

type Letter = MadeInvitation & { square: string };

/** `print(list)` opens the browser's print dialog with a letter for each; put `letters` on the page. */
export function useLetters(office: SchoolOffice) {
  const [list, setList] = useState<Letter[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!list) return;
    // After the letters are on the page.
    const frame = requestAnimationFrame(() => {
      window.print();
      setBusy(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [list]);

  const print = async (invitations: MadeInvitation[]) => {
    setBusy(true);
    const origin = window.location.origin;
    setList(await Promise.all(invitations.map(async (i) => ({ ...i, square: await QRCode.toString(origin + joinPath(i.code), { type: "svg", margin: 0, errorCorrectionLevel: "M" }) }))));
  };
  return { print, busy, letters: list && <Letters list={list} office={office} /> };
}

/** "555-0100 or office@school.org"; null until an admin has typed one in. */
export function officeReach(o: SchoolOffice): string | null {
  return [o.phone, o.email].filter(Boolean).join(" or ") || null;
}

function Letters({ list, office }: { list: Letter[]; office: SchoolOffice }) {
  const reach = officeReach(office);
  return (
    <div className="hidden print:block" data-testid="letters">
      {list.map((l) => (
        <article key={l.id} className="break-after-page text-[12pt] leading-relaxed text-black last:break-after-auto" data-testid="letter">
          {office.schoolName && <p className="font-semibold">{office.schoolName}</p>}
          <p className="mt-10">Dear {l.name},</p>
          <p className="mt-4">
            STEMwise is where your students’ classes keep their work, due dates and grades. You’re invited to follow <strong>{followedNames(l)}</strong>. You can see what they see, and you can’t change anything.
          </p>
          <div className="mt-8 flex items-center gap-8 rounded-lg border-2 border-black px-6 py-5">
            <span className="block w-32 shrink-0 [&_svg]:block [&_svg]:h-auto [&_svg]:w-full" role="img" aria-label="A square to scan with a phone" dangerouslySetInnerHTML={{ __html: l.square }} />
            <div>
              <p>
                <strong>1.</strong> Point your phone’s camera at the square.
              </p>
              <p className="mt-2">
                <strong>2.</strong> Or go to <strong>{window.location.host}/join</strong> and enter this code:
              </p>
              <p className="mt-2 font-mono text-[22pt] font-bold tracking-widest">{spacedCode(l.code)}</p>
            </div>
          </div>
          <p className="mt-8">
            The code works once, until <strong>{untilText(l.expiresAt)}</strong>. It’s only for you, so please don’t share it. If someone else should follow {followedNames(l).replace(" and ", " or ")} too, ask us and we’ll send them their own.
          </p>
          <p className="mt-4">Questions, or trouble getting in? Contact the school office{reach ? ` at ${reach}` : ""}.</p>
        </article>
      ))}
    </div>
  );
}
