import { embedSandbox } from "@/lib/embeds";
import { frameUrl, type GoogleFile } from "@/lib/notes";

/** A teacher's Google file, shown on the page. Its address is built from the checked id. */
export function GoogleFrame({ google, title, className }: { google: GoogleFile; title: string; className: string }) {
  const src = frameUrl(google);
  if (!src) return null;
  return <iframe src={src} title={title} sandbox={embedSandbox(google)} referrerPolicy="strict-origin-when-cross-origin" loading="lazy" allowFullScreen className={className} />;
}
