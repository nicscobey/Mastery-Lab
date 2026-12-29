import { Suspense } from "react";
import { SchoolColor, SchoolColorFirst } from "@/app/ui/school-color";
import { Sidebar } from "@/app/ui/sidebar";
import { StudentViewHost } from "@/app/ui/student-view-bar";
import { getCurrentUser } from "@/lib/auth";
import { lookFor } from "@/lib/schools";
import { WayKeeper } from "@/app/ui/way";
import { getStudentView } from "@/lib/student-view-server";

// Signed-in area. The proxy redirects anonymous visitors to /login; pages
// still check the user themselves (inside <Suspense>) before showing data.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <SchoolColorFirst />
      <Suspense fallback={null}>
        <Color />
      </Suspense>
      {/* First on the page, so Tab reaches student view's bar first. */}
      <div>
        <Suspense fallback={null}>
          <StudentViewLoader />
        </Suspense>
        <Suspense fallback={null}>
          <WayLoader />
        </Suspense>
      </div>
      <Sidebar />
      <div className="app-content lg:pl-20 print:pl-0">{children}</div>
    </>
  );
}

async function StudentViewLoader() {
  return <StudentViewHost view={await getStudentView()} />;
}

/** The school's color, for everyone at it but observers. */
async function Color() {
  const user = await getCurrentUser();
  return <SchoolColor color={(user && lookFor(user))?.color ?? null} />;
}

/** The way back, page names and Recent (docs/wayfinding-design.md). */
async function WayLoader() {
  const [user, view] = await Promise.all([getCurrentUser(), getStudentView()]);
  return user && <WayKeeper person={user.id} recent={view === null} />;
}
