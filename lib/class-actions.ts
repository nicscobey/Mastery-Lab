"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/classes";
import { createClient } from "@/lib/supabase/server";

// Every write goes through a database RPC, which checks the caller's role,
// class ownership and the class state. These actions only validate input
// shape and translate results into messages.

export type CreateClassState =
  | { error?: string; values?: { name: string; section: string; schoolYear: string } }
  | undefined;

export type JoinClassState = { error?: string; joined?: string } | undefined;

export async function createClass(
  _previous: CreateClassState,
  formData: FormData,
): Promise<CreateClassState> {
  const values = {
    name: String(formData.get("name") ?? "").trim(),
    section: String(formData.get("section") ?? "").trim(),
    schoolYear: String(formData.get("schoolYear") ?? "").trim(),
  };
  if (!values.name) return { error: "Enter a class name.", values };
  if (values.name.length > 120) return { error: "Keep the class name to 120 characters or fewer.", values };
  if (values.section.length > 60) return { error: "Keep the section to 60 characters or fewer.", values };
  if (values.schoolYear.length > 20) return { error: "Keep the school year to 20 characters or fewer.", values };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_class", {
    p_name: values.name,
    p_section: values.section,
    p_school_year: values.schoolYear,
  });
  if (error || typeof data !== "string") {
    return {
      error:
        error?.code === "42501"
          ? "Only teachers can create classes."
          : "The class couldn't be created. Please try again.",
      values,
    };
  }

  revalidatePath("/classes");
  redirect(`/classes/${data}`);
}

export async function joinClass(
  _previous: JoinClassState,
  formData: FormData,
): Promise<JoinClassState> {
  // Codes are shown as 8 characters; accept spaces, dashes and lowercase.
  const code = String(formData.get("code") ?? "")
    .replace(/[\s-]/g, "")
    .toUpperCase();
  if (!code) return { error: "Enter your class code." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_class", { p_code: code });
  if (error) {
    return { error: "Something went wrong. Please try again." };
  }

  const result = data as { status?: string; class_id?: string } | null;
  switch (result?.status) {
    case "joined": {
      const { data: joined } = await supabase
        .from("classes")
        .select("name")
        .eq("id", result.class_id!)
        .maybeSingle();
      // The class list appears on the home page and on /classes.
      revalidatePath("/", "layout");
      return { joined: joined?.name ?? "your class" };
    }
    case "rate_limited":
      return { error: "Too many incorrect codes. Wait a while, then try again." };
    default:
      return {
        error:
          "That code didn't work. Check it with your teacher. If your teacher removed you from the class, ask them to add you back.",
      };
  }
}

function checkIds(...ids: string[]) {
  if (!ids.every(isUuid)) throw new Error("Invalid request.");
}

async function runClassRpc(classId: string, fn: string, args: Record<string, unknown>) {
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) {
    // Surfaces through the class page's error boundary.
    throw new Error("The change couldn't be saved.");
  }
  revalidatePath(`/classes/${classId}`);
  revalidatePath("/classes");
}

export async function rotateJoinCode(classId: string) {
  checkIds(classId);
  await runClassRpc(classId, "rotate_join_code", { p_class_id: classId });
}

export async function setJoinCodeEnabled(classId: string, enabled: boolean) {
  checkIds(classId);
  // Keep any existing expiry; this page only turns the code on and off.
  const supabase = await createClient();
  const { data } = await supabase
    .from("class_join_codes")
    .select("expires_at")
    .eq("class_id", classId)
    .maybeSingle();
  await runClassRpc(classId, "set_join_code_status", {
    p_class_id: classId,
    p_enabled: enabled,
    p_expires_at: data?.expires_at ?? null,
  });
}

export async function removeStudent(classId: string, studentId: string) {
  checkIds(classId, studentId);
  await runClassRpc(classId, "remove_student", {
    p_class_id: classId,
    p_student_id: studentId,
  });
}

export async function restoreStudent(classId: string, studentId: string) {
  checkIds(classId, studentId);
  await runClassRpc(classId, "restore_student", {
    p_class_id: classId,
    p_student_id: studentId,
  });
}
