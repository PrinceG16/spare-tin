# Spare Tin 1.0.0 for Android

[Download the Android APK and checksum](https://github.com/PrinceG16/spare-tin/releases/tag/v1.0.0). The sideload preview uses the release build signed with the same development certificate as the APK from the original build.

## Verified household journey

1. Start in guest mode. Choose **Help me build a stockpile** and enter two people and a three-day goal. At 3 litres per person per day, the drinking-water target is 18 litres.
2. Record six 2-litre bottles. The Plan shows 12 litres stored and two days of drinking water. Add confirmed no-cook meals for both diners and record their ingredients.
3. Open **Shopping** from the 6-litre gap. The list calls for three 2-litre bottles. A retailer visit and the planned marker leave the inventory count alone.
4. Confirm three bottles and their location. The stockpile now holds 18 litres and the Plan shows three days of drinking water. Replaying the same purchase operation preserves the total.
5. Reopen offline, record a cupboard change and print the updated A4 plan. The PDF includes the target, coverage, meals, gaps and batch locations.
6. Save a backup, preview it in a separate browser profile and confirm restore. A second restore preserves the same batches instead of adding them again.

**Record what I already have** starts with quick-add. Separate acceptance checks covered two batches in different rooms, moving one without changing the household total, using the earliest suitable batch and undoing that change.

## Source and price data

The included sources and their checks are listed in the [catalogue notes](sources.md). Official guidance and ordinary Tesco catalogue links were reviewed on 3 December 2026. Shelf prices are optional and entered by the household in GBP. The app ships with zero live prices, partner feeds, affiliate links or branch stock claims. Fictional priced offers run only in the tests. UK nation is optional and determines which guidance appears. The first release uses national catalogue links and does not collect postcodes.

## Verification

- The 22 passing Node tests exercise coverage, independent outage settings, joint water allocation, pack arithmetic, budget ranking, dated batches, duplicate operations and backups.
- Chromium checks used narrow mobile layouts, 200% zoom and keyboard navigation. An automated axe scan reported zero violations in its checked Plan, Shopping, My stockpile and setup forms. Browser tests exercised offline reopening, purchase confirmation, a real A4 PDF, a location search, batch changes, backup download and restore in a separate profile.
- Android debug and unsigned release APKs built with the pinned Gradle wrapper. Release lint passed. The downloadable APK was checked for alignment, signing and Android version metadata.
- An Android 15 software emulator installed the app and opened its Activity in airplane mode. Its system WebView renderer crashed during Spare Tin startup, and the built-in WebView tester left a static offline control page blank. Spare Tin now recovers from renderer loss with one automatic retry and a native retry screen. Full Android rendering and hardware checks remain pending.

Before public app-store distribution, use a production signing key and check the signed app on a physical Android phone. Include TalkBack and large text, Android print service and document provider behaviour, and any required store review. Check current retailer and guidance destinations against the [maintenance notes](sources.md).
