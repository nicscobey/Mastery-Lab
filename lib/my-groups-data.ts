import { io } from "next/cache";
import { isUuid } from "@/lib/classes";
import type { MyGroup, TeamsToPick } from "@/lib/my-groups";
import { createClient } from "@/lib/supabase/server";

// A student's own groups (docs/some-students-design.md §4). The database
// sends only groups the teacher lets students see, and never says there are
// lists. Call inside <Suspense>.

export async function getMyGroups(): Promise<MyGroup[]> {
  await io();
  const { data, error } = await (await createClient()).rpc("my_groups");
  // Not worth losing the page over.
  if (error || !Array.isArray(data)) return [];
  return data.map((g) => ({
    setId: String(g.set_id),
    name: String(g.name),
    courseId: String(g.course_id),
    course: String(g.course),
    pickUntil: (g.pick_until as string | null) ?? null,
    picking: g.picking === true,
    group: (g.group as string | null) ?? null,
    others: ((g.members ?? []) as { name: string; me: boolean }[]).filter((m) => !m.me).map((m) => m.name),
  }));
}

/** Null when it isn't theirs to pick from. */
export async function getTeamsToPick(setId: string): Promise<TeamsToPick | null> {
  if (!isUuid(setId)) return null;
  await io();
  const { data, error } = await (await createClient()).rpc("pick_teams", { p_set_id: setId });
  return error || !data ? null : toTeams(data);
}

export const toTeams = (d: Record<string, unknown>): TeamsToPick => ({
  setId: String(d.set_id),
  name: String(d.name),
  courseId: String(d.course_id),
  course: String(d.course),
  teacher: String(d.teacher),
  max: Number(d.max_size),
  until: String(d.pick_until),
  open: d.open === true,
  mine: (d.mine as string | null) ?? null,
  teams: d.teams as TeamsToPick["teams"],
});
