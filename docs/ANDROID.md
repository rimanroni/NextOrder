# Build the Android app

The Android app packages the compiled React files inside a Capacitor WebView. It does not use the old Expo/React Native native build or Metro. It can open without a development computer; real store requests still require internet access.

## Tools and versions

This project pins Capacitor core, Android and CLI to **8.6.3**. Its installed Android template uses:

| Tool | Project requirement |
| --- | --- |
| Node.js | 22.13 or newer; Node 22 or 24 recommended |
| Java for Gradle | **JDK 21 recommended** |
| Android Studio | Version compatible with Android Gradle Plugin 8.13; Capacitor 8 documents 2025.2.1 or newer |
| Android SDK | Platform 36, with the SDK build tools requested by Gradle |
| Android Gradle Plugin | 8.13.0 |
| Gradle wrapper | 8.14.3 |
| Android device | Android 7/API 24 or newer |

These are the new Capacitor project's versions. Do not copy Gradle, CMake, NDK, caches or the Java 25 daemon configuration from the original Expo project. This web-based app does not require the original React Native CMake build.

On Windows, extract the source to a short writable folder such as `C:\NextOrderReact`. Install Android Studio, use its SDK Manager to install Android SDK Platform 36, and keep the project folder intact.

## Build or open Android Studio

Run commands from the folder containing `package.json`:

```sh
npm ci
npm run android:sync
npm run android:open
```

The Android helper builds the web files, creates the native project if needed, syncs Capacitor assets/plugins and installs the NextOrder vault. Initial setup needs internet access for npm packages, Gradle and Android dependencies. Install JDK 21 from [Eclipse Temurin](https://adoptium.net/temurin/releases/?version=21), or use an existing JDK 21. If it is installed in a custom folder, set `JAVA_HOME` to that root directory, not its `bin` directory. The helper selects a compatible local JDK for its child processes without changing your global PATH or registry. Syncing the source can run before Java and the SDK are installed; building an APK needs both.

In Android Studio, let Gradle synchronization finish. If its selected Gradle JDK is incompatible, select **JDK 21** under **Settings → Build, Execution, Deployment → Build Tools → Gradle → Gradle JDK**. A newer Android Studio may bundle a different Java version, so do not blindly select its bundled Java. This Gradle wrapper does not run on Java 25.

For a locally installable debug APK:

```sh
npm run android:debug
```

The helper copies the APK to **`artifacts/NextOrder-2.3.3-debug.apk`**. The original Gradle output is `android/app/build/outputs/apk/debug/app-debug.apk`. This is a debug-signed app for testing, with the web interface bundled inside it. There is no required Metro server.

## Signed release APK or Play Store bundle

Use Android Studio's **Build → Generate Signed App Bundle or APK**. Select **APK** for direct distribution or **Android App Bundle** for Google Play, choose the `app` module and release variant, and create or select **your own signing keystore**. Keep the keystore and passwords backed up privately; updates to an installed app must use its expected signing identity.

`npm run android:release` prepares a release build using the project's Gradle settings. Without your signing configuration, a release APK is unsigned and is not an installable signed distribution. Do not publish a debug APK as a production release. This source does not include your release signing key, Play account or Firebase account.

Before release, test installation, connection to your store, a read operation, an intentional order update, export/share, app restart and notification permission on a physical device. Generating source and syncing the native project does not prove that all device behavior or a signed build has been tested.

## Changes and rebuilds

For website development, saving a React file refreshes the running Vite development page. To update the installed APK, rebuild and sync the compiled web files, then build/install a new APK. A website deployment does not silently replace the code bundled inside an already installed app.

```sh
npm run android:sync
npm run android:debug
```

Keep production `capacitor.config.ts` on `webDir: 'dist'` without `server.url`. Native plugin/configuration changes also require sync and an Android rebuild. The canonical vault source is in `native/android`; `scripts/android/install-vault.mjs` installs it into the generated Android project and is safe to run repeatedly.

## Credential storage and notifications

The Android vault stores only AES-256-GCM ciphertext in app-private preferences. Its encryption key is held by Android Keystore; backup rules exclude the vault ciphertext because device keystore keys do not migrate with backups. Removing the app or clearing its storage requires reconnecting stores. This is protection for saved data at rest, not protection against code running inside a compromised app or device.

Order synchronization runs while the app is active. A local notification can alert for an event the running app has detected, but it cannot discover a new WooCommerce order by itself after Android suspends or closes the app. Reliable server-triggered delivery needs a separate verified WooCommerce webhook backend, Firebase Cloud Messaging setup, token registration and notification permission. Those account-specific server credentials are not included. The generated manifest disables automatic Firebase Messaging initialization and Analytics collection by default; explicit push registration can enable messaging when configured and requested. Android background execution and delivery timing are controlled by the operating system.

## Official references

- [Capacitor 8 environment](https://capacitorjs.com/docs/getting-started/environment-setup)
- [Capacitor 8 Android requirements](https://capacitorjs.com/docs/updating/8-0)
- [Capacitor web asset sync](https://capacitorjs.com/docs/basics/workflow)
- [Capacitor configuration](https://capacitorjs.com/docs/config)
- [Gradle Java compatibility](https://docs.gradle.org/current/userguide/compatibility.html)
- [Android app signing](https://developer.android.com/studio/publish/app-signing)
- [Android Keystore](https://developer.android.com/privacy-and-security/keystore)
- [Capacitor local notifications](https://capacitorjs.com/docs/apis/local-notifications)
- [Capacitor push notifications](https://capacitorjs.com/docs/apis/push-notifications)
