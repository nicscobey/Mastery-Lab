"use client";

import { useEffect } from "react";
import { newsFromPage } from "@/app/ui/news/use-news";
import type { News } from "@/lib/news-data";

/** Hands the News list the page was opened with to the menu's button and the bell. Shows nothing. */
export function NewsFromPage({ news }: { news: Promise<News | null> }) {
  useEffect(() => newsFromPage(news), [news]);
  return null;
}
