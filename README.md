# Career Control Mobile

A private, single-profile app for iOS and Android. A fresh installation starts by asking for the user's own job conditions. Opportunities, application stages and notes work offline.

[Open the step-by-step user manual](docs/user-manual.md).

In **Add opportunity**, paste a public job URL and choose **Fill from job link**. The phone reads the posting directly and fills blank title, company and notes fields when the page supplies them. Review the fields before saving.

## Job search workflow

1. In **Job search**, save your target roles and work locations. Add any limits on hours, travel, compensation or working arrangements.
2. Choose a PDF, DOCX or TXT CV, or paste the text. Tapping **Send CV and generate master CV** sends that source directly to the selected provider using your API key. OpenAI supports PDF and DOCX. Text works with OpenAI or DeepSeek.
3. Check the generated master CV, expertise, experience and open questions. Edit the record and approve it to save it in the encrypted on-device database.
4. In **Job search**, select OpenAI or DeepSeek and tap **Search matched jobs**. Open the sourced listings and save selected matches to Opportunities.

Add a [Tavily key](https://app.tavily.com/) in **Settings** to use the same web search with both models. Tavily receives your target roles and locations. The selected model receives the listings, job conditions, skills and experience highlights for ranking. OpenAI can use its built-in web search when a Tavily key is absent. Provider charges may apply. The master CV and original file are excluded from job-search requests. Existing saved opportunities remain available during setup.

## Storage and access

The app opens a SQLCipher database on the phone using a random installation key. PIN setup creates one local profile. A PIN of 6 to 12 digits unlocks the profile, and repeated failed attempts trigger a delay. The optional biometric unlock stores a second copy of the database key in a biometric-protected Keychain or Keystore entry. If biometrics change, use the PIN.

Use **Lock app** to close the workspace. The app also locks after 30 seconds in the background. **Erase local workspace** clears the profile, database, PIN and provider credentials and returns the installation to setup. An app installation has no account or cloud database.

The iOS app marks its storage directory for exclusion from system backup. On Android, it uses the OS no-backup directory and disables automatic app backup. API keys are stored using device-only secure storage.

## AI adviser

In **Settings**, enter an OpenAI or DeepSeek API key from your own provider account. You can optionally specify a model. The defaults are `gpt-4.1-mini` and `deepseek-v4-flash`. In **AI adviser**, choose the provider and review the question before sending. A role shortcut prefills only the role title and company. Requests go straight from the phone to the selected provider using HTTPS. Its billing and data policies apply. The app does not save AI answers in the database.

## Backups

In **Settings → Encrypted backups**, choose **Export backup** and set a separate passphrase of at least 12 characters. Save the resulting `.ccbackup` file with the phone’s share sheet. Destinations depend on the apps installed and may include Google Drive, Files, or other storage providers.

Backups include opportunities, job conditions, the master CV and structured career record. They use a random salt, scrypt and AES-256-GCM. API keys, PIN and biometric credentials are excluded. To restore, set up the local PIN, choose the file and enter its passphrase. Confirming restore replaces the current opportunities and career setup in a single database transaction. Older backup files remain supported. Keep the passphrase separately. There is no recovery service.

## Development

Use Node 24 and run `npm ci` and `npm run check`. A native development build is required for SQLCipher and the device storage module. Use Android Studio and the Android SDK for `npm run android`, or Xcode and CocoaPods on macOS for `npm run ios`.

The EAS `private-preview` profile describes internal distribution. Android produces an APK. iOS requires a signing team and registered test devices for ad hoc distribution. Confirm the bundle ID and tester list before a signed build. Restrict internal build links to authenticated project members before sharing them. This project is independent of the CareerControl web project and has no deployment automation.

## First-device verification

On each platform, set up a fresh installation in airplane mode, add and edit a role, confirm that app lock and restart require the PIN, and verify a wrong PIN and biometric fallback. Export and restore a backup through a storage provider, including a wrong-passphrase attempt and a cancel before replacement. Then add a personal key and test one request per provider. Erase the workspace and confirm that the next setup is empty.
