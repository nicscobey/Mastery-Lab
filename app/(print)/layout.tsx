// Print pages (docs/one-page-builder-design.md §11): no sidebar, white paper.
export default function PrintLayout({ children }: LayoutProps<"/">) {
  return <div className="min-h-screen bg-white print:bg-white">{children}</div>;
}
