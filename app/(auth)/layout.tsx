import { Logo } from "@/app/ui/logo";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-topblue px-4 py-10">
      <div className="mb-6">
        <Logo onDark />
      </div>
      <div className="w-full max-w-md">{children}</div>
    </main>
  );
}
