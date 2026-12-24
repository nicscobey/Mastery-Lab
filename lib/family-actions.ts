"use server";

import { revalidatePath } from "next/cache";
import { explain } from "@/lib/db-errors";
import { createClient } from "@/lib/supabase/server";

// Observers (docs/roles-design.md §3): a student makes a one-use code; their
// observer enters it. The RPCs check roles, rate-limit guesses and keep only
// the code's hash.

export type MakeCodeResult = { code?: string; expiresAt?: string; error?: string };
export type LinkResult = { linked?: string; error?: string };

export async function makeFamilyCode(): Promise<MakeCodeResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("make_family_code");
  if (error) return { error: explain(error) };
  const r = data as { code: string; expires_at: string };
  revalidatePath("/profile");
  return { code: r.code, expiresAt: r.expires_at };
}

export async function linkFamilyCode(_prev: LinkResult, form: FormData): Promise<LinkResult> {
  const code = String(form.get("code") ?? "").trim();
  if (!/^[A-Za-z0-9\s-]{6,12}$/.test(code)) {
    return { error: "Observer codes are 6 letters and numbers. Check the code your student gave you and try again." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("link_family_code", { p_code: code });
  if (error) return { error: explain(error) };
  const r = data as { status: "linked" | "already_linked" | "invalid" | "rate_limited"; name?: string };
  if (r.status === "rate_limited") {
    return { error: "Too many codes that didn't work. Wait 15 minutes, then try again." };
  }
  if (r.status === "invalid") {
    return {
      error:
        "That code didn't work. Codes work once and for 7 days. Ask your student to make a new one in their Profile, under Observers.",
    };
  }
  revalidatePath("/", "layout");
  return { linked: r.name ?? "your student" };
}
