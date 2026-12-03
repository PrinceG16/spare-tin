# Spare Tin 1.2.0 for Android

[Download the Android APK and checksum](https://github.com/PrinceG16/spare-tin/releases/tag/v1.2.0). The sideload preview uses the same development certificate as 1.0.0.

## First-use changes

- Open directly to the household stockpile plan. The new water summary shows the goal, what you have and what you still need.
- Use one duration slider. Start with a 30-day range for easy touch adjustment and extend it up to 366 days for longer goals.
- See the estimated total beside the duration slider as you change the number of days or people. Partial totals show the known cost when prices or cupboard quantities are missing.
- Budget coverage comes from recorded supplies and affordable packs. The result can cover more than 90 days and identifies when the estimate is for drinking water only.
- Add a no-cook lunch from **Food to stock**, or use its suggestions for tins, packets and pouches. **Shopping** separates confirmed shortages from things to check at home.
- Open the relevant section when you need meals, cooking conditions, print, household settings or detailed stock records. Existing plans use the same local storage and backup format.

## Verified household journey

1. On a blank phone-size screen, set **People** to two, keep the three-day goal and tap **Make my plan**. The plan shows 18 litres.
2. Tap **Add water I have** and count six 2-litre bottles. Plan shows 12 litres on hand and 6 litres to buy, or three more bottles.
3. Add the suggested lunch and open **Check at home** in Shopping. Record two tins of pineapple. Shopping moves pineapple to the buy list and shows one tin still needed.
4. Enter £1.25 per bottle and a £375 budget in the example household. Plan calculates 102 days of drinking water from stock and affordable bottles, even while the selected goal is shorter. Extending the duration changes the goal cost.
5. Close and reopen offline. The plan, food guide, cupboard counts and budget result load from the device.

**Add what I already have** goes straight to the cupboard. Separate checks covered moving and using stock, undo and repeated backup restore.

## Source and price data

The included sources and their checks are listed in the [catalogue notes](sources.md). Official guidance and ordinary Tesco catalogue links were reviewed on 3 December 2026. Shelf prices are optional and entered by the household in GBP. The app ships with zero live prices, partner feeds, affiliate links or branch stock claims. Fictional priced offers run only in the tests. UK nation is optional and determines which guidance appears. The first release uses national catalogue links and does not collect postcodes.

## Verification

- The 34 passing Node tests cover food and water calculations, prices, pack counts, expiry, backup and budget coverage past 90 days.
- The first-use walk-through ran with touch emulation at 390 × 844, from a blank household and without a tutorial. Additional Chromium checks covered a 320 px layout, keyboard controls, 200% zoom, cupboard and shopping actions and offline use.
- Android debug and unsigned release APKs built with the pinned Gradle wrapper. Release lint passed. The downloadable APK was checked for alignment, signing and Android version metadata.
- An Android 15 software emulator installed the app and opened its Activity in airplane mode. Its system WebView renderer crashed during Spare Tin startup, and the built-in WebView tester left a static offline control page blank. Spare Tin now recovers from renderer loss with one automatic retry and a native retry screen. Full Android rendering and hardware checks remain pending.

Before public app-store distribution, use a production signing key and check the signed app on a physical Android phone. Include TalkBack and large text, Android print service and document provider behaviour, and any required store review. Check current retailer and guidance destinations against the [maintenance notes](sources.md).
