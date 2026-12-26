import { phoneClient } from "@/lib/hand-in/phone-db";
import { isUuid } from "@/lib/classes";

// A school's logo. Anyone may see it: it's on the school's sign-in page. A new
// picture gets a new address, so a browser can keep each one for good.
export async function GET(_: Request, ctx: RouteContext<"/school-logo/[id]">) {
  const { id } = await ctx.params;
  const { data, error } = isUuid(id) ? await phoneClient().rpc("school_logo", { p_id: id }) : { data: null, error: null };
  if (error) return new Response("Try again later", { status: 503, headers: { "cache-control": "no-store" } });
  if (!data) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return new Response(Buffer.from(data as string, "base64"), {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}
