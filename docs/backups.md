# Backups

Supabase's free plan keeps no backups, so STEMwise makes its own, for free.
Once a week, GitHub copies the live database and files, proves the copy can be
restored by rebuilding it in an empty test database, locks it with a password,
and saves it in a separate **private** repository, `stemwise-backups`. The
newest 10 are kept.

- **Backups never go in this repository,** or in its Actions logs or
  artifacts: it is public, and backups hold student records.
- The scripts, the one-time setup and the steps to bring data back are in that
  repository's README.
- The check rebuilds the database from `supabase/migrations` on `main`, so
  `main` must hold every migration the live database has.
- A backup is up to a week old. Before real classes start, make it daily (the
  `cron` line in `backup.yml`) or move to Supabase Pro.
