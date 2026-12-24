# Free weekly backups (Dec 24)

Branch `database-backup`, from `main` (`b7582964`): documentation only. The
backup itself lives in the private repository `stemwise-backups`. Nic chose a
private GitHub repository, and not a copy on the Mac.

## Decisions to look at

1. **Weekly, the newest 10 kept.** Real classes will want daily.
2. **Locked with a password only Nic has.** If it is lost, the backups can't
   be opened, so it belongs in a password manager.
3. **Restoring the live site is written down, not a button,** so nobody can
   replace live data by accident.

## Checks

- Made-up data (a class of 150 students, 74,944 rows in 193 tables, 4 files)
  was copied, restored into an empty database, compared, locked and opened.
- A changed copy, a wrong password, a wrong key and a wrong database address
  each stop with a reason.

## Hand test

1. Open the `stemwise-backups` repository, then **Releases**. The newest one
   has last Sunday's date and doesn't say NOT CHECKED.
