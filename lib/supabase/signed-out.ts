/** The database's answer to a sign-in an admin has ended (public.check_sign_in, migration 20270815120000). */
export const endedByAdmin = (error: { code?: string } | null | undefined) => error?.code === "PT401";
