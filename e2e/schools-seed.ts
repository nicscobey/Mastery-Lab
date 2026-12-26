import { randomUUID } from "node:crypto";
import { localSupabase } from "./local-supabase.mjs";
import { seedFamily, type Family } from "./family-seed";
import { makeLogin } from "./grader-seed";

// The many-schools tests (docs/many-schools-design.md): the family tests'
// teacher, admin, student and observer, someone who works for STEMwise, and
// a person who will be a new school's first admin. Local database only.
//
// The new schools these tests make are practice schools or never open: while
// there's one real school, everyone who signs up belongs to it, and the other
// specs count on that.

export type ManySchools = Family & { tag: string; staff: { email: string }; first: { email: string } };

export async function seedManySchools(label: string): Promise<ManySchools> {
  const family = await seedFamily(label, true);
  process.env.DATABASE_URL = localSupabase().dbUrl;
  const { Session } = await import("../supabase/tests/lib/db.mjs");
  const tag = randomUUID().slice(0, 6);
  const s = await Session.open(`e2e-schools-${tag}`);
  try {
    const login = async (who: string, name: string) => {
      const made = await makeLogin(s as never, `${who}-${tag}@stemwise.test`);
      await s.owner("update public.profiles set display_name = $2 where id = $1", [made.id, name]);
      return made;
    };
    // STEMwise's staff, who is an admin at the school too, as now.
    const [{ id: admin }] = await s.owner("select id from auth.users where email = $1", [family.admin.email]);
    const staff = await login("staff", "Sam Staff");
    const [{ code }] = await s.as(admin, "select public.create_teacher_invite($1) as code", [staff.email]);
    await s.as(staff.id, "select public.redeem_teacher_invite($1)", [code]);
    await s.owner("insert into public.stemwise_staff (user_id) values ($1) on conflict do nothing", [staff.id]);
    const first = await login("first", "Ms. Tran");
    return { ...family, tag, staff: { email: staff.email }, first: { email: first.email } };
  } finally {
    await s.close();
  }
}
