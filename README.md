# Clean Dog Club

Loyalty app for Clean Dog Tivoli. Two web apps on one database:

- **Customer app** (`/`, Italian and English): sign-up with a one-time email code, club card with QR, paws, points, vouchers, activity history.
- **Staff app** (`/staff/`, Italian): PIN login, scan the card (or search by mobile), record wash coins and boutique spend, apply a voucher, undo.

The app never takes payment. This repository holds **stage 1 (core)**. Bookings and packages (stage 2), shop (stage 3), levels, friends, challenge, notifications, terms and privacy (stage 4) are not built yet.

## Structure

| Path | What it is |
| --- | --- |
| `web/` | The site as served. Plain HTML, CSS and JavaScript: nothing to build. |
| `web/js/app.js`, `web/js/staff.js` | Customer app and staff app. |
| `web/i18n/it.json`, `web/i18n/en.json` | All customer-facing text, one file per language. |
| `web/config.js` | Supabase address and publishable key (public by design). |
| `web/vendor/` | Pinned libraries: supabase-js 2.45.4, qrcode-generator 1.4.4, jsQR 1.4.0. |
| `supabase/migrations/` | The database: tables, club rules, and the functions the apps call. |
| `supabase/tests/club_rules_test.sql` | Automated tests for the club rules. |
| `netlify.toml` | Hosting settings (publish folder `web`). |

## How it works

- Hosting: Netlify. Database and login: Supabase (EU region).
- Every table has row-level security on and no direct access. The apps only call functions:
  `club_*` for signed-in customers, `staff_*` for staff (each needs a shift token obtained with the PIN).
- Balances are never stored. Paws and points are always calculated from the entries, so every operation can be undone exactly. Undo is logged with staff name and time in `audit_log`.
- All rule numbers (paws for a free wash, expiry months, points per euro, voucher size, wash prices, PIN lock) are rows in the `settings` table. Change a number there and the apps follow.

## Staff access

A device is activated once with the shop's device code, then each staff member opens a shift with a personal 4-digit PIN (5 wrong attempts lock for 10 minutes; a shift lasts 12 hours). Codes and PINs are stored only as hashes and are **not** in this repository.

To add a staff member or change a PIN, run in the Supabase SQL editor (choose your own values):

```sql
insert into public.staff (name, pin_hash)
values ('Name', extensions.crypt('0000', extensions.gen_salt('bf')));

update public.staff set pin_hash = extensions.crypt('0000', extensions.gen_salt('bf')) where name = 'Name';

update public.staff_config set device_code_hash = extensions.crypt('new-device-code', extensions.gen_salt('bf')) where id = 1;
```

## Rule tests

Paste `supabase/tests/club_rules_test.sql` into the Supabase SQL editor and run it. It works inside a transaction that is rolled back, so it leaves no data. It ends with `ALL RULE TESTS PASSED`, or stops at the first rule that fails.

## Deploy

Netlify project `cleandog-club`, publish folder `web`, no build command.

## Email codes (Supabase dashboard)

Customer login uses a one-time code sent by email. In Supabase → Authentication:

- Supabase only lets you edit email templates after a custom SMTP sender is set. Until then the email carries a sign-in link (the app accepts it). Once SMTP is set, add the code `{{ .Token }}` to the "Magic link or OTP" and "Confirm sign up" templates.
- URL configuration → Site URL: the app's address.
- Before real customers: set a custom SMTP sender. Supabase's built-in sender only delivers to the project's own team and only a few emails per hour.
