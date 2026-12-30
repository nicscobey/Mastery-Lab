// Plain messages for hand-in actions: each says what to do next.

/** `retry: false`: the value didn't pass a check, so trying again won't help. */
export type HandInResult = { error?: string; retry?: boolean; ok?: boolean; message?: string; /** Refused by the check of who is signed in (lib/whose-page.ts). */ someoneElse?: boolean };

export function plainError(error: { code?: string; message: string }): { error: string; retry: boolean } {
  if (error.code === "42501") return { error: "You don't have permission to do that. Reload the page and try again.", retry: false };
  const m = /^mastery_lab: (.+)$/.exec(error.message);
  if (m && ["22023", "23514", "23505", "55000", "40001", "P0001"].includes(error.code ?? "")) {
    return { error: m[1].charAt(0).toUpperCase() + m[1].slice(1) + ".", retry: false };
  }
  return { error: "Couldn't save. Check your connection and try again.", retry: true };
}
