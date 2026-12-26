import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { endedByAdmin } from "@/lib/supabase/signed-out";
import { endStudentView } from "@/lib/student-view-server";

// Where a page goes when the database says this sign-in has ended (an admin
// turned it off, STEMwise turned off their school, or signed the person out everywhere: public.check_sign_in).
// It asks again, so a link here never signs anyone out by itself.
export async function GET() {
  const supabase = await createClient();
  const { error } = await supabase.from("user_roles").select("role").limit(1);
  if (!endedByAdmin(error)) redirect("/");
  await endStudentView();
  // The sign-in is gone on Supabase's side already: forget it here.
  const store = await cookies();
  for (const { name } of store.getAll()) if (/^sb-.+-auth-token(\.\d+)?$/.test(name)) store.delete(name);
  redirect(error?.message.includes("your school's STEMwise is turned off") ? "/login?ended=school" : "/login?ended=1");
}
