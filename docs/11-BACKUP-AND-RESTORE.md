# 11 · Backup and restore

## On the VPS (production)

| What | How | Kept |
|---|---|---|
| Database, nightly at 01:30 | `infrastructure/scripts/backup.sh` from `/etc/cron.d/nexzware-crm` (`sudo infrastructure/scripts/install-cron.sh`). `pg_dump` custom format, checked with `pg_restore --list`, SHA-256 checksum. | `DATA_DIR/backups/daily/`, `BACKUP_KEEP_DAYS` (14) |
| Before every deployment | `deploy.sh` runs `backup.sh --label pre-deploy` | `backups/pre-deploy/` |
| Off-site, encrypted | the same run copies the dump and syncs `storage/` (documents, recordings) to `OFFSITE_REMOTE`, which must be an rclone **crypt** remote: files are encrypted before they leave the server | `OFFSITE_KEEP_DAYS` (30) |
| Status | written to `storage/.system/backup-status.json`; Settings → Alerts → Server health shows it; Super Admins are alerted when a backup fails or is older than 26 hours | |

Manual backup: `sudo infrastructure/scripts/backup.sh --label manual`

### Restore on the VPS

```
sudo infrastructure/scripts/restore.sh /srv/nexzware-crm/backups/daily/database-<date>.dump [files-<date>.tar.gz]
```

It checks the checksum and the dump, takes a **pre-restore backup** of the current database, moves the current storage folder aside (never deletes it), stops the app, restores, and starts the app. From off-site: `rclone copy <remote>:database/daily/database-<date>.dump /tmp/` (rclone decrypts it), then run `restore.sh` on it. Full guide: [VPS_DEPLOYMENT.md, section 15](VPS_DEPLOYMENT.md#15-restore-from-a-backup).

## Anywhere with Node.js (development, or a server without Docker)

```
npm run db:backup     # pg_dump to backups/<database>-<time>.dump, then restore test
```

Every backup is **restored into a throwaway database and compared table by table** before it is reported as good; the throwaway database is then dropped. Restore by hand:

```
pg_restore --clean --if-exists --no-owner -d <database> backups/<file>.dump
```

## Restore tests carried out (31/12/2026)

| Backup | Restored into | Result |
|---|---|---|
| `backups/nexzware_crm-pre-launch-2026-12-31.dump` (285 KB), taken before any change | `nexzware_restore_check` | 66 tables, 437 rows; per-table row counts identical (fingerprint `3d9987a1…`) |
| `backups/nexzware_crm-2026-12-31T06-42-14.dump` (278 KB), taken by the cleanup tool | `nexzware_crm_restore_check_<time>` | 66 tables, 437 rows match; then the cleanup ran |

**Not yet tested**: `restore.sh` and an off-site restore on the VPS. Do both on staging before launch ([10](10-HOSTINGER-DEPLOYMENT.md#launch-order)) and once a quarter afterwards: restore last night's off-site copy into a test machine and sign in.

## Recovery targets with the default schedule

| | |
|---|---|
| Worst-case data loss (RPO) | up to 24 hours (nightly backup). Run `backup.sh` more often from cron for less, for example every 6 hours. |
| Time to restore (RTO) | minutes for the database at the measured sizes (84 MB at 100,000 enquiries); longer for a large recordings folder from off-site |
| Loss of the whole VPS | rebuild from the Git repository plus the off-site copy. Without `OFFSITE_REMOTE`, a lost VPS means lost data. |

## The backups folder

`backups/` is in `.gitignore`. The dumps hold personal data: keep them private and delete old development dumps when no longer needed.
