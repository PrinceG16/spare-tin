# Spare Tin 1.3.0 for Android

[Download the Android APK and checksum](https://github.com/PrinceG16/spare-tin/releases/tag/v1.3.0). This sideload preview uses the same development certificate as earlier releases.

## Check what you have first

- Spare Tin opens to a checklist for one person and three days. Tap the household goal to change the people or days. The editable days slider keeps its live cost estimate.
- Count bottles and food packs in place. Save zero when you have none, or open the full cupboard form for different sizes, loose amounts and dates.
- The short food example is for repeatable no-cook lunches. It shows packs and tins, and you can hide it. Detailed meals and other household supplies are in the optional controls.
- Shopping splits confirmed gaps from supplies you need to check. Tap **Bought** once to record the suggested purchase. The receipt shows what changed and offers **Undo** while it is the latest cupboard change.
- Budget coverage uses recorded stock and affordable packs. It identifies drinking-water-only estimates, and saved prices and budgets remain editable.

[Evidence and v1.2.0 usability review](usability.md) · [Catalogue and sources](sources.md)

## Verified first use

1. Open a blank checklist on a 360 × 740 touch-emulated phone. **Count water** starts around 370 px from the top, above the navigation. No setup form is required.
2. Count three 2-litre bottles and save. The checklist stays in view and shows 6 litres on hand and 3 litres to buy. It calls for two more 2-litre bottles.
3. Open Shopping and tap **Bought 2 bottles**. The receipt shows 4 litres added. **Undo** brings back the previous 6-litre count and matching shopping gap.
4. Record two tins of pineapple. The example food list shows two tins on hand and one to buy. Enter a shelf price and budget, then adjust people and days to check that the cost and coverage change.
5. Reopen offline. The checklist, amounts and budget result are available.

A second phone-size walkthrough completed the water count, purchase and undo with visible labels and no scrolling. Automated browser checks also covered 320 px screens, keyboard activation, a recorded zero and 200% zoom.

## Build verification

All 40 Node tests passed. They cover water, meal and budget calculations, prices, pack counts, safety rules, backup and migration. Android release lint and APK signature checks passed. A physical Android device and TalkBack were unavailable for runtime testing.
