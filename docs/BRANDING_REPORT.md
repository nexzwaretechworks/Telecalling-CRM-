# Branding report: Telecalling CRM

31 December 2026. The product is now **Telecalling CRM**, with the new logo. Nexzware appears only as the developer: in the footer credit, on the Contact & support page, and in the company details on documents. Nothing was deployed.

![Sign-in page](screenshots/login.png)

## What changed

| Place | Now |
|---|---|
| Product name | "Telecalling CRM" everywhere the product is named: page titles, sign-in, sidebar, notifications, PDF and Excel headers, authenticator app label, API documentation |
| Sign-in page | Logo (221 px wide), "Welcome Back", "Sign in to your account", Email or employee ID, Password, Remember me, Forgot password?, **Sign In**, Contact Support (email and phone), footer. Sign-in itself is unchanged |
| Sidebar | Full logo (168 px wide) when expanded; the handset icon (36 px) when collapsed |
| Phone and tablet header | Handset icon on phones, full logo (137 px) on tablets |
| Dark theme | A dark version of the logo: the navy text becomes near-white and "CRM" a lighter blue, so both stay readable. The handset keeps its colour |
| Footer | "© {current year} Telecalling CRM. All rights reserved." and "Developed by Nexzware", which opens https://nexzware.com/ in a new tab. Inside the app it also links to Contact support |
| Browser tab | Title "Page · Telecalling CRM"; favicons 16, 32 and 48 px; Apple touch icon |
| Installable app | New manifest: name Telecalling CRM, icons 192 and 512 px plus a maskable icon, opens on the Dashboard |
| Push notifications | Telecalling CRM icon and title |
| Contact & support page | Nexzware with "Developer of Telecalling CRM" and clickable phone, Telegram, email, website and address |
| Default address | Now ends "Chennai 600 029, Tamil Nadu, India" |
| Windows scripts and docs | setup.bat, start.bat, stop.bat, README and VPS guide say Telecalling CRM |

The old "N" mark and `icon.svg` were removed.

## Central configuration

- **Defaults**: `packages/shared/src/company.ts` (`COMPANY`) holds the product name, the developer and the contact details. Server, PDFs, exports and web all read it.
- **Web identity**: `apps/web/src/lib/branding.ts` holds `appName`, `logo`, `logoDark`, `icon`, `developer`, `website`, `email`, `phone` and `address`.
- **Components**: `AppLogo` and `AppIcon` (`components/brand.tsx`), `CompanyFooter` and `ContactCards` (`components/company.tsx`).
- **Settings → Company** still overrides the contact details at run time. An uploaded logo replaces the built-in one. If the product is renamed there, the app shows the icon with the new name, so the wordmark never contradicts it.

Your database was not changed. Its organization has no saved branding, so it takes the new defaults.

## Assets added

In `apps/web/public/branding/`, all made from the original file by `node apps/web/scripts/brand-assets.mjs`:

| File | Use |
|---|---|
| `telecalling-crm-logo.png` | Wordmark, light theme (1200 px wide, transparent) |
| `telecalling-crm-logo-dark.png` | Wordmark, dark theme |
| `telecalling-crm-icon.png` | Handset, 512 px, transparent |
| `favicon-16.png`, `favicon-32.png`, `favicon-48.png` | Browser tab |
| `apple-touch-icon.png` | iPhone and iPad home screen |
| `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` | Installed app |

The original logo is kept in `apps/web/branding/telecalling-crm-logo-source.png`. To change the logo later, replace that file and run the script again.

## Files modified

- **Created:**
  - `apps/web/src/lib/branding.ts`
  - `apps/web/src/app/manifest.ts`
  - `apps/web/scripts/brand-assets.mjs`
  - `tests/e2e/branding.spec.ts`
  - `docs/BRANDING_REPORT.md`
- **Web:**
  - `components/brand.tsx` (rewritten)
  - `components/company.tsx` (footer)
  - `components/shell.tsx`
  - `components/company-settings.tsx` (logo hint)
  - `app/layout.tsx`
  - `app/login/page.tsx`
  - `app/(app)/contact/page.tsx`
  - `public/sw.js`
  - `public/icon.svg` (removed)
- **Server:**
  - `packages/shared/src/company.ts`
  - `packages/domain/src/brand.ts` (PDF letterhead line)
  - `packages/domain/src/exporters.ts` (Excel header line)
  - `packages/domain/src/push.ts`
  - `packages/domain/src/auth.ts`
  - `apps/api/src/app.ts`
- **Tests:**
  - `tests/integration/branding.test.ts` and `enquiry.test.ts` (new name)
  - `tests/e2e/flows.spec.ts` and `course-crm.spec.ts` ("Sign In" button). The reschedule test now uses a follow-up no other test touches; before, it could clash with a parallel test.
- **Other:**
  - `setup.bat`, `start.bat`, `stop.bat`
  - `infrastructure/scripts/preflight.sh`
  - `README.md`, `docs/VPS_DEPLOYMENT.md`
  - `docs/screenshots/dashboard.png`, `login.png`, `overview.png`

## Tests

| Check | Result |
|---|---|
| Type checks (server, web, tests) and lint | Pass |
| Unit, component and integration tests | 178 pass |
| Production web build | Pass |
| Browser tests on a separate copy | 34 pass (plus 8 sign-in steps), including the new branding tests below |

The new branding tests check:
- **Sign-in page**: logo, title, Welcome Back, Contact Support link, footer text and the Nexzware link (new tab), favicon, manifest and all its icons, no "Nexzware Connect" text, no broken images, no console errors.
- **Sidebar**: logo in light and dark (the right file for each), expanded and collapsed.
- **Phone header**: the icon is shown.

The existing tests covered every page at 8 screen sizes, accessibility in light and dark, and all workflows, and all pass.

## Remaining issues

- **Company name in documents:** PDF letterheads and Excel title rows still print the company name from Settings → Company ("NEXZWARE") with its address. That is your organization's record in the database, which I did not change. The line under it now says "Telecalling CRM". If documents should not show Nexzware, change **Company name** in Settings → Company.
- **Saved address:** your organization's address in the database still ends "Chennai 600 029, India". Add "Tamil Nadu" in Settings → Company; the new default applies only to fresh installations.
- **Internal names stay as they were:** the package names (`@nexzware/...`), the database name, the project folder, the demo login domain, and the cron marker in `install-cron.sh`. The cron marker identifies existing cron entries, so changing it would leave them behind. None of these appear in the interface.
- **Authenticator apps:** two-step sign-in already set up keeps its old label in the app (for example "Nexzware Connect CRM"). The codes still work; only new set-ups show "Telecalling CRM".
- **Older screenshots:** the telecaller manual and the testing report still show the old logo.
