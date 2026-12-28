import { Suspense } from "react";
import { Sidebar } from "@/app/ui/sidebar";
import { StudentViewHost } from "@/app/ui/student-view-bar";
import { WayKeeper } from "@/app/ui/way";
import { getCurrentUser } from "@/lib/auth";
import { getStudentView } from "@/lib/student-view-server";

// Signed-in area. The proxy redirects anonymous visitors to /login; pages
// still check the user themselves (inside <Suspense>) before showing data.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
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

/** The way back, page names and Recent (docs/wayfinding-design.md). */
async function WayLoader() {
  const [user, view] = await Promise.all([getCurrentUser(), getStudentView()]);
  return user && <WayKeeper person={user.id} recent={view === null} />;
}
