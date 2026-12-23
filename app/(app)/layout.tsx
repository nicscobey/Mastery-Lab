import { Suspense } from "react";
import { Sidebar } from "@/app/ui/sidebar";
import { StudentViewHost } from "@/app/ui/student-view-bar";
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
      </div>
      <Sidebar />
      <div className="app-content lg:pl-[92px] print:pl-0">{children}</div>
    </>
  );
}

async function StudentViewLoader() {
  return <StudentViewHost view={await getStudentView()} />;
}
