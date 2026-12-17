import { after, NextResponse, type NextRequest } from "next/server";
import { jobClient, runCourseImport } from "@/lib/canvas-course/job";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// A Canvas course import's progress (GET) and its background job (POST).
// POST answers at once and works afterwards (Next's after()), so the teacher
// can leave the page. The job runs with the teacher's own access token, so the
// database decides what it may touch. Asking twice is harmless: the database
// gives an import to one job at a time.

export const maxDuration = 300;

const noStore = { headers: { "cache-control": "no-store" } };

export async function GET(_request: NextRequest, { params }: { params: Promise<{ importId: string }> }) {
  const { importId } = await params;
  if (!isUuid(importId)) return NextResponse.json({ error: "invalid" }, { status: 400, ...noStore });
  const supabase = await createClient();
  const [row, total, waiting] = await Promise.all([
    supabase.from("course_imports").select("status, lease_until").eq("id", importId).maybeSingle(),
    supabase.from("course_import_items").select("id", { count: "exact", head: true }).eq("import_id", importId).eq("include", true),
    supabase.from("course_import_items").select("id", { count: "exact", head: true }).eq("import_id", importId).eq("include", true).eq("status", "waiting"),
  ]);
  if (row.error || total.error || waiting.error) return NextResponse.json({ error: "unavailable" }, { status: 503, ...noStore });
  if (!row.data) return NextResponse.json({ error: "not found" }, { status: 404, ...noStore });
  const { status, lease_until } = row.data as { status: string; lease_until: string | null };
  return NextResponse.json(
    {
      status,
      total: total.count ?? 0,
      done: (total.count ?? 0) - (waiting.count ?? 0),
      // Nothing is working on it: the page asks for a job.
      idle: (status === "reading" || status === "importing") && (!lease_until || Date.parse(lease_until) < Date.now()),
    },
    noStore,
  );
}

export async function POST(_request: NextRequest, { params }: { params: Promise<{ importId: string }> }) {
  const { importId } = await params;
  if (!isUuid(importId)) return NextResponse.json({ error: "invalid" }, { status: 400, ...noStore });
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const teacherId = data?.claims?.sub;
  // The token itself, only to hand on: the database checks it on every call.
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  if (!teacherId || !token) return NextResponse.json({ error: "sign in" }, { status: 401, ...noStore });
  // Row security: only the teacher's own import is found.
  const { data: row } = await supabase.from("course_imports").select("id").eq("id", importId).maybeSingle();
  if (!row) return NextResponse.json({ error: "not found" }, { status: 404, ...noStore });
  after(() => runCourseImport(jobClient(token), teacherId, importId));
  return NextResponse.json({ ok: true }, { status: 202, ...noStore });
}
