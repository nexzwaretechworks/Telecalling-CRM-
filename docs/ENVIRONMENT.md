# Settings and API keys

Copy `.env.example` to `.env`. Never commit `.env`. The API stops at start-up and names the problem if a value is missing or wrong.

Keys can also be entered in the CRM under **Settings, Integrations**. They are encrypted in the database (AES-256-GCM, with a key made from `SESSION_SECRET`), are never shown again, and replace the values in `.env` after a restart of the API and worker.

## Required

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | PostgreSQL address. The default fits `docker compose up -d`. |
| `REDIS_URL` | Redis address |
| `SESSION_SECRET` | 32 or more random characters. Make one with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`. **If you change it later, stored integration keys must be entered again.** |
| `APP_URL` | The address people open. In production an `https://` address. |
| `API_URL`, `API_PORT` | The public address of the API (used for provider callbacks) and its port |
| `DEMO_LOGIN` | `true` shows the demo accounts. The API refuses to start in production with `true`. |
| `DEFAULT_TIMEZONE`, `FOLLOWUP_*` | First values for a new organization. Later changes are made in Settings. |

## Real calls: Exotel (paid)

1. Create an account at https://exotel.com and complete the KYC that Indian telecom rules require.
2. Get an ExoPhone (virtual number). Ask Exotel which number series you must use: service and promotional calls have different rules.
3. In the Exotel dashboard open **Settings, API Settings**. Copy the values:

| Variable | Exotel name |
|---|---|
| `TELEPHONY_PROVIDER` | set to `exotel` |
| `TELEPHONY_API_KEY`, `TELEPHONY_API_SECRET` | API key and API token |
| `TELEPHONY_ACCOUNT_ID` | Account SID |
| `TELEPHONY_CALLER_ID` | Your ExoPhone |
| `TELEPHONY_API_HOST` | `api.exotel.com` (Singapore) or `api.in.exotel.com` (Mumbai), as shown in your dashboard |
| `TELEPHONY_WEBHOOK_SECRET` | 32 or more random characters that you make yourself. It protects the callback address. |

4. `API_URL` must be a public `https://` address, because Exotel reports call results to `API_URL/api/v1/webhooks/telephony/exotel`.
5. Each telecaller needs their own phone number in **Profile**. Exotel rings the telecaller first, then the customer.
6. In **Settings, Calling rules** tick the compliance confirmation. Real calls stay blocked until an administrator does this.

The adapter follows Exotel's published API but has **not been tried with a real Exotel account**. Make one call to your own phone first. Exotel click-to-call has no mute, hold, transfer or hang-up command, so those buttons are disabled and the phone's own keys are used. References: [make a call](https://developer.exotel.com/api/make-a-call-api), [status callback](https://developer.exotel.com/docs/voice-v1/api-reference/status-callback).

## Email and SMS

The CRM does not send email or SMS. Customer messages go by WhatsApp or Telegram, and reminders reach people in the CRM and as browser notifications.

## WhatsApp Cloud API (Meta, paid per conversation or template)

1. Create a Business app at https://developers.facebook.com/apps and add the WhatsApp product.
2. **WhatsApp, API Setup** shows the `WHATSAPP_PHONE_NUMBER_ID` (not the phone number itself).
3. Create a permanent token: https://business.facebook.com/settings, System users, generate a token with `whatsapp_business_messaging`. This is `WHATSAPP_ACCESS_TOKEN`. The token on the API Setup page expires after a day.

Free text only reaches customers who wrote to you in the last 24 hours. Messages that start a conversation need a template approved by Meta, which this version does not send.

## Telegram bot (free)

Open [@BotFather](https://t.me/BotFather), send `/newbot`, and copy the token to `TELEGRAM_BOT_TOKEN`. A bot can only write to people who have opened a chat with it.

## The live switch

`MESSAGING_LIVE=false` keeps WhatsApp and Telegram messages in the sandbox even when keys exist. Set it to `true` only when you want customers to receive them.

## AI assistant (optional)

The assistant understands common English, Tamil and Tanglish commands without any provider and without sending data anywhere. A provider helps with unusual wording and long transcripts. The user is asked before anything is sent.

| Provider | Key | Notes |
|---|---|---|
| Ollama | none | Runs on your computer: https://ollama.com. `AI_PROVIDER=ollama`, `OLLAMA_MODEL=llama3.2`. Data stays with you. |
| Groq | https://console.groq.com/keys | Also turns recordings into text (Whisper). |
| Google Gemini | https://aistudio.google.com/apikey | Read the data-use terms: free and paid tiers differ. |
| OpenRouter | https://openrouter.ai/keys | Set `OPENROUTER_MODEL` too. |

Providers rename models often. If a request fails with "model not found", put a current name in the `_MODEL` variable.

## Browser notifications

`npx web-push generate-vapid-keys` prints `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. Set `VAPID_SUBJECT=mailto:you@yourcompany.com`. Each person switches notifications on in Profile. Browsers need `https://` (localhost also works).

## Files

`STORAGE_PROVIDER=local` keeps files in `STORAGE_LOCAL_PATH`. For Amazon S3 set `s3`, `AWS_REGION` and `AWS_S3_BUCKET`, and give the server an IAM role (best) or the standard `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` variables with `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on that bucket only. `AWS_S3_ENDPOINT` is for S3-compatible services. Keep the bucket private.

## Production on a VPS

`.env.production.example` lists the production-only settings: `DOMAIN`, `EDGE_MODE`, `PROXY_PORT`, `LETSENCRYPT_EMAIL`, `DATA_DIR`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `BACKUP_KEEP_DAYS`, `BACKUP_FILES_LOCAL`, `OFFSITE_REMOTE`, `OFFSITE_KEEP_DAYS` and the memory limits. Compose builds `DATABASE_URL`, `REDIS_URL` and `STORAGE_LOCAL_PATH` from them. See [VPS_DEPLOYMENT.md](VPS_DEPLOYMENT.md).
