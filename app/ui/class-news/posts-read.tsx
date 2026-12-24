"use client";

import { useEffect, useState } from "react";
import { markPostsSeen } from "@/lib/class-news-actions";
import { newsChanged } from "@/app/ui/news/use-news";

/** Opening the list is seeing its posts. "New" stays on them while it's open. */
export function PostsRead({ ids }: { ids: string[] }) {
  const [first] = useState(ids);
  useEffect(() => {
    if (first.length > 0) void markPostsSeen(first).then(newsChanged, () => {});
  }, [first]);
  return null;
}
