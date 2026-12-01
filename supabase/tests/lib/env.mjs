// Safety guard: these tests create users, classes and grades, and they
// deliberately corrupt data in some tests. They must never run against a
// hosted Supabase project.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

export function assertLocalDatabaseUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.');
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      `Refusing to run database tests against non-local host "${host}". ` +
        'Use a local Supabase (supabase start) or omit DATABASE_URL to use the embedded test server.',
    );
  }
}
