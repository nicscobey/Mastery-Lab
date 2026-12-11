import dns from "node:dns";
import https from "node:https";
import net from "node:net";

// Fetching a URL a teacher pasted (a school's calendar link), safely: the
// server must never be pointed at itself or at a private network.
//
// - https only (webcal:// is turned into https:// before this), port 443, no
//   user:password@ in the link;
// - the host is resolved and every address must be public: no private,
//   loopback, link-local (169.254.x.x, the cloud metadata address),
//   carrier-grade NAT, multicast or reserved ranges, IPv4 or IPv6;
// - the connection goes to the addresses that were checked (no second DNS
//   answer can swap in a private one);
// - redirects are followed by hand, at most 3, and each new URL is checked
//   the same way;
// - one time limit for the whole fetch and a size cap on the body.

const BLOCKED = new net.BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8], // "this network"
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata (169.254.169.254)
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, broadcast
] as const) {
  BLOCKED.addSubnet(address, prefix, "ipv4");
}
for (const [address, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["64:ff9b::", 96], // NAT64
  ["64:ff9b:1::", 48], // local NAT64
  ["100::", 64], // discard
  ["2001::", 23], // IETF protocol assignments (Teredo among them)
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4 (embeds an IPv4 address)
  ["fc00::", 7], // unique local (AWS metadata fd00:ec2::254 among them)
  ["fe80::", 10], // link-local
  ["fec0::", 10], // site-local (deprecated)
  ["ff00::", 8], // multicast
] as const) {
  BLOCKED.addSubnet(address, prefix, "ipv6");
}

/** True for an address on the public internet. */
export function isPublicAddress(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 0) return false;
  // IPv4-mapped IPv6 (::ffff:a.b.c.d) is refused outright: a normal DNS answer is never one. (Not in the
  // BlockList: there, a ::ffff:0:0/96 rule would match every IPv4 address too.)
  if (family === 6 && /^(0{0,4}:){0,5}:?ffff:/i.test(ip) && !/^ffff:/i.test(ip)) return false;
  return !BLOCKED.check(ip, family === 6 ? "ipv6" : "ipv4");
}

export type Address = { address: string; family: number };
export type LookupAll = (hostname: string) => Promise<Address[]>;
export type Fetched = { status: number; location: string | null; body: string | null };
/** One GET to `url`, connecting only to `addresses`. body null: over the cap. */
export type GetOnce = (url: URL, addresses: Address[], signal: AbortSignal, maxBytes: number) => Promise<Fetched>;

export type SafeFetchResult =
  | { ok: true; status: number; text: string }
  | { ok: false; reason: "unsafe" | "too-many-redirects" | "too-big" | "no-answer" };

const defaultLookup: LookupAll = (hostname) => dns.promises.lookup(hostname, { all: true, verbatim: true });

class Unsafe extends Error {}

/** The link, if it may be fetched at all: https, port 443, no credentials. */
export function safeUrl(input: string | URL, base?: URL): URL | null {
  let url: URL;
  try {
    url = new URL(input, base);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  if (url.port !== "" && url.port !== "443") return null;
  url.hash = "";
  return url;
}

/** The host's addresses, all of them public; throws Unsafe otherwise. */
async function publicAddresses(url: URL, lookupAll: LookupAll): Promise<Address[]> {
  const host = url.hostname.replace(/^\[(.*)\]$/, "$1");
  if (net.isIP(host)) {
    if (!isPublicAddress(host)) throw new Unsafe();
    return [{ address: host, family: net.isIP(host) }];
  }
  if (!host || host === "localhost" || host.endsWith(".localhost") || !host.includes(".")) throw new Unsafe();
  let addresses: Address[];
  try {
    addresses = await lookupAll(host);
  } catch {
    // Not found: like a site that doesn't answer.
    throw new Error("no answer");
  }
  // Every address has to be public: a host with one private address is refused.
  if (addresses.length === 0 || addresses.some((a) => !isPublicAddress(a.address))) throw new Unsafe();
  return addresses;
}

const httpsGetOnce: GetOnce = (url, addresses, signal, maxBytes) =>
  new Promise((resolve, reject) => {
    const req = https.request(
      url,
      {
        method: "GET",
        signal,
        headers: { accept: "text/calendar, text/plain;q=0.9, */*;q=0.1", "user-agent": "STEMwise-calendar-sync" },
        // Connect only to the addresses checked above (TLS still checks the host's certificate).
        lookup: ((_hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
          if (options?.all) callback(null, addresses);
          else callback(null, addresses[0].address, addresses[0].family);
        }) as unknown as net.LookupFunction,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          resolve({ status, location: typeof res.headers.location === "string" ? res.headers.location : null, body: "" });
          return;
        }
        const declared = Number(res.headers["content-length"] ?? "0");
        if (declared > maxBytes) {
          res.destroy();
          resolve({ status, location: null, body: null });
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            res.destroy();
            resolve({ status, location: null, body: null });
          } else chunks.push(chunk);
        });
        res.on("end", () => resolve({ status, location: null, body: Buffer.concat(chunks).toString("utf8") }));
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.end();
  });

/**
 * GET a pasted link under the rules above. Status codes come back as they
 * are (the caller decides what a 404 means); only a 2xx-or-4xx/5xx final
 * answer has text.
 */
export async function safeFetchText(
  input: string,
  {
    timeoutMs = 10_000,
    maxBytes = 5 * 1024 * 1024,
    maxRedirects = 3,
    lookupAll = defaultLookup,
    getOnce = httpsGetOnce,
  }: { timeoutMs?: number; maxBytes?: number; maxRedirects?: number; lookupAll?: LookupAll; getOnce?: GetOnce } = {},
): Promise<SafeFetchResult> {
  const first = safeUrl(input);
  if (!first) return { ok: false, reason: "unsafe" };
  let url: URL = first;
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    for (let redirects = 0; ; redirects += 1) {
      const addresses = await publicAddresses(url, lookupAll);
      const res = await getOnce(url, addresses, signal, maxBytes);
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        if (redirects >= maxRedirects) return { ok: false, reason: "too-many-redirects" };
        const next: URL | null = res.location ? safeUrl(res.location, url) : null;
        if (!next) return { ok: false, reason: "unsafe" };
        url = next;
        continue;
      }
      if (res.body === null) return { ok: false, reason: "too-big" };
      return { ok: true, status: res.status, text: res.body };
    }
  } catch (e) {
    if (e instanceof Unsafe) return { ok: false, reason: "unsafe" };
    return { ok: false, reason: "no-answer" };
  }
}
