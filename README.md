<p align="center">
  <img src="docs/pennywise.svg" alt="PennyWise — your spending, bills and savings in one place. Illustrative dashboard with sample amounts." width="100%">
</p>

<p align="center">
  <a href="https://github.com/madhav976/Pennywise/releases"><strong>Android releases</strong></a> &nbsp; · &nbsp;
  <a href="#a-month-in-pennywise">Features</a> &nbsp; · &nbsp;
  <a href="#run-locally">Run locally</a> &nbsp; · &nbsp;
  <a href="docs/RELEASE.md">Release guide</a> &nbsp; · &nbsp;
  <a href="https://pennywise-indol.vercel.app/">Website</a>
</p>

# PennyWise

Track everyday purchases, check upcoming bills and see how much you’ve put aside. PennyWise runs on Android and the web. Manual tracking works without an AI key.

> [**Install PennyWise for Android**](https://pennywise-indol.vercel.app/install) or [use PennyWise on the web](https://pennywise-indol.vercel.app/login). The install page includes the APK checksum and signing certificate.

## A month in PennyWise

| | What you can do |
| --- | --- |
| **01 &nbsp; Set up accounts** | Record opening balances and income. Track transfers between accounts without counting them as purchases. |
| **02 &nbsp; Capture a purchase** | Enter an expense or scan a receipt with Gemini. Review the merchant, amount and category before saving. |
| **03 &nbsp; Check the calendar** | Follow subscriptions and recurring expenses alongside upcoming payment dates. |
| **04 &nbsp; Track a goal** | Add contributions and see how much is left to save. |
| **05 &nbsp; Review the month** | Explore spending by category and compare months. Optionally ask Gemini a question about your records. |

## Your data and AI

PennyWise syncs financial records with Supabase. The app keeps a local copy for offline viewing. Signing out clears local financial data, chat history and old device-only credentials. Gemini keys saved to your account remain available after signing in on web and Android v1.0.5 or later.

**Gemini is optional.** In Settings, choose Save to account to store your key encrypted in Supabase Vault. PennyWise checks your session and uses the key on the server. Other devices get the connection status only. You can replace or remove it in Settings. Old device-only keys require an explicit save. Scanning sends a receipt image. Chat sends your message, recent chat history and financial context, including balances and recent transactions. Check the data before sharing it.

[Privacy policy](src/app/privacy/page.tsx) · [Policy text](src/lib/policies.json) · [Delete your profile](https://pennywise-indol.vercel.app/delete-account) · [Report a security issue](SECURITY.md)

## Run locally

Use Node.js 24, npm and a dedicated Supabase development project.

```sh
git clone https://github.com/madhav976/Pennywise.git
cd Pennywise
npm ci
```

1. Copy [.env.example](.env.example) to `.env.local`. Set the local origin, public Supabase URL and publishable key. Keep the Supabase secret on the server.
2. Apply the [migrations](supabase/migrations) in order to an empty development project. For an existing database, review its migration history first.
3. Enable email confirmation and configure [signup and recovery links](docs/RELEASE.md#supabase).
4. Run `npm run dev` and open [localhost:3000](http://localhost:3000).

<details>
<summary><strong>Developer commands</strong></summary>

| Command | Purpose |
| --- | --- |
| `npm test` | Run the Vitest suite |
| `npm run typecheck` | Check TypeScript |
| `npm run build` | Build the hosted Next.js app and API |
| `npm run build:capacitor` | Export the mobile client to `out/` |
| `npx cap sync android` | Copy the export and sync plugins |
| `npx cap open android` | Open the native project in Android Studio |

Run the two build commands separately. The mobile export temporarily stages server files and restores them on completion.

</details>

<details>
<summary><strong>Project map</strong></summary>

| Area | Stack |
| --- | --- |
| [Web app](src/app) · [Components](src/components) | Next.js, React, TypeScript, Tailwind CSS |
| [API](src/app/api) · [Database](supabase/migrations) | Next.js route handlers, Supabase Auth, PostgreSQL |
| [Android](android) | Capacitor 8, Android SDK 36, JDK 21 |
| [Homepage](src/components/site) and [Android downloads](src/app/install) | Next.js on the same origin as the tracker |
| [Tests](tests) | Vitest |

</details>

---

<p align="center"><strong>PennyWise</strong> &nbsp; ✦ &nbsp; Built by <a href="https://github.com/madhav976">Madhav Saini</a></p>
