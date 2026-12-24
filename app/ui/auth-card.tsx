/** The one panel on a sign-in page: its name in the navy bar, then what to do. */
export function AuthCard({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="panel overflow-hidden" data-testid={testId}>
      <h1 className="bar px-5 py-3 text-xl font-bold wrap-anywhere">{title}</h1>
      <div className="space-y-4 px-5 py-5 text-sm">{children}</div>
    </section>
  );
}
