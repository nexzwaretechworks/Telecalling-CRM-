# Known limitations

## Never tried with the real service

These parts were built from the providers' public documentation and tested against a stand-in. Nobody has confirmed them with a real account yet:

- Exotel calls and call results
- WhatsApp Cloud API, Telegram
- Groq, Gemini, OpenRouter and Ollama
- Amazon S3
- Browser push notifications outside a test browser

## Not included

| Topic | Today | What it would take |
|---|---|---|
| Mute, hold, transfer and hang-up during **real** calls | Exotel click-to-call has no such commands. The buttons are disabled and explain why. They work in demo mode. | A provider with a browser phone (WebRTC) |
| Automatic (predictive) dialling | Switched off on purpose | Provider support and a legal check |
| Email and SMS | Removed. Messages go by WhatsApp or Telegram | Adding an email or SMS provider back (SMS in India needs DLT registration) |
| WhatsApp templates approved by Meta | Free text only, inside the 24-hour window | Template sending |
| Online payments | Payments are confirmed by a person with a reference | Razorpay, Stripe or similar, with verified webhooks |
| National DND register check | Own do-not-call list only | Your telemarketing provider's scrubbing service |
| Self-service password reset | An administrator sets a new password | An email or SMS provider |
| Live listening to an agent's call | Not available | Provider support |
| Interface language | English. The assistant also understands Tamil and Tanglish | Translation |

## Behaviour to know

- **Built-in assistant**: covers common sentences. Unusual wording gets a question back rather than a guess. Very mixed Tanglish can miss the customer's name.
- **Voice input** uses the browser's speech recognition. Chrome and Edge support it, and their makers may process the audio. Accuracy in Tamil depends on the browser and was not measured.
- **Demo recordings** are a generated tone, not speech.
- **New provider keys** take effect after the API and worker restart.
- **Reminders** arrive up to 15 seconds late if Redis was down at that moment.
- **Imports** are limited to 5,000 rows a file.
- **On phones** wide tables scroll sideways inside their card. The Call Desk works on phones but is designed for 1366 pixels and wider.
- **Capacity**: designed for about 100 people. No load test at that size was made.

## Legal

The CRM offers calling hours, consent records, a do-not-call list, retention and erasure. It has not been reviewed for compliance with TRAI, TCCCPR or DPDP rules. See the last section of [DEPLOYMENT.md](DEPLOYMENT.md).
