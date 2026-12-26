import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument } from "pdf-lib";
import { localSupabase } from "./local-supabase.mjs";
import { seed } from "./seed-data";

// A class of its own for the grader's tests (docs/review/grader.md): its own
// teacher (signs in with the seed's password), one period, a hand-in with a
// rubric, and N students who each handed in the same 4 pages of real
// handwriting photos, stitched into a PDF as the app does (the student
// uploads it while stitching). Kept apart from the shared seed so nothing
// else counts these students. Runs on the local database only.

export type GraderClass = {
  teacherEmail: string;
  teacherId: string;
  courseId: string;
  handInId: string;
  periodId: string;
  assignmentId: string;
  students: { id: string; name: string; email: string }[];
  /** The PDF each student handed in, in bytes. */
  pdfBytes: number;
};

const photos = ["sharp-1", "sharp-2", "sharp-3", "sharp-4"].map((n) =>
  readFileSync(path.join(__dirname, "..", "lib", "hand-in", "test", "fixtures", `${n}.jpg`)),
);

async function handInPdf(pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    const img = await doc.embedJpg(photos[i % photos.length]);
    const width = 612;
    const height = (img.height / img.width) * width;
    doc.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
  }
  return doc.save();
}

type Db = { owner: (sql: string, params?: unknown[]) => Promise<{ id: string }[]> };
/** An account that signs in with the seed's password. */
export async function makeLogin(s: Db, email: string): Promise<{ id: string; email: string }> {
  const [{ id }] = await s.owner(
    `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                             raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                             confirmation_token, email_change, email_change_token_new, recovery_token)
     values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', $1,
             extensions.crypt($2, extensions.gen_salt('bf')), now(),
             '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '')
     returning id`,
    [email, seed.password],
  );
  await s.owner(
    `insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
     values (gen_random_uuid(), $1::uuid, $3::text, jsonb_build_object('sub', $3::text, 'email', $2::text, 'email_verified', true),
             'email', now(), now(), now())`,
    [id, email, String(id)],
  );
  return { id, email };
}

