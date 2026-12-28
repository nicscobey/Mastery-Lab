"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Card } from "@/app/ui/card";
import { primaryButtonClass, secondaryButtonClass } from "@/app/ui/form-styles";
import { backLinkClass } from "@/app/ui/page-top";
import { ToastProvider } from "@/app/ui/toast";
import type { LibraryItem } from "@/lib/library/kinds";
import type { LibraryClass } from "@/lib/library/place";
import { libraryItemPath } from "@/lib/paths";
import { AddButton } from "./add-button";
import { useInto } from "./into";
import { InClasses, KindLine } from "./parts";

// The working parts of a library item's page. The address carries the search
// it was found with and the class it's for, so Back and Add still know them.

export const LibraryFrame = ({ children }: { children: React.ReactNode }) => <ToastProvider>{children}</ToastProvider>;

export function BackToLibrary() {
  const query = useSearchParams().toString();
  return (
    <Link href={query ? `/library?${query}` : "/library"} className={backLinkClass}>
      &larr; Library
    </Link>
  );
}

export function ItemActions({ item, classes }: { item: LibraryItem; classes: LibraryClass[] }) {
  const into = useInto(classes);
  return (
    // As wide as its widest line, so it stays beside the name when there's room, and at the right edge when there isn't.
    <div className="flex min-w-0 flex-col gap-2 max-sm:w-full sm:ml-auto sm:items-end" data-testid="library-actions">
      <div className="flex flex-wrap items-center gap-2 sm:justify-end">
        {item.preview && (
          <a href={item.preview} className={item.ready ? secondaryButtonClass : primaryButtonClass} data-testid="library-preview">
            {item.kind === "lesson" ? "Play it" : "Preview"}
          </a>
        )}
        {item.ready && <AddButton item={item} classes={classes} into={into} main />}
      </div>
      {into && item.ready && (
        <p className="text-sm text-slate-600 sm:text-right">
          Goes in {into.cls.units.find((u) => u.id === into.unitId)?.title ?? "Materials"}, {into.cls.name}
        </p>
      )}
      <div className="empty:hidden sm:text-right">
        <InClasses item={item} classes={classes} />
      </div>
    </div>
  );
}

export function GoesWith({ items }: { items: LibraryItem[] }) {
  const query = useSearchParams().toString();
  if (items.length === 0) return null;
  return (
    <Card title="Goes with it" className="mt-5">
      <ul className="divide-y divide-slate-300">
        {items.map((x) => (
          <li key={x.id} className="px-5 py-2.5">
            <Link href={libraryItemPath(x.id, query)} className="font-semibold text-navy hover:underline">
              {x.name}
            </Link>
            <KindLine item={x} place={false} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
