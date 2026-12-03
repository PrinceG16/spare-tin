# Catalogue and source review

Reviewed on 3 December 2026. The guidance URLs and Tesco pack pages below returned HTTP 200, including after redirects. The release bundles short summaries and plain HTTPS links for offline reading and use when connected.

## Official guidance

| Publisher and scope | Material checked |
| --- | --- |
| UK Government Be Ready, all four UK nations | Three-day household checklist, 3 litres per person per day for drinking, separate needs for other water uses and a six-month kit review. [Be ready for emergencies](https://beready.campaign.gov.uk/be-ready-for-emergencies/) |
| GOV.UK, all four UK nations | Use-by dates concern safety and best-before dates concern quality. [Best before and use-by dates](https://www.gov.uk/understanding-food-labelling/best-before-and-use-by-dates) |
| GOV.UK, all four UK nations | Ingredient lists and labelling for regulated allergens. [Allergen labelling](https://www.gov.uk/understanding-food-labelling/allergen-labelling) |
| St John Ambulance, general household guidance | Six-month kit checks, dated dressings and sterile pack condition. [Be ready](https://www.sja.org.uk/get-advice/free-first-aid-resources/be-ready/) |
| UK Chief Medical Officers, all four UK nations | Carbon monoxide precautions for camping stoves and fuel-powered generators. [Advice during a national power outage](https://www.gov.uk/government/publications/public-health-advice-from-uk-cmos-during-a-national-power-outage/keeping-warm-or-cool-in-extreme-weather-scripts-for-broadcast-media) |
| HSENI, Northern Ireland | Outdoor generator placement and enclosed-space precautions. [Portable generator safety](https://www.hseni.gov.uk/news/safety-tips-using-portable-generator-emergency) |
| HSE, Great Britain | Publisher contact and guidance for keeping petrol at home. [Petrol storage](https://www.hse.gov.uk/fireandexplosion/petrol-storage-club-association.htm) |
| HSENI, Northern Ireland | Publisher guidance for keeping petrol at home. [Petrol](https://www.hseni.gov.uk/topics/petrol) |
| Environment Agency, England | Local flood risk service. [Check long-term flood risk](https://www.gov.uk/check-long-term-flood-risk) |
| Scottish Government, Scotland | Household preparedness and disruption resources. [Ready Scotland](https://ready.campaign.gov.scot/) |
| Welsh Government, Wales | Local resilience contacts. [Local Resilience Forums](https://www.gov.wales/local-resilience-forums) |
| nidirect, Northern Ireland | Emergency preparedness advice and local resources. [Be ready for emergencies](https://www.nidirect.gov.uk/campaigns/be-ready-emergencies) |

The meal cards are editable Spare Tin examples. Each assigns portions and a preparation method for the household to confirm. Check each exact label for ingredients, allergens, preparation instructions and storage after opening. A recipe's cuisine or diet label does not clear an allergen warning. [Allergen labelling](https://www.gov.uk/understanding-food-labelling/allergen-labelling)

The starter shopping example covers one no-cook lunch shared by two people. The suggested quantities use one 240 g pouch of chickpeas, 120 g of crackers and 260 g drained pineapple per lunch. The household chooses the rest of its meals and adjusts the example to suit its portions. The pack sizes and cold preparation instructions were checked against the retailer pages below.

## Retail packs and prices

The following ordinary Tesco catalogue pages were checked for the listed quantities. These are UK online catalogue links. Confirm availability, fees and ordering terms with the retailer. [Tesco ordering information](https://www.tesco.com/shop/en-GB/zone/tesco-delivery-click-and-collect)

| Planned item | Usable pack amount and source |
| --- | --- |
| Drinking water | 2 L. [Tesco still water](https://www.tesco.com/shop/en-GB/products/322147023) |
| Cream crackers | 300 g net. [Tesco cream crackers](https://www.tesco.com/shop/en-GB/products/300112569) |
| Dried apricots | 250 g net. [Tesco soft apricots](https://www.tesco.com/shop/en-GB/products/258057537) |
| Tinned pineapple | 260 g drained from a 425 g tin. [Tesco pineapple chunks in juice](https://www.tesco.com/shop/en-GB/products/308859526) |
| Ready-to-eat chickpea pouches | 240 g net. On-page instructions confirm no draining or rinsing and permit serving cold. [Merchant Gourmet jumbo chickpeas at Tesco](https://www.tesco.com/shop/en-GB/products/321323513) |
| Ready-to-heat vegetable soup | 400 g net. On-page microwave instructions use the tin contents without dilution. [Tesco vegetable soup](https://www.tesco.com/shop/en-GB/products/250412487) |

The fallback searches for [still water](https://www.tesco.com/shop/en-GB/search?query=still%20water%202l), [cream crackers](https://www.tesco.com/shop/en-GB/search?query=cream%20crackers), [dried apricots](https://www.tesco.com/shop/en-GB/search?query=dried%20apricots), [tinned fruit](https://www.tesco.com/shop/en-GB/search?query=tinned%20fruit) and [vegetable soup](https://www.tesco.com/shop/en-GB/search?query=vegetable%20soup) returned HTTP 200. The chickpea row falls back to the copyable list because search can surface packs that require heating.

The app starts with unpriced packs. The only prices used in household totals and shopping recommendations are separately recorded shelf prices. The links carry retailer search terms from the catalogue only. Household data and branch selection stay out of those links.

Background documents checked for a future data integration include [Tesco guide prices](https://www.tesco.com/help/pages/online-grocery-faqs/ordering-online/guide-prices), [Awin’s publisher feed guide](https://help.awin.com/developers/docs/product-feed-publisher-guide-intro), [ASA affiliate advertising guidance](https://www.asa.org.uk/advice-online/affiliate-marketing.html), [CAP food advertising rules](https://www.asa.org.uk/type/non_broadcast/code_section/15.html) and [ICO data protection by design](https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/accountability-and-governance/guide-to-accountability-and-governance/data-protection-by-design-and-by-default/). This release uses ordinary retail links and has no partner feed.

## Refreshing the catalogue

1. Open each guidance page and confirm the relevant passage and nation. Edit the corresponding entry in [the catalogue](../web/catalogue.js), including its summary, canonical URL, applicable nations and review date. Remove a withdrawn entry from the array.
2. Check each exact retailer pack page for its product, usable quantity and relevant label instructions. Update its link metadata and fallback search as needed. A pack link expires three months after its last check. A compatible search or the copyable list stays available.
3. Remove all pack and fallback links for a retailer, then remove its retailer entry to disable it. Product quantities, saved shelf prices and the shopping list remain available.
4. Keep stable product IDs and unit bases so saved batches remain interpretable. Add a separate product when an ingredient switches between net and drained weight or needs materially different preparation.
5. Rebuild and install the app after changes. Verify the updated guidance and shopping pages online and offline.
