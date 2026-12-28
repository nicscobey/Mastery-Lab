import { unstable_rethrow } from "next/navigation";

export const NOT_REACHED = "Couldn’t reach STEMwise. Check your connection, then try again.";

/** For a server action that answers `{ error }`: one that throws (the connection dropped, the server failed) answers that way too, so the button that waits for it never stays stuck. */
export const reach = <T>(going: Promise<T>): Promise<T> =>
  going.catch((e: unknown) => {
    unstable_rethrow(e);
    return { ok: false, error: NOT_REACHED } as T;
  });
