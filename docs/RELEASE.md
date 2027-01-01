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

Use JDK 21 and Android SDK 36 with Build Tools 36.0.0. Confirm the application ID before first publication. For updates, increase versionCode in android/app/build.gradle and keep versionName equal to package.json version. Keep the existing PennyWise production signing key outside the repo. Changing keys breaks in-place updates. Back up the key and passwords privately. Decide how Play App Signing and direct APK installs will share a signing identity before shipping.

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

## Back up the production key

The Windows signing folder contains PennyWise.p12 and password.dpapi. The latter requires the original Windows user profile. While that profile is available, create a portable PKCS12 backup on an encrypted offline drive. In a fresh PowerShell window with JDK 21, substitute your private paths and enter a new strong password at the keytool prompt. Save that password in a password manager.

```powershell
. .\scripts\load-signing.ps1 -Directory 'C:\private\PennyWiseSigning'
& "$env:JAVA_HOME\bin\keytool.exe" -importkeystore -srckeystore $env:PENNYWISE_KEYSTORE -srcstorepass:env PENNYWISE_STORE_PASSWORD -srcalias pennywise -destkeystore 'X:\PennyWise-backup.p12' -deststoretype PKCS12
& "$env:JAVA_HOME\bin\keytool.exe" -list -v -keystore 'X:\PennyWise-backup.p12' -alias pennywise
```

Verify that the backup shows a PrivateKeyEntry and that SHA-256 matches distribution/release.json (ignore colons and case). Close the shell. Never commit or upload the key, protected password or backup.

## Publish to the website and GitHub

1. The release script stages the verified APK in public/downloads/PennyWise.apk and writes distribution/release.json. Keep the local AAB and backups private. Confirm the version and SHA-256, run the web build and test the candidate on a device.
2. Commit the APK and manifest together with the corresponding source. A push to main deploys the integrated website and triggers the Android release workflow. The runner checks the Android package ID, release flag, version, size, hash and signing certificate. It publishes a versioned APK, SHA256SUMS.txt and certificate.txt to GitHub Releases. Existing tags are never overwritten.
3. Check [Install](https://pennywise-indol.vercel.app/install) and [GitHub Releases](https://github.com/madhav976/Pennywise/releases). Download both copies and verify that their hashes match the manifest. The old static site files are only redirects.

[Android signing guide](https://developer.android.com/studio/publish/app-signing)
