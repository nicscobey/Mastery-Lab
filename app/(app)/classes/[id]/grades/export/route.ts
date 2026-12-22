import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { csvFileName, gradesCsv } from "@/lib/grades";
import { termName } from "@/lib/semesters";
import { getClassGrades, readGradesQuery } from "@/lib/grades-data";

// Export CSV for the Grades tab (docs/redesign-phase-5-plan.md §2): what's on
// screen with the same filters. Teacher only; RLS limits the rows to their
// own class, and gradebook_cells to the current school year.
export async function GET(request: NextRequest, ctx: RouteContext<"/classes/[id]/grades/export">) {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return new Response("Please sign in.", { status: 401 });
  if (!user.isTeacher) return new Response("Not found.", { status: 404 });

  const grades = await getClassGrades(user.id, id, readGradesQuery(Object.fromEntries(request.nextUrl.searchParams)));
  if (!grades || grades.pastYear) return new Response("Not found.", { status: 404 });

  const csv = gradesCsv({
    columns: grades.columns,
    rows: grades.groups.flatMap((g) => g.rows.map((r) => ({ name: r.name, period: r.periodLabel, cells: r.cells, extra: r.extra, classGrade: r.classGrade, letter: r.letter, average: r.average }))),
    withClassGrade: true,
    withLetter: !!grades.setup.letters,
    averageLabel: grades.unit === "all" ? null : "Unit average",
    extraColumns: grades.extraCredit.map((x) => ({ title: `${x.title} (${x.categoryName})` })),
  });
  const name = csvFileName(
    [grades.content.course.name, grades.selected?.label ?? "All periods", ...(grades.semester ? [termName(grades.semester)] : []), grades.unitTitle],
    new Date().toISOString().slice(0, 10),
  );
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
