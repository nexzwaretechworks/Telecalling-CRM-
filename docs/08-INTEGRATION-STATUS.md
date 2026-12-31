# 08 · Integration status

31 December 2026. No real call, message, invoice or notification was sent to anyone during testing, and nothing was purchased.

| Integration | Status | Evidence / what is missing |
|---|---|---|
| PostgreSQL | **LIVE VERIFIED** (local) | Every test ran against PostgreSQL 18.6; the production stack uses PostgreSQL 16 in Docker (tried once earlier, see [TESTING_REPORT.md](TESTING_REPORT.md)). Not yet on the VPS. |
| Redis (queues, rate limits) | **LIVE VERIFIED** (local) | Redis 5.0 locally; Redis 7 in the production stack |
| Local server storage (documents, recordings) | **LIVE VERIFIED** (local) | `storage.test.ts`: upload, signed download, recording archive, retention. The planned option for the VPS. |
| Amazon S3 / S3-compatible storage | NOT REQUIRED for launch · code complete, **MISSING CREDENTIALS** | `STORAGE_PROVIDER=s3`, `AWS_REGION`, `AWS_S3_BUCKET`, optional `AWS_S3_ENDPOINT`. Never tried with a real bucket. |
| Exotel telephony (click-to-call, call events, recordings) | **MISSING CREDENTIALS** · code complete | Webhook handling tested with a stand-in: wrong secret, replay, wrong order, unknown call, late and duplicate events (`calls.test.ts`). Needs an Exotel account with KYC, an ExoPhone, an API key and token, the account SID, a webhook secret and a public `https://` address. Until then calls run in **DEMO MODE**, clearly labelled. |
| Calling without Exotel, in production | **SAFELY DISABLED** (added 31/12/2026) | With `TELEPHONY_PROVIDER=mock` and `NODE_ENV=production` the API refuses simulated calls (409), so no fake calls, recordings or call figures are created; the Call Desk and reminders show **Dial on your phone** (a `tel:` link). Test: `launch.test.ts` › telephony not connected in production |
| WebRTC browser phone | NOT IMPLEMENTED | Exotel click-to-call rings the agent's phone. Mute, hold and transfer during real calls need a provider with WebRTC; those buttons are disabled with an explanation. |
| WhatsApp Business (Cloud API) | **MISSING CREDENTIALS** · code complete | Messages are stored and labelled **Sandbox** while `MESSAGING_LIVE=false`. Needs a Meta Business account, phone number ID and permanent token. Templates approved by Meta are not built: free text only, inside the 24-hour window. |
| Telegram | **MISSING CREDENTIALS** · code complete | Bot token. Free. |
| SMTP / Amazon SES email | NOT IMPLEMENTED | Removed earlier at the owner's request. Password resets go to an administrator, and the sign-in page says so. |
| SMS | NOT IMPLEMENTED | Removed at the owner's request. SMS in India also needs DLT registration. |
| Web Push (VAPID) | **CONFIGURED BUT UNVERIFIED** | Keys are set in the development `.env`. The code subscribes the browser and sends through the web-push library; only the rule that a push shows no customer details unless the employee allows it is covered by a test (`enquiry.test.ts`). In-app notifications (bell, unread count, opening the record) are tested end to end ([03](03-FUNCTIONAL-TEST-REPORT.md)). Delivery to a real phone or a closed browser has **not** been tried. Generate new keys for production: `npx web-push generate-vapid-keys`. |
| Calendar integration (Google, Outlook) | NOT IMPLEMENTED | The CRM has its own calendar; follow-ups create and move its entries automatically. |
| Payment gateway (Razorpay, Stripe) | NOT IMPLEMENTED | Payments are confirmed by an authorized person with a reference (UTR); the CRM never marks an invoice paid without one. |
| AI providers (Groq, Gemini, OpenRouter, Ollama) | Optional · **MISSING CREDENTIALS** | The built-in command parser works without any provider (**LIVE VERIFIED**, `AI_PROVIDER=none`). Outside providers were tested against a stand-in only. |
| ClamAV virus scanning | Optional · not configured | `CLAMAV_HOST`, then Settings → Uploads |
| Let's Encrypt certificates | **CONFIGURED BUT UNVERIFIED** | `infrastructure/scripts/ssl-init.sh`; needs the real domain pointing at the VPS. Renewal never tried. |
| Off-site backups (rclone crypt) | **CONFIGURED BUT UNVERIFIED** · **MISSING CREDENTIALS** | `OFFSITE_REMOTE` must be an rclone **crypt** remote (the script refuses an unencrypted one). Needs a storage account (for example Backblaze B2, Google Drive). |
| Website enquiry form (nexzware.com) | Built · **not installed** on the website | Endpoint, site key and anti-spam tested; [WEBSITE_INTEGRATION.md](WEBSITE_INTEGRATION.md). The live website was not touched. |

## Where to put credentials

Production values go in `.env.production` on the VPS only (template: `.env.production.example`). Provider keys can also be entered in **Settings → Integrations**, where they are stored encrypted and take effect after the API and worker restart. Never commit them. Every variable is described in [ENVIRONMENT.md](ENVIRONMENT.md).

## How to verify each one, when credentials arrive

| Integration | Safe verification |
|---|---|
| Exotel | Set `TELEPHONY_PROVIDER=exotel` on a staging copy, call **your own** mobile from the Call Desk, check the call events, recording and outcome appear. Then confirm calling rules (hours, DND, consent) with Exotel and a legal adviser before calling customers. |
| WhatsApp / Telegram | Send to a team member's number with `MESSAGING_LIVE=true` on staging; check it arrives and the CRM shows it as sent, not Sandbox |
| Web Push | Allow notifications in Chrome on a phone, assign yourself an enquiry, close the browser, check the notification arrives and opens the enquiry |
| Off-site backup | `sudo infrastructure/scripts/backup.sh --label manual`, then restore that copy on a test machine ([11](11-BACKUP-AND-RESTORE.md)) |
| S3 | Upload a document on staging, download it, check the object is private in the bucket |
