# Install on Windows 10 or 11

## Once

1. **Node.js**: install version 22.12 or newer (LTS) from https://nodejs.org with the default options.
2. **Docker Desktop**: install from https://www.docker.com/products/docker-desktop/. It may ask you to enable WSL 2 and restart. Open it and wait for "Engine running".
3. Unzip the project to a short path without special characters, for example `C:\nexzware-connect-crm`. Avoid OneDrive folders, because file syncing slows the start.

## First time: setup.bat

Start Docker Desktop, then double-click `setup.bat`. It:

1. creates `.env` with a new secret key,
2. installs packages,
3. creates the keys for browser notifications (VAPID). The private key stays in `.env`,
4. starts PostgreSQL and Redis and creates the tables,
5. asks you to choose: **1** create your administrator account, **2** load invented demo data, or **3** skip because the database already has your data.

## Every day: start.bat and stop.bat

Double-click `start.bat`. It checks the database, then starts the CRM and opens http://localhost:3000. It never adds demo data to a database that already has data. Keep the window open while you work.

Double-click `stop.bat` to close the CRM. It stops only the CRM's own programs and the database containers. Your data stays.

## Test browser notifications

1. Sign in and open **Profile**. Select **Enable notifications** and allow notifications when the browser asks.
2. Select **Send test notification**. A notification should appear within a few seconds.
3. Browsers allow notifications only on `http://localhost` or on `https://` addresses.

## Upload the company logo

Open **Settings → Company**, choose the logo (PNG or JPG), and select **Save**. It appears on the sign-in page, the sidebar, PDFs and Excel exports.

## If something goes wrong

| Message or symptom | Fix |
|---|---|
| "Node.js is not installed" after installing it | Close the window and open `start.bat` again, or restart Windows. |
| "Docker Desktop is not running" | Open Docker Desktop and wait until it says it is running. |
| `port is already allocated` for 5432 or 6379 | Another PostgreSQL or Redis is running. Put `POSTGRES_PORT=5433` in `.env` and change the port in `DATABASE_URL` too. For Redis use `REDIS_PORT` and `REDIS_URL`. |
| Port 3000 or 4000 in use | Close the other program. To find it: `netstat -ano \| findstr :3000`. |
| `npm install` fails behind an office proxy | `npm config set proxy http://address:port` and the same for `https-proxy`. |
| Windows Defender Firewall asks about Node.js | Allow private networks only if colleagues on your network should open the CRM. |
| The browser opens before the CRM is ready | Reload after a few seconds. |
| Start again with fresh demo data | `npm run db:reset`, then `npm run db:seed`. **This deletes everything in the development database.** |

`start.bat` is for trying the CRM and for development. For daily use by your team follow [DEPLOYMENT.md](DEPLOYMENT.md).
