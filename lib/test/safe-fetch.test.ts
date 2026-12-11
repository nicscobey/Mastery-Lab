// Fetching a pasted calendar link safely (lib/safe-fetch.ts): https only,
// public addresses only (before the request and after each redirect), at
// most 3 redirects, the size cap. DNS and the network are stand-ins here:
// no test reaches the internet.
import test from "node:test";
import assert from "node:assert/strict";
import { isPublicAddress, safeFetchText, safeUrl, type Address, type Fetched, type GetOnce } from "../safe-fetch";

const PUBLIC: Address[] = [{ address: "93.184.215.14", family: 4 }];

/** DNS from a table; anything else is "not found". */
const dnsOf = (table: Record<string, string[]>) => async (host: string) => {
  const ips = table[host];
  if (!ips) throw Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" });
  return ips.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
};

/** A web from a table of URL → answer; records each request. */
function webOf(pages: Record<string, Partial<Fetched>>) {
  const asked: { url: string; addresses: Address[] }[] = [];
  const getOnce: GetOnce = async (url, addresses) => {
    asked.push({ url: url.href, addresses });
    const page = pages[url.href];
    if (!page) return { status: 404, location: null, body: "not found" };
    return { status: 200, location: null, body: "", ...page };
  };
  return { asked, getOnce };
}

