"use client";

import { DismissButton } from "@/app/ui/home/dismiss";
import { dismissPost, undismissPost } from "@/lib/class-news-actions";

export function DismissPost({ id, title }: { id: string; title: string }) {
  return <DismissButton name={title} small={false} action={() => dismissPost(id)} undo={undismissPost} message="Dismissed. It's still in All class news." />;
}
