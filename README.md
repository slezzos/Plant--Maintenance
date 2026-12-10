# Plant maintenance

A maintenance board for the concrete plant: PM schedule, work orders, equipment (with photos), wear-part forecasts, spare parts and history. Works in any browser and installs on phones like an app.

## How it's put together

| Piece | Where it lives |
| --- | --- |
| The site (`index.html`, `sw.js`, icons) | This repository, published by Netlify |
| Data, logins and photos | Supabase |
| Database rules | `supabase/schema.sql` |
| Supabase address and public key | `config.js` |

Every push to the `main` branch republishes the site automatically.

## Who can do what

- **Manager**: everything, including deleting items and approving people (Settings → Team). The first account created becomes the manager.
- **Crew**: view the board, mark jobs done, log repairs, update parts, add photos.
- **Waiting for approval**: new sign-ups see nothing until a manager approves them.
- **No access**: someone you've removed.

## One-time setup

1. In Supabase, create a project, open **SQL Editor**, paste in `supabase/schema.sql` and run it.
2. In Supabase **Project Settings → API**, copy the Project URL and the `anon` public key into `config.js`.
3. In Supabase **Authentication → URL Configuration**, set the Site URL to the Netlify address.
4. In Netlify, choose **Add new site → Import from Git**, pick this repository, and deploy (no build command needed).
5. Open the site, create your account (you become the manager), then invite employees to sign up.
