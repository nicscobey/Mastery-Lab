import { ClassStrip } from "@/app/ui/class-strip";
import type { PageTab } from "@/app/ui/page-tabs";
import { studentSkillsPath } from "@/app/ui/student-work";
import { getCurrentUser } from "@/lib/auth";
import { getClassAccess } from "@/lib/class-access";
import { isUuid } from "@/lib/classes";
import { waitingBy } from "@/lib/needs-grading";
import { getWorkToGrade } from "@/lib/needs-grading-data";
import { getOwnCourses } from "@/lib/own-courses";
import {
  classGradesPath,
  classMaterialsPath,
  classOverviewPath,
  classPath,
  classSettingsPath,
  classStudentsPath,
  classSyllabusPath,
  classUnitsPath,
  classWorkPath,
} from "@/lib/paths";
import { getNotesToOpen } from "@/lib/notes-data";
import { getResourceToRead } from "@/lib/resources-data";
import { createClient } from "@/lib/supabase/server";
import { getUnitFileToOpen } from "@/lib/unit-files-data";
import { getItemCourse, getStudentCourse, resolveStudentClass, type ItemKind, type StudentCourse } from "@/lib/student-pages-data";

// Whose tabs a class's strip has (docs/wayfinding-design.md §1): its teachers'
// or a student's, open or closed. Nothing if the class isn't theirs: the page says so.

/** Above every page of /classes/[id]. */
export async function ClassStripFor({ id }: { id: string }) {
  if (!isUuid(id)) return null;
  const user = await getCurrentUser();
  if (!user) return null;
  const access = user.isTeacher ? await getClassAccess(id).catch(() => null) : null;
  if (access) {
    const [courses, waiting] = await Promise.all([getOwnCourses(access.ownerId), getWorkToGrade()]);
    const course = courses.data?.find((c) => c.id === id);
    if (!course) return null;
    return <ClassStrip id={id} name={course.name} tabs={teacherTabs(id, { closed: course.closed_at !== null, helper: !access.canEdit })} toGrade={waitingBy(waiting ?? [], "courseId")[id]} />;
  }
  const place = await resolveStudentClass(user.id, id);
  if (place?.kind !== "course" || place.status !== "active") return null;
  return <StudentStripOf course={await getStudentCourse(user.id, id)} />;
}

/** Above the page for one piece of work whose address doesn't name the class: a student's, or a teacher looking at a file or a resource there. */
export async function ItemStrip({ kind, id }: { kind: ItemKind; id: string }) {
  const user = await getCurrentUser();
  if (!user) return null;
  const course = await getItemCourse(user.id, kind, id);
  if (course) return <StudentStripOf course={course} />;
  if (!user.isTeacher || (kind !== "file" && kind !== "resource" && kind !== "notes")) return null;
  const mine = kind === "file" ? await getUnitFileToOpen(id, user) : kind === "notes" ? await getNotesToOpen(id, user) : await getResourceToRead(id, user);
  return mine?.isTeacher ? <ClassStripFor id={mine.courseId} /> : null;
}

/** Above one lab or lesson attempt's report, for the student or their teacher. */
export async function ReportStrip({ attemptId }: { attemptId: string }) {
  if (!isUuid(attemptId)) return null;
  const supabase = await createClient({ showTestStudent: true });
  const { data } = await supabase.from("lab_attempts").select("lab_assignments(classes(course_id))").eq("id", attemptId).maybeSingle();
  const courseId = (data as unknown as { lab_assignments: { classes: { course_id: string } | null } | null } | null)?.lab_assignments?.classes?.course_id;
  return courseId ? <ClassStripFor id={courseId} /> : null;
}

function StudentStripOf({ course }: { course: StudentCourse | null }) {
  return course && <ClassStrip id={course.id} name={course.name} tabs={studentTabs(course)} />;
}

/** A helper sees students and grades; the other tabs are for making and changing the class. A closed class has no "today". */
function teacherTabs(id: string, { closed, helper }: { closed: boolean; helper: boolean }): PageTab[] {
  return [
    { id: "first", label: "Dashboard", href: classPath(id) },
    { id: "overview", label: "Overview", href: classOverviewPath(id) },
    { id: "units", label: "Units", href: classUnitsPath(id) },
    { id: "materials", label: "Materials", href: classMaterialsPath(id) },
    { id: "students", label: "Students", href: classStudentsPath(id) },
    { id: "grades", label: "Grades", href: classGradesPath(id) },
    { id: "syllabus", label: "Syllabus", href: classSyllabusPath(id) },
    { id: "settings", label: "Settings", href: classSettingsPath(id) },
  ].filter((t) => (!helper || ["first", "units", "students", "grades"].includes(t.id)) && (!closed || !["first", "overview"].includes(t.id)));
}

function studentTabs(course: StudentCourse): PageTab[] {
  const { id, ended } = course;
  return [
    ...(ended ? [] : [{ id: "first", label: "Overview", href: classPath(id) }]),
    { id: "work", label: "Unit work", href: classWorkPath(id) },
    ...(!ended || course.skills.length > 0 ? [{ id: "skills", label: "My skills", href: studentSkillsPath(id) }] : []),
    { id: "grades", label: "Grades", href: classGradesPath(id) },
    ...(course.hasSyllabus ? [{ id: "syllabus", label: "Syllabus", href: classSyllabusPath(id) }] : []),
  ];
}
