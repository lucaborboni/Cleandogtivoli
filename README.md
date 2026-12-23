# Clean Dog Club

Loyalty app for Clean Dog Tivoli. Two web apps on one database:

- **Customer app** (`/`, Italian and English): sign-up and login with email and password, club card with QR, paws, points, vouchers, activity history, wash bookings and packages, boutique shop with collect-in-store orders, food timer, levels, friend code, monthly challenge, offers, notifications, dog profile and photo album, info, club rules, privacy (download or delete your data).
- **Staff app** (`/staff/`, Italian): PIN login, scan the card (or search by mobile), record wash coins and boutique spend, apply a voucher, undo; bookings agenda; orders; product catalogue and offers; club rules (owner only).

The app never takes payment. All four stages of the specification are built:

| Stage | Contents |
| --- | --- |
| 1 · Core | Sign-up, login, club card, paws, points, vouchers, expiry, history, staff till flow, undo. |
| 2 · Washes | 30-minute bookings on one tub from the opening hours, staff agenda and blocks, wash packages. |
| 3 · Shop | Product file upload (.xlsx or .csv) with preview, photos, basket, orders for collection, food timer. |
| 4 · Club | Levels (Friend, Club, Ambassador) with 10% head start, friend code rewards and milestones, monthly challenge, offers and news, notifications with a weekly promotional limit, dog profile, album, info, terms, privacy. |

Phone notifications (web push): a member taps "Attiva le notifiche" in the app, allows them on the phone, and every Club message then also arrives as a normal notification. On iPhone this works only when the app has been added to the Home Screen (iOS 16.4 or later). Not built: messages by email; they need the shop's email sender (see the last section).

## Structure

| Path | What it is |
| --- | --- |
| `web/` | The site as served. Plain HTML, CSS and JavaScript: nothing to build. |
| `web/js/app.js`, `web/js/staff.js` | Customer app and staff app. |
| `web/banco/`, `web/js/counter.js` | Sign-up page for the tablet at the counter. |
| `web/sw.js` | Service worker: shows the phone notifications and opens the app when one is tapped. |
| `web/js/files.js` | Reads the product file (.xlsx, .csv), unpacks photo .zip files and shrinks photos, in the browser. |
| `web/i18n/it.json`, `web/i18n/en.json` | All customer-facing text, one file per language. |
| `web/config.js` | Supabase address and publishable key (public by design). |
| `web/vendor/` | Pinned libraries: supabase-js 2.45.4, qrcode-generator 1.4.4, jsQR 1.4.0. |
| `supabase/migrations/` | The database: tables, club rules, and the functions the apps call. |
| `supabase/functions/product-photo/` | Edge function that stores a product photo sent by staff. |
| `supabase/functions/push-send/` | Edge function that sends a new message to the member's phones. |
| `supabase/functions/app-join/` | Edge function that creates a new customer's login (email and password, no code). |
| `supabase/functions/app-pass/` | Edge function for the one-time passes: counter sign-up, its QR code, and the iPhone Home Screen login. Deploy with JWT verification off. |
| `supabase/tests/` | Automated tests for the rules, one file per stage. |
| `netlify.toml` | Hosting settings (publish folder `web`). |

## How it works

- Hosting: Netlify. Database and login: Supabase (EU region).
- Every table has row-level security on and no direct access. The apps only call functions:
  `club_*` for signed-in customers, `staff_*` for staff (each needs a shift token obtained with the PIN).