test("private, loopback, link-local, metadata and reserved addresses are not public", () => {
  for (const ip of [
    "10.0.0.1", "10.255.255.255", "127.0.0.1", "127.8.9.10", "0.0.0.0", "169.254.169.254", "169.254.0.1",
    "172.16.0.1", "172.31.255.255", "192.168.1.1", "100.64.0.1", "198.18.0.1", "224.0.0.1", "255.255.255.255",
    "192.0.2.10", "::1", "::", "fe80::1", "fc00::1", "fd00:ec2::254", "::ffff:127.0.0.1", "::ffff:10.0.0.1",
    "64:ff9b::a00:1", "2002:a00:1::1", "ff02::1", "2001:db8::1",
  ]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  for (const ip of ["93.184.215.14", "8.8.8.8", "172.32.0.1", "192.169.0.1", "2606:4700::1111", "2a00:1450:4001::200e"]) {
    assert.equal(isPublicAddress(ip), true, ip);
  }
  assert.equal(isPublicAddress("not an ip"), false);
});

test("only https on port 443, without a user or password", () => {
  assert.equal(safeUrl("https://school.example.org/cal.ics")?.href, "https://school.example.org/cal.ics");
  assert.equal(safeUrl("https://school.example.org:443/cal.ics")?.href, "https://school.example.org/cal.ics");
  for (const bad of ["http://school.example.org/cal.ics", "ftp://school.example.org/x", "file:///etc/passwd", "webcal://school.example.org/x",
    "https://school.example.org:8443/cal.ics", "https://user:pw@school.example.org/cal.ics", "javascript:alert(1)", "not a url"]) {
    assert.equal(safeUrl(bad), null, bad);
  }
});

test("a link to a private, loopback or metadata address is refused before any request", async () => {
  const web = webOf({});
  const lookupAll = dnsOf({
    "intranet.example.org": ["10.1.2.3"],
    "metadata.example.org": ["169.254.169.254"],
    "loop.example.org": ["127.0.0.1"],
    "v6loop.example.org": ["::1"],
    "mixed.example.org": ["93.184.215.14", "192.168.0.5"],
  });
  for (const url of [
    "https://intranet.example.org/cal.ics", "https://metadata.example.org/latest/meta-data/", "https://loop.example.org/",
    "https://v6loop.example.org/", "https://mixed.example.org/cal.ics", "https://127.0.0.1/cal.ics", "https://[::1]/cal.ics",
    "https://169.254.169.254/latest/meta-data/", "https://[::ffff:169.254.169.254]/", "https://localhost/cal.ics",
    "https://db.localhost/x", "https://intranet/cal.ics", "http://school.example.org/cal.ics",
  ]) {
    assert.deepEqual(await safeFetchText(url, { lookupAll, getOnce: web.getOnce }), { ok: false, reason: "unsafe" }, url);
  }
  assert.equal(web.asked.length, 0, "nothing was requested");
});

test("a public link is fetched, connecting only to the addresses that were checked", async () => {
  const web = webOf({ "https://school.example.org/cal.ics": { body: "BEGIN:VCALENDAR" } });
  const r = await safeFetchText("https://school.example.org/cal.ics", { lookupAll: dnsOf({ "school.example.org": ["93.184.215.14"] }), getOnce: web.getOnce });
  assert.deepEqual(r, { ok: true, status: 200, text: "BEGIN:VCALENDAR" });
  assert.deepEqual(web.asked, [{ url: "https://school.example.org/cal.ics", addresses: PUBLIC }]);
});

test("redirects: each new address is checked; a redirect to a private address or to http is refused; at most 3", async () => {
  const lookupAll = dnsOf({
    "school.example.org": ["93.184.215.14"],
    "cdn.example.net": ["93.184.215.14"],
    "inside.example.org": ["192.168.1.20"],
  });
  // Relative and absolute redirects to public hosts are followed.
  let web = webOf({
    "https://school.example.org/cal": { status: 302, location: "/cal.ics" },
    "https://school.example.org/cal.ics": { status: 301, location: "https://cdn.example.net/school.ics" },
    "https://cdn.example.net/school.ics": { body: "BEGIN:VCALENDAR" },
  });
  assert.deepEqual(await safeFetchText("https://school.example.org/cal", { lookupAll, getOnce: web.getOnce }), { ok: true, status: 200, text: "BEGIN:VCALENDAR" });
  assert.equal(web.asked.length, 3);

  for (const location of ["https://inside.example.org/cal.ics", "https://169.254.169.254/latest/meta-data/", "https://[::1]/", "http://cdn.example.net/school.ics", "https://localhost/"]) {
    web = webOf({ "https://school.example.org/cal": { status: 307, location } });
    assert.deepEqual(await safeFetchText("https://school.example.org/cal", { lookupAll, getOnce: web.getOnce }), { ok: false, reason: "unsafe" }, location);
    assert.equal(web.asked.length, 1, `nothing requested at ${location}`);
  }

  web = webOf({
    "https://school.example.org/1": { status: 302, location: "/2" },
    "https://school.example.org/2": { status: 302, location: "/3" },
    "https://school.example.org/3": { status: 302, location: "/4" },
    "https://school.example.org/4": { status: 302, location: "/5" },
    "https://school.example.org/5": { body: "BEGIN:VCALENDAR" },
  });
  assert.deepEqual(await safeFetchText("https://school.example.org/1", { lookupAll, getOnce: web.getOnce }), { ok: false, reason: "too-many-redirects" });
  assert.equal(web.asked.length, 4, "the first request and 3 redirects");

  web = webOf({ "https://school.example.org/cal": { status: 302, location: null } });
  assert.deepEqual(await safeFetchText("https://school.example.org/cal", { lookupAll, getOnce: web.getOnce }), { ok: false, reason: "unsafe" });
});

test("too big, not found, and no answer", async () => {
  const lookupAll = dnsOf({ "school.example.org": ["93.184.215.14"] });
  let web = webOf({ "https://school.example.org/cal.ics": { body: null } });
  assert.deepEqual(await safeFetchText("https://school.example.org/cal.ics", { lookupAll, getOnce: web.getOnce }), { ok: false, reason: "too-big" });
  web = webOf({});
  assert.deepEqual(await safeFetchText("https://school.example.org/missing.ics", { lookupAll, getOnce: web.getOnce }), { ok: true, status: 404, text: "not found" });
  assert.deepEqual(await safeFetchText("https://nowhere.example.org/cal.ics", { lookupAll, getOnce: web.getOnce }), { ok: false, reason: "no-answer" });
  const hangs: typeof web.getOnce = (_url, _a, signal) =>
    new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  assert.deepEqual(await safeFetchText("https://school.example.org/cal.ics", { lookupAll, getOnce: hangs, timeoutMs: 50 }), { ok: false, reason: "no-answer" });
});
