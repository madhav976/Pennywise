# PennyWise release checklist

## Supabase

Use a separate staging project first. For existing installations compare migration history and apply only pending files. Do not replay the historical trigger replacement migration on a shared database. Back up before changing production.

1. Apply [the release migration](../supabase/migrations/20261229000001_release_security.sql) **before deploying the new API**. Login, signup, recovery and deletion fail closed if the limiter is missing. The migration also orders dependent deletes ahead of account cascades.
2. Enable Confirm email in Email authentication. Configure production SMTP, Supabase Auth rate limits, Site URL and allowed redirects. Restrict production redirects to the hosted HTTPS app. Ensure the production and staging apps have separate projects.
3. Use these links in the respective email templates. Signup verification must show **Email verified!** without signing the browser in. Only recovery sets a browser session for the password update.

   - Confirm signup — `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email`
   - Reset password — `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery`

   Test fresh links on a phone and a separate desktop browser. Check the following before release.

   - On Android, **Open PennyWise App** should open sign-in. Only the device that initiated signup can prefill its pending email. No credentials should appear in the Android intent.
   - On the website, **Sign in on Website** should take a signed-out visitor to login. An existing session for a different user must stay unchanged.
   - Reopening a used link should offer sign-in and a new verification email. Check the 60-second resend countdown and confirm that password recovery still opens the reset form.

4. Review older auto-confirmed users and disable the legacy shared demo identity if present. The code cannot retroactively establish ownership of previously confirmed addresses.
5. Run the [isolation check](../supabase/tests/isolation.sql) with two staging accounts. Exercise signup, verification, password reset, transfers and account deletion with synthetic users. Confirm that deleting one profile with linked records leaves the other user's data intact.
6. Confirm that both the app and the website identify the correct operator, support channel, processing terms and provider retention. Review these disclosures before publication. Enable private vulnerability reporting and secret scanning on GitHub.

Reference — [Supabase password authentication](https://supabase.com/docs/guides/auth/passwords), [user management](https://supabase.com/docs/guides/auth/managing-user-data), [Google Play user data](https://support.google.com/googleplay/android-developer/answer/10144311).

## Hosted app

Set the environment values in [.env.example](../.env.example) on the Next.js host. Use a stable HTTPS production origin for NEXT_PUBLIC_APP_URL. The Android client and the website's account deletion link must target that origin. Deploy from the repo root. Never expose the database secret in a NEXT_PUBLIC variable. Use Node 24 and run npm ci, npm test, npm run typecheck, npm run build, then npm audit --omit=dev --audit-level=high. Address high and critical advisories before distribution.

## Android

Use JDK 21 and Android SDK 36 with Build Tools 36.0.0. Confirm the application ID before first publication. For updates, increase versionCode in android/app/build.gradle and keep versionName equal to package.json version. Use Android Studio's **Generate Signed Bundle / APK** to create or select a protected release key outside the repo. Back up the key and passwords privately. Decide how Play App Signing and direct APK installs will share a signing identity before shipping.

Set JAVA_HOME, ANDROID_HOME and the following environment variables in a trusted local session. Never paste credentials into chat or a tracked file.

| Variable | Value |
| --- | --- |
| PENNYWISE_KEYSTORE | Absolute path to protected keystore |
| PENNYWISE_KEY_ALIAS | Release alias |
| PENNYWISE_STORE_PASSWORD | Store password |
| PENNYWISE_KEY_PASSWORD | Key password |
| PENNYWISE_CERT_SHA256 | Expected certificate SHA-256 from keytool -list -v for the selected alias |

Run `./scripts/release-android.ps1` from PowerShell. The script checks production dependencies, tests, builds the app, verifies signatures and creates an ignored release folder. The unsigned check flag is only for local build verification. Never distribute an unsigned or debug APK.

Test a clean install and signed upgrade on Android. Verify offline restart, logout, account switching, camera permission denial, manual input, cancelled AI consent, receipt quality, password reset and deletion. Use synthetic records. Do not ask users to disable Play Protect.

## Publish the same APK twice

1. Create a draft GitHub release tagged vX.Y.Z from the tested commit. Attach all files in release/vX.Y.Z/github. Include version, changes, known issues, APK SHA-256 and the signing certificate fingerprint. Keep the AAB for Play Console.
2. Deploy release/vX.Y.Z/website as a static site at the website root. The source folder alone is a pre-release page with downloads disabled. Configure HTTPS and correct APK content type. The staged site includes its own copy of the signed APK.
3. Download from both channels, verify matching SHA-256 values and signatures with apksigner, and test the account deletion link. Publish only after these checks pass.

[Android signing guide](https://developer.android.com/studio/publish/app-signing) · [GitHub Releases](https://github.com/madhav976/Pennywise/releases)
