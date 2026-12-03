# Spare Tin

Spare Tin is an offline-first Android stockpile planner for households in England, Scotland, Wales and Northern Ireland. Set a household goal, record what's in the cupboard and see what to buy on the next shop. It works in guest mode and keeps the plan on the device.

- **Plan** covers drinking water and repeatable meals, compares preparation conditions and prints an A4 plan.
- **My stockpile** records batches, pack dates and locations. Add, use, move, correct, discard or undo a change.
- **Shopping** rounds gaps up to whole packs, works with optional shelf prices and records purchases only when confirmed.

## Build and test

Use JDK 17, Android SDK Platform 36 and an up-to-date Android System WebView. The app supports Android 8.0 and later. Set `ANDROID_HOME` to your SDK or open the project in Android Studio to configure it. The Gradle wrapper pins Gradle 8.13 and its distribution checksum.

```sh
./gradlew :app:assembleDebug :app:assembleRelease :app:lintRelease
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

The debug APK is signed for sideload testing. The production APK is at `app/build/outputs/apk/release/app-release-unsigned.apk`. For distribution, sign the release with your own Android signing key. An existing debug installation needs a matching signing key for updates. Before switching to a differently signed build, save a Spare Tin backup for use after reinstalling.

Run the calculator and backup tests with Node.js 22 or later. There are no npm dependencies to install.

```sh
npm test
```

For a local browser preview of the same interface, serve the `web/` directory and visit `http://localhost:3000`. Android uses its own print and file pickers.

```sh
python3 -m http.server 3000 --directory web
```

## Device data

Spare Tin bundles its interface, recipes and guidance with the APK. Android opens retailer and guidance links in a separate browser. The app requests zero Android permissions and has no account, analytics or network feed. You can save, preview and restore a JSON backup or erase the plan under **Device settings**. A backup contains household details and cupboard locations.

[Release notes and verified journey](docs/release.md) · [Catalogue, source checks and maintenance](docs/sources.md)
