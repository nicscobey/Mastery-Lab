import { Sidebar } from "@/app/ui/sidebar";

// Signed-in area. The proxy redirects anonymous visitors to /login; pages
// still check the user themselves (inside <Suspense>) before showing data.
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <Sidebar />
      <div className="app-content lg:pl-[92px] print:pl-0">{children}</div>
    </>
  );
}
