import { redirect } from "next/navigation";
import { SCHOOL_OFFICE } from "@/lib/paths";

/** It's part of Your school now. */
export default function AdminOfficePage() {
  redirect(SCHOOL_OFFICE);
}