/** An observer linked to one of the students. */
export async function seedObserver(studentId: string): Promise<{ email: string }> {
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-observer-${randomUUID().slice(0, 8)}`);
  try {
    const observer = await makeLogin(s, `observer-${randomUUID().slice(0, 8)}@stemwise.test`);
    const { linkObserver } = await import("../supabase/tests/lib/fixtures.mjs");
    await linkObserver(s, observer.id, studentId);
    return { email: observer.email };
  } finally {
    await s.close();
  }
}

export async function seedGraderClass({ students: count, pages, label, rubric = true, periods = ["Period 4"] }: { students: number; pages: number; label: string; /** Off: scored with one box, out of 10. */ rubric?: boolean; /** Several: the students take turns; the ids returned are the first one's. */ periods?: string[] }): Promise<GraderClass> {
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const { createAdmin, createCourse } = await import("../supabase/tests/lib/fixtures.mjs");
  const tag = `${label}-${Math.random().toString(36).slice(2, 7)}`;
  const s = await Session.open(`e2e-grader-${tag}`);
  try {
    const loginUser = (who: string) => makeLogin(s, `${who}-${tag}@stemwise.test`);
    const one = async (uid: string, sql: string, params: unknown[] = []) => (await s.as(uid, sql, params))[0];

    const admin = await createAdmin(s);
    const teacher = await loginUser("grader-teacher");
    const [{ code: invite }] = await s.as(admin, "select public.create_teacher_invite($1) as code", [teacher.email]);
    await s.as(teacher.id, "select public.redeem_teacher_invite($1)", [invite]);
    await s.owner("update public.profiles set display_name = $2 where id = $1", [teacher.id, "Mr. Okafor"]);
    const course = await createCourse(s, teacher.id, `Biology ${tag}`, periods);
    const { id: unit } = await one(teacher.id, "select public.create_unit($1, $2) as id", [course.courseId, "Unit 1: Cells"]);
    const { id: handInId } = await one(teacher.id, "select public.new_hand_in($1, $2, null, $3) as id", [course.courseId, unit, "Cell diagram"]);
    await s.as(teacher.id, "select public.save_hand_in($1, $2::jsonb)", [
      handInId,
      JSON.stringify({ instructions: "Label every part.", ...(rubric ? { rubric: [{ title: "Labels", points: 4 }, { title: "Drawing", points: 6 }] } : { points: 10 }) }),
    ]);
    const now = Date.now();
    const assigned: { id: string; code: string; assignmentId: string }[] = [];
    for (const period of course.periods) {
      const { id: assignmentId } = await one(teacher.id, "select public.assign_hand_in($1, $2, $3, $4) as id", [
        handInId,
        period.id,
        new Date(now - 3600_000).toISOString(),
        new Date(now + 3 * 24 * 3600_000).toISOString(),
      ]);
      assigned.push({ id: period.id, code: period.code, assignmentId });
    }

    const pdf = await handInPdf(pages);
    const people: GraderClass["students"] = [];
    for (let i = 0; i < count; i++) {
      const { code, assignmentId } = assigned[i % assigned.length];
      const st = await loginUser(`grader-student-${i + 1}`);
      const name = `${String.fromCharCode(65 + (i % 26))}${i >= 26 ? "z" : ""}ndi Student${i + 1}`;
      await s.owner("update public.profiles set display_name = $2 where id = $1", [st.id, name]);
      await s.as(st.id, "select public.join_class($1)", [code]);
      for (let p = 0; p < pages; p++) {
        const draft = `${st.id}/${assignmentId}/draft/${randomUUID()}.jpg`;
        await s.as(st.id, "insert into storage.objects (bucket_id, name) values ('hand-ins', $1)", [draft]);
        await s.as(st.id, "select public.add_hand_in_page($1, $2::jsonb)", [
          assignmentId,
          JSON.stringify({ path: draft, kind: "image", source: "file", width: 1500, height: 2000, sharpness: 210, brightness: 160, bytes: 300000 }),
        ]);
      }
      const { r } = await one(st.id, "select public.hand_in_work($1) as r", [assignmentId]);
      const { n: attempt } = await one(st.id, "select public.begin_hand_in_stitch($1) as n", [r.version_id]);
      // The PDF itself goes through Storage, signed in as the student.
      const client = createClient(local.apiUrl, local.publishableKey, { auth: { persistSession: false } });
      const signedIn = await client.auth.signInWithPassword({ email: st.email, password: seed.password });
      if (signedIn.error) throw new Error(`sign-in failed: ${signedIn.error.message}`);
      const file = `${st.id}/${assignmentId}/v1/handin-${attempt}.pdf`;
      const up = await client.storage.from("hand-ins").upload(file, pdf, { contentType: "application/pdf" });
      if (up.error) throw new Error(`upload failed: ${up.error.message}`);
      await s.as(st.id, "select public.finish_hand_in_stitch($1, true, $2, 100)", [r.version_id, file]);
      people.push({ id: st.id, name, email: st.email });
    }
    // Home's first-visit tour would cover the page.
    await s.as(teacher.id, "select public.complete_tutorial('teacher_home')");
    return {
      teacherEmail: teacher.email,
      teacherId: teacher.id,
      courseId: course.courseId,
      handInId,
      periodId: assigned[0].id,
      assignmentId: assigned[0].assignmentId,
      students: people.sort((a, b) => a.name.localeCompare(b.name)),
      pdfBytes: pdf.length,
    };
  } finally {
    await s.close();
  }
}

export type SeedMark = { page: number; kind: string; color: string; shape: unknown; body?: string; number?: number | null };

/**
 * Grades one student's newest version as the teacher (through the same
 * functions the grader calls), with marks; and sets when students see scores.
 */
export async function gradeInDb(
  g: GraderClass,
  studentId: string,
  grade: { rubric: (number | null)[]; total: number | null; note: string; marks: SeedMark[] },
): Promise<string> {
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-grade-${randomUUID().slice(0, 8)}`);
  try {
    const [{ id: versionId }] = await s.owner(
      "select id from public.hand_in_versions where assignment_id = $1 and student_id = $2 order by version desc limit 1",
      [g.assignmentId, studentId],
    );
    await s.as(g.teacherId, "select public.save_hand_in_grade($1, $2::jsonb, $3, $4)", [versionId, JSON.stringify(grade.rubric), grade.total, grade.note]);
    for (const m of grade.marks) {
      await s.as(g.teacherId, "select public.save_hand_in_mark($1, $2, $3, $4, $5, $6::jsonb, $7, $8)", [
        versionId,
        randomUUID(),
        m.page,
        m.kind,
        m.color,
        JSON.stringify(m.shape),
        m.body ?? "",
        m.number ?? null,
      ]);
    }
    return versionId as string;
  } finally {
    await s.close();
  }
}

/** "When do students see scores?" for the hand-in: on_grade, after_close or manual. */
export async function setReleaseInDb(g: GraderClass, release: "on_grade" | "after_close" | "manual") {
  const local = localSupabase();
  process.env.DATABASE_URL = local.dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const s = await Session.open(`e2e-release-${randomUUID().slice(0, 8)}`);
  try {
    await s.as(g.teacherId, "select public.save_hand_in_results_release($1, $2)", [g.handInId, release]);
  } finally {
    await s.close();
  }
}
