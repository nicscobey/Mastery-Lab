import { StemwiseColor } from "@/app/ui/school-color";
import { Sidebar } from "@/app/ui/sidebar";

// STEMwise's own pages, for its staff (docs/many-schools-design.md §7): in
// STEMwise's navy, whichever school they're at.
export default function StaffLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <StemwiseColor />
      <Sidebar staff />
      <div className="app-content lg:pl-20 print:pl-0">{children}</div>
    </>
  );
}
