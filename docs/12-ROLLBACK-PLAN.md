# 12 · Rollback plan

## When to roll back

- The new release fails its health checks: **`deploy.sh` rolls back by itself** and says so.
- Sign-in, the enquiry list, follow-ups or reminders do not work after a release, or `npm run test:smoke -- https://<domain>` fails.
- A serious defect is reported that cannot be fixed within an hour.

## Application rollback (no database change)

```
sudo infrastructure/scripts/status.sh            # current and previous release, health
sudo infrastructure/scripts/rollback.sh          # back to the previous release
sudo infrastructure/scripts/rollback.sh <release>   # or a named one (the last 3 are kept)
npm run test:smoke -- https://<domain>           # from any computer, read-only
```

The release images stay on the server (`deploy.sh` keeps the last three), so a rollback does not rebuild anything and takes about a minute.

## Rollback across a database migration

Only needed when the release being undone changed the database in a way the old code cannot read. So far the migrations add tables, columns and indexes, make one column optional and replace one unique index; none removes a table or a column. Older code therefore usually keeps working on a newer database, and this step is rarely needed. Check the release notes of each migration.

```
sudo infrastructure/scripts/rollback.sh --restore-db
```

It restores the `pre-deploy` backup taken just before that release. **Anything entered since that deployment is removed from the live system**; it is kept in a safety backup made first. Tell users before doing this.

## Rollback of this review's changes

| Change | How to undo |
|---|---|
| Code changes ([13](13-BUG-FIX-REPORT.md)) | Revert the files (once the project is in Git: revert the commit) and redeploy |
| Development database cleanup | `pg_restore --clean --if-exists --no-owner -d nexzware_crm backups/nexzware_crm-pre-launch-2026-12-31.dump` |
| Recording retention switch | Settings → Data retention |
| Storage alert levels | Settings → Alerts |

## Tested?

| Step | Tested |
|---|---|
| Automatic rollback in `deploy.sh` when health checks fail | **No record of a test.** Try it on staging by deploying a release with a broken setting. |
| `rollback.sh` on a server | **No**: do it on staging before launch |
| Database restore | yes, on the development database ([11](11-BACKUP-AND-RESTORE.md)) |

**Before launch**: deploy twice on staging, roll back once, restore once, and sign in after each step.
