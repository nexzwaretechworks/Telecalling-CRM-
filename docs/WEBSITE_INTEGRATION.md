# Connect the enquiry form on nexzware.com

The live website has not been changed. This page has everything the website team needs.

## How it works

The form sends the enquiry from the visitor's browser to the CRM. The CRM checks it, joins it to an existing lead with the same phone number or creates a new one, assigns it, and books a first follow-up.

## Set up

1. In the CRM open **Settings, Company** and copy the **website form key** (`pk_...`). The key only says which company the enquiry belongs to. It is not a secret.
2. Add one of the forms below to the website with your CRM address and key.
3. Try it first on the CRM page **More, Website enquiry test**.

## Request

`POST https://YOUR-CRM/api/v1/public/leads`

| Header | Value |
|---|---|
| `Content-Type` | `application/json` |
| `X-Site-Key` | your website form key |

```json
{
  "name": "Visitor Name",
  "phone": "+91 10000 00000",
  "email": "visitor@example.com",
  "company": "Example Traders",
  "service": "Web development",
  "message": "We need a new website",
  "preferredCallbackAt": "2027-01-04T11:00:00+05:30",
  "consent": { "accepted": true, "text": "I agree that Nexzware may contact me about this enquiry." },
  "sourcePage": "https://nexzware.com/contact",
  "utm": { "source": "google", "campaign": "new-year" },
  "website": ""
}
```

`name`, `phone` and `consent` are required. Send the exact consent sentence that the visitor saw, because it is stored as proof. `website` is a trap for bots: keep the field in the page, hidden, and always empty.

## Response

| Status | Meaning |
|---|---|
| `202` | `{ "received": true, "message": "Thank you. Our team will contact you soon." }`. The answer is the same for new and known customers, so nobody can use the form to find out who is a customer. |
| `401` | The key is wrong |
| `422` | `{ "error": { "code": "...", "message": "...", "details": [{ "path": "phone", "message": "..." }] } }` |
| `429` | More than 8 enquiries in 10 minutes from one address |

Send the request from the browser. If your website server sends it, all visitors share one address and reach the limit quickly.

## Plain JavaScript

```html
<form id="enquiry">
  <label>Name <input name="name" required></label>
  <label>Phone <input name="phone" type="tel" required></label>
  <label>How can we help? <textarea name="message"></textarea></label>
  <input name="website" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px">
  <label><input type="checkbox" name="consent" required> <span id="consent-text">I agree that Nexzware may contact me about this enquiry.</span></label>
  <button>Send</button>
  <p id="enquiry-status" role="status"></p>
</form>
<script>
  document.getElementById('enquiry').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target, f = new FormData(form), status = document.getElementById('enquiry-status');
    status.textContent = 'Sending...';
    try {
      const res = await fetch('https://YOUR-CRM/api/v1/public/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Site-Key': 'pk_YOUR_KEY' },
        body: JSON.stringify({
          name: f.get('name'), phone: f.get('phone'), message: f.get('message') || undefined, website: f.get('website'),
          sourcePage: location.href,
          consent: { accepted: f.get('consent') === 'on', text: document.getElementById('consent-text').textContent },
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error?.details?.[0]?.message ?? body.error?.message);
      form.reset(); status.textContent = 'Thank you. Our team will call you soon.';
    } catch (err) { status.textContent = err.message || 'Please try again, or call +91 97910 70214.'; }
  });
</script>
```

## React or Next.js

Copy `apps/web/src/components/enquiry-form.tsx` into the website project. It has no other dependencies.

```tsx
<EnquiryForm apiUrl="https://YOUR-CRM" siteKey="pk_YOUR_KEY" services={['Web development', 'Mobile app development']} />
```

Service names should match **Settings, Services**. An unknown name is kept in the message. If the website uses a Content-Security-Policy, add the CRM address to `connect-src`.
