import { Logo } from "@/app/ui/logo";
import { SchoolColor } from "@/app/ui/school-color";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SchoolColor color={null} />
      <header className="bg-navy px-4 py-1.5 sm:px-6">
        <Logo onDark />
      </header>
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">{children}</div>
      </main>
    </div>
  );
}
