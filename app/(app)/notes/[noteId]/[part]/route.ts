import { NextResponse } from "next/server";
import { PARTS } from "@/lib/notes";
import { notesFileUrl } from "@/lib/notes-data";

/** An uploaded file from notes, opened by itself (Present): a link made for whoever asks, if they may open it. */
export async function GET(_request: Request, { params }: RouteContext<"/notes/[noteId]/[part]">) {
  const { noteId, part } = await params;
  const known = PARTS.find((p) => p.id === part);
  const url = known && (await notesFileUrl(noteId, known.id));
  if (!url) return new NextResponse("This file can't be opened. Go back to STEMwise and try again.", { status: 404 });
  return NextResponse.redirect(url, { status: 302, headers: { "cache-control": "no-store" } });
}