- Balances are never stored. Paws and points are always calculated from the entries, so every operation can be undone exactly. Undo is logged with staff name and time in `audit_log`.
- All rule numbers (paws for a free wash, expiry months, points per euro, voucher size, wash prices, level thresholds, friend rewards, challenge, message limits) are rows in the `settings` table. The owner changes them in the staff app, tab "Regole"; the apps follow at once.
- A daily job (`club-daily-job`, 09:00 UTC, pg_cron) ends or renews levels and creates the reminders: expiring paws, points, free wash, package and level, low food, wash rhythm, birthday, then at most one promotional message (offer or monthly challenge) per member every 7 days, never at night and only with marketing consent.
- Phone notifications: a trigger on `notifications` calls the `push-send` function (through `pg_net`) for members with a row in `push_subscriptions`. The signing key pair is created by the function on its first run and kept in `push_config`; a phone that withdrew its permission is removed automatically.
- Till messages: each confirmed visit writes messages for the customer (visit, package activated or used, voucher, free wash); they belong to the operation, so an undo removes them and leaves one message about the correction.
- Shop: categories are Cibo, Snack, Masticativi, Cosmesi, Integratori, Accessori, Cura. The "all" view groups products by category and starts with the most ordered ones (the 6 products with the highest quantity in the orders of the last 90 days; the section is hidden until there are orders).
- Staff app: the bookings tab has a day view and a week view (seven days from Monday, one call: `staff_agenda_week`); the catalogue tab can show the list of the products in the shop (`staff_products`).
- Customer login: email and password. Sign-up goes through the `app-join` function, which creates the login already confirmed (at most 60 an hour, `join_allowed`). Forgotten password, or a member who joined before passwords existed: an email link opens the app on "choose your password". On iPhone the Home Screen app keeps its own login: the member uses the same email and password there.
- Counter sign-up (`/banco/`, on the shop's tablet): name, dog, email. The `app-pass` function creates login and card and returns a one-time pass, shown as a QR code (`/#banco=...`). The customer's phone exchanges it for a login and asks for a password. A pass works once, for 10 minutes; only its SHA-256 is kept, in the login's `app_metadata`. The tablet never logs in and empties itself after each customer. Whoever signs up there gets the welcome points once (rule `counter_welcome_points`, 25; 0 turns them off), given by `counter_welcome`.
- iPhone Home Screen app: from the install screen Safari leaves a one-time pass in a cookie. Since iOS 17.2 the installed app starts with a copy of the cookies and logs in with it; otherwise the member uses email and password.
- Product photos are in the public storage bucket `products`; album photos are in the private bucket `album`, readable only by their owner.
- Deleting an account from the app removes the member, the dog, the history, the photos and the login.

## Staff access

A device is activated once with the shop's device code, then each staff member opens a shift with a personal 4-digit PIN (5 wrong attempts lock for 10 minutes; a shift lasts 12 hours). Codes and PINs are stored only as hashes and are **not** in this repository.

A staff member marked as owner (`is_owner = true`) also sees the "Regole" tab.

To add a staff member or change a PIN, run in the Supabase SQL editor (choose your own values):

```sql
insert into public.staff (name, pin_hash)
values ('Name', extensions.crypt('0000', extensions.gen_salt('bf')));

update public.staff set pin_hash = extensions.crypt('0000', extensions.gen_salt('bf')) where name = 'Name';

update public.staff set is_owner = true where name = 'Name';

update public.staff_config set device_code_hash = extensions.crypt('new-device-code', extensions.gen_salt('bf')) where id = 1;
```

## Business dashboard (sales ledger)

`/staff/dashboard.html` is the shop's business dashboard, opened from the "Cruscotto" link in the staff app header. It uses the same shift token as the staff app, so a shift must be open first.

- **Cruscotto**: month so far, revenue and margin by month against the year before, pace against last year and the best ever, product lines, weekdays, top sellers, marketing cards, customers to win back and VIPs. All of it is computed in the browser from the sales ledger.
- **Vendite**: every sale, with search and filters. Add, correct or delete a sale (delete can be undone). Choosing a known product fills in price and margin from its last sale.
- **Clienti**: everyone named on a sale, plus a card with phone, email, dog and notes. Renaming a customer to an existing name merges the two.
- **Carica dal file Excel** (owner only, bottom of the page): replaces the whole ledger with the `Consuntivo` and `Registo Clienti` sheets of the business-plan workbook. Used once to load the history; after that sales are entered here, not in the workbook.

Data lives in `ledger_sales` and `ledger_customers` (migration `stage12_sales_ledger`), reachable only through the `staff_ledger*` functions; every change is written to `audit_log` with the staff name.

## Rule tests

Paste one file from `supabase/tests/` into the Supabase SQL editor and run it; repeat for each file. Each works inside a transaction that is rolled back, so it leaves no data. It ends with a line such as `ALL STAGE 4 TESTS PASSED`, or stops at the first rule that fails.

## Deploy

Netlify project `cleandog-club`, publish folder `web`, no build command. Live at https://club.cleandogtivoli.com (staff app at `/staff/`).

## Login emails (Supabase dashboard)

The only login email is the "forgot password" link. In Supabase → Authentication:

- Login emails go out through Resend (custom SMTP in Supabase: host smtp.resend.com, port 465, user resend; the key is kept in Supabase only), from club@cleandogtivoli.com. The "Reset password" template must keep the link `{{ .ConfirmationURL }}`. DNS for the sender (DKIM and SPF records) is managed where the domain is registered.
- URL configuration → Site URL: the app's address.
- Before real customers: set a custom SMTP sender. Supabase's built-in sender only delivers to the project's own team and only a few emails per hour.

- Staff **Clienti** tab: every member, newest first, with phone, level, paws, points and wash package; a tap opens the member so a package can be activated. New sign-ups show as a banner and a dot on the tab until the list is opened on that device (`staff_members`, `staff_pulse`).

- Staff app on the Home screen: its own icon (`web/img/staff-icon-*.png`), manifest and an install card on the PIN screen and the Clienti tab (one-tap install on Android Chrome, steps on iPhone).
- Till: while a package is being activated the staff app reminds that the package price is not boutique spend, and warns if the typed spend equals the package price.
- Staff phone notifications: from the Clienti tab a staff device can turn on a web push for every new sign-up (`staff_push_subscriptions`, `staff_pushes`, trigger on `members`, sent by the `push-send` function). On iPhone the staff page must be added to the Home Screen first (`web/staff/manifest.webmanifest`).

## Poster

`poster/` holds the A4 poster for the till (QR code to the customer app). `poster.html` is the source; open it in Chrome and print to PDF (A4, no margins, background graphics on) after changing a text.

More shop materials in the same folder, printed the same way: `stazione-lavaggio.html` (A4 poster for the wash area), `cavalierino-cassa.html` (table tent for the till: A4 landscape, fold in half), `biglietti.html` (10 hand-out cards per A4 sheet, cut on the dashed lines). They share `shared.css` and `shared.js` (QR code and drawings). The numbers printed on them (5 paws, 100 points = 5 euro, 50% for a friend) are the Club rules of December 2026: reprint if the rules change.
