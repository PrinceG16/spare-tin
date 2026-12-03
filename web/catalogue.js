/** Offline reference catalogue. Quantities use ml, g or whole counts. */
export const nationNames = {
  england: 'England',
  scotland: 'Scotland',
  wales: 'Wales',
  'northern-ireland': 'Northern Ireland',
};
export const nations = Object.keys(nationNames);
const greatBritain = nations.slice(0, 3);
const checkedOn = '2026-12-03';

export const categories = [
  { id: 'water', name: 'Water' },
  { id: 'food', name: 'Food' },
  { id: 'hygiene', name: 'Hygiene' },
  { id: 'household', name: 'Household' },
  { id: 'first-aid', name: 'First aid' },
  { id: 'lighting', name: 'Lighting' },
  { id: 'charging', name: 'Charging' },
  { id: 'equipment', name: 'Equipment' },
];

export const cuisines = [
  { id: 'gujarati', name: 'Gujarati' },
  { id: 'chinese', name: 'Chinese' },
  { id: 'british', name: 'British' },
  { id: 'own', name: 'Our own dishes' },
];

const food = (id, name, packSize, { basis = 'net', unit = 'g', openRefrigeration } = {}) => ({
  id, name, category: 'food', unit, basis, packSize, openRefrigeration,
});

function count(id, name, category, { target, kind, packSize = 1 } = {}) {
  const item = { id, name, category, unit: 'count', packSize };
  if (target !== undefined) {
    item.target = target;
    item.targetSource = 'Spare Tin starting suggestion';
  }
  if (kind) item.kind = kind;
  return item;
}

export const products = [
  {
    id: 'water', name: 'Drinking water', category: 'water', unit: 'ml', packSize: 2000,
    targetSource: 'UK Government Be Ready drinking-water baseline',
  },
  food('crackers', 'Cream crackers', 300),
  food('dried-apricots', 'Dried apricots', 250, { openRefrigeration: true }),
  food('pineapple', 'Tinned pineapple (drained)', 260, { basis: 'drained', openRefrigeration: true }),
  food('chickpeas', 'Ready-to-eat chickpea pouches', 240, { openRefrigeration: true }),
  food('vegetable-soup', 'Ready-to-heat vegetable soup', 400, { openRefrigeration: true }),
  food('cereal', 'Wholegrain cereal', 500),
  food('oat-drink', 'Long-life oat drink', 1000, { unit: 'ml', openRefrigeration: true }),
  food('tuna', 'Ready-to-eat tinned tuna (drained)', 100, { basis: 'drained', openRefrigeration: true }),
  food('white-beans', 'Ready-to-eat tinned beans (drained)', 240, { basis: 'drained', openRefrigeration: true }),
  food('khakhra', 'Khakhra', 180),
  food('oil', 'Vegetable oil', 500, { unit: 'ml' }),
  food('ghee', 'Ghee', 500),
  food('congee', 'Ready-to-eat eight-treasure porridge', 360, { openRefrigeration: true }),
  food('rice-crackers', 'Rice crackers', 100),
  food('couscous', 'Quick couscous', 500),
  food('raisins', 'Raisins', 250),
  count('hand-sanitiser', 'Hand sanitiser bottles', 'hygiene', { target: 1 }),
  count('wet-wipes', 'Wet wipe packs', 'hygiene', { target: 1 }),
  count('toilet-roll', 'Toilet rolls', 'hygiene', { target: 4, packSize: 4 }),
  count('bin-bags', 'Bin bags', 'household', { target: 5, packSize: 10 }),
  count('nappies', 'Nappies', 'household'),
  count('first-aid-kit', 'First-aid kit', 'first-aid', { target: 1, kind: 'equipment' }),
  count('first-aid-dressing', 'First-aid dressing', 'first-aid', { kind: 'manual' }),
  count('torch', 'Torch', 'lighting', { target: 1, kind: 'equipment' }),
  count('batteries', 'Spare torch batteries', 'lighting', { target: 2, packSize: 4 }),
  count('power-bank', 'Power bank', 'charging', { target: 1, kind: 'equipment' }),
  count('charging-cable', 'Charging cable', 'charging', { target: 1, kind: 'equipment' }),
  count('tin-opener', 'Manual tin opener', 'equipment', { target: 1, kind: 'equipment' }),
  count('camping-stove', 'Camping stove', 'equipment', { kind: 'stove' }),
  count('generator', 'Fuel-powered generator', 'equipment', { kind: 'generator' }),
  count('petrol', 'Petrol review reminder', 'equipment', { kind: 'petrol' }),
];

const ingredients = entries => entries.map(([productId, quantity]) => ({ productId, quantity }));

export const starterFoodPortions = 2;

export const starterFoods = [
  {
    productId: 'chickpeas', quantity: 240, packUnit: 'pouch', packUnitPlural: 'pouches', packLabel: '240 g',
    use: 'Choose chickpea pouches labelled ready to eat cold, with no rinsing.',
  },
  {
    productId: 'crackers', quantity: 120, packUnit: 'pack', packUnitPlural: 'packs', packLabel: '300 g',
    use: 'Serve with the chickpeas. Check the wheat and other allergen information on the pack.',
  },
  {
    productId: 'pineapple', quantity: 260, packUnit: 'tin', packUnitPlural: 'tins', packLabel: '425 g (260 g drained)',
    use: 'Share the pineapple. Open tins as you need them and follow the label for any leftovers.',
  },
];

export const starterFoodTips = [
  'Start with shelf-stable foods your household already eats. Check your cupboard before the next shop.',
  'Pick a familiar breakfast and another main meal. Try cereal with long-life milk, or crackers with tinned fish or beans labelled ready to eat cold.',
  'Check the exact pack for allergens, instructions and storage. Pick packs you can finish together if you cannot refrigerate leftovers.',
];

function meal(id, name, slot, options) {
  return {
    id,
    name,
    day: 1,
    slot,
    portions: 2,
    confirmed: false,
    cuisines: options.cuisines,
    diet: options.diet,
    allergens: options.allergens || [],
    labelCheck: true,
    ingredients: ingredients(options.ingredients),
    method: {
      appliance: options.appliance || 'none',
      water: options.water || 0,
      refrigeration: false,
    },
    notes: options.notes,
  };
}

export const mealTemplates = [
  meal('cereal-fruit', 'Cereal, oat drink and apricots', 'breakfast', {
    cuisines: ['british'],
    diet: 'vegan',
    allergens: ['cereals containing gluten', 'oats'],
    ingredients: [['cereal', 100], ['oat-drink', 400], ['dried-apricots', 60]],
    notes: 'Use unopened shelf-stable oat drink. Choose a pack you can finish together if you cannot refrigerate leftovers.',
  }),
  meal('fruit-and-crackers', 'Apricots, pineapple and crackers', 'breakfast', {
    cuisines: ['british'],
    diet: 'vegan',
    allergens: ['cereals containing gluten', 'wheat'],
    ingredients: [['pineapple', 260], ['dried-apricots', 80], ['crackers', 100]],
    notes: 'Use one tin of pineapple between two people. Check that the crackers suit your diners.',
  }),
  meal('eight-treasure', 'Eight-treasure porridge and fruit', 'breakfast', {
    cuisines: ['chinese'],
    diet: 'vegan',
    allergens: [],
    ingredients: [['congee', 720], ['dried-apricots', 60]],
    notes: 'Choose a shelf-stable porridge labelled ready to eat cold. Many varieties contain peanuts or other allergens. Check each pack label.',
  }),
  meal('starter-chickpea-lunch', 'Chickpeas, crackers and pineapple', 'lunch', {
    cuisines: [],
    diet: 'vegan',
    allergens: ['cereals containing gluten', 'wheat'],
    ingredients: starterFoods.map(({ productId, quantity }) => [productId, quantity]),
    notes: 'Check the exact packs suit your diners. Use chickpeas labelled ready to eat without rinsing. Finish the opened pouch and tin together or follow their storage instructions.',
  }),
  meal('tuna-crackers', 'Tuna and crackers with pineapple', 'lunch', {
    cuisines: ['british'],
    diet: 'unrestricted',
    allergens: ['fish', 'cereals containing gluten', 'wheat'],
    ingredients: [['tuna', 200], ['crackers', 120], ['pineapple', 260]],
    notes: 'Use drained weights for tuna and pineapple. Finish opened tins together or follow the pack storage instructions.',
  }),
  meal('khakhra-chickpeas', 'Khakhra and chickpeas with oil', 'lunch', {
    cuisines: ['gujarati'],
    diet: 'vegan',
    allergens: ['cereals containing gluten', 'wheat'],
    ingredients: [['khakhra', 120], ['chickpeas', 240], ['oil', 20]],
    notes: 'Choose khakhra made without milk or ghee for vegan diners. Use chickpeas labelled ready to eat and finish the pouch together.',
  }),
  meal('khakhra-chickpeas-ghee', 'Khakhra and chickpeas with ghee', 'lunch', {
    cuisines: ['gujarati'],
    diet: 'vegetarian',
    allergens: ['milk', 'cereals containing gluten', 'wheat'],
    ingredients: [['khakhra', 120], ['chickpeas', 240], ['ghee', 20]],
    notes: 'Ghee contains milk. Choose the vegetable oil version for vegan diners and check the exact khakhra and chickpea labels.',
  }),
  meal('beans-crackers', 'White bean and cracker plate', 'dinner', {
    cuisines: ['british'],
    diet: 'vegan',
    allergens: ['cereals containing gluten', 'wheat'],
    ingredients: [['white-beans', 480], ['crackers', 160], ['oil', 20]],
    notes: 'Use beans labelled ready to eat cold without rinsing. Finish opened tins together or follow the pack storage instructions.',
  }),
  meal('rice-crackers-chickpeas', 'Rice crackers, chickpeas and pineapple', 'dinner', {
    cuisines: ['chinese'],
    diet: 'vegan',
    allergens: [],
    ingredients: [['rice-crackers', 150], ['chickpeas', 480], ['pineapple', 260]],
    notes: 'Choose ready-to-eat chickpeas. Rice cracker recipes vary and can include prawn, soy, sesame or wheat.',
  }),
  meal('microwave-soup', 'Vegetable soup and crackers', 'dinner', {
    cuisines: ['british'],
    diet: 'vegan',
    allergens: ['cereals containing gluten', 'wheat'],
    ingredients: [['vegetable-soup', 800], ['crackers', 100]],
    appliance: 'microwave',
    notes: 'Use a shelf-stable soup whose pack gives microwave instructions without added water. Check for milk, celery or other allergens.',
  }),
  meal('kettle-couscous', 'Couscous, chickpeas and raisins', 'dinner', {
    cuisines: ['own'],
    diet: 'vegan',
    allergens: ['cereals containing gluten', 'wheat'],
    ingredients: [['couscous', 150], ['chickpeas', 240], ['raisins', 40]],
    appliance: 'kettle',
    water: 250,
    notes: 'Use a pack that can be prepared with kettle water alone. Confirm the volume on its instructions, including any additional soaking or rinsing.',
  }),
];

const card = (id, title, publisher, url, applicableNations, summary) => ({
  id, title, publisher, url, nations: applicableNations, reviewedOn: checkedOn, summary,
});

export const guidance = [
  card('be-ready', 'Build and review your household kit', 'UK Government Be Ready',
    'https://beready.campaign.gov.uk/be-ready-for-emergencies/', nations,
    'Start with supplies for three days. Allow 3 litres per person per day for drinking, with more for cooking and washing. Check the kit every six months.'),
  card('date-labels', 'Use-by and best-before dates', 'GOV.UK',
    'https://www.gov.uk/understanding-food-labelling/best-before-and-use-by-dates', nations,
    'Use-by dates are about safety. Best-before dates are about quality. Follow the storage instructions on the pack, including any instructions after opening.'),
  card('allergens', 'Check allergen labels', 'GOV.UK',
    'https://www.gov.uk/understanding-food-labelling/allergen-labelling', nations,
    'Check the ingredient list and any precautionary allergen statements on the exact product. A different brand or pack may have different ingredients.'),
  card('first-aid', 'Check your first-aid kit', 'St John Ambulance',
    'https://www.sja.org.uk/get-advice/free-first-aid-resources/be-ready/', nations,
    'Check your first-aid kit at least every six months. Review dates and the condition of sterile packaging and replace affected contents.'),
  card('carbon-monoxide', 'Camping stoves and generators in a power cut', 'UK Chief Medical Officers',
    'https://www.gov.uk/government/publications/public-health-advice-from-uk-cmos-during-a-national-power-outage/keeping-warm-or-cool-in-extreme-weather-scripts-for-broadcast-media', nations,
    'Use camping stoves outdoors. Place fuel-powered generators outdoors at least 6 metres away, directing exhaust away from doors and windows. Keep generators out of garages, including those with an open door.'),
  card('generator-ni', 'Portable generator safety in Northern Ireland', 'Health and Safety Executive for Northern Ireland',
    'https://www.hseni.gov.uk/news/safety-tips-using-portable-generator-emergency', ['northern-ireland'],
    'Keep generators outdoors away from doors, windows and vents. Garages and other partly enclosed spaces remain unsafe even with ventilation.'),
  card('petrol-gb', 'Petrol storage in Great Britain', 'Health and Safety Executive',
    'https://www.hse.gov.uk/fireandexplosion/petrol-storage-club-association.htm', greatBritain,
    'Use HSE guidance for questions about petrol storage at home in England, Scotland or Wales.'),
  card('petrol-ni', 'Petrol storage in Northern Ireland', 'Health and Safety Executive for Northern Ireland',
    'https://www.hseni.gov.uk/topics/petrol', ['northern-ireland'],
    'Use HSENI guidance for questions about petrol storage at home in Northern Ireland.'),
  card('england', 'Check local flood risk in England', 'Environment Agency via GOV.UK',
    'https://www.gov.uk/check-long-term-flood-risk', ['england'],
    'Find official flood risk maps and information for England.'),
  card('scotland', 'Ready Scotland', 'Scottish Government',
    'https://ready.campaign.gov.scot/', ['scotland'],
    'Find advice on getting ready at home and resources for disruptions in Scotland.'),
  card('wales', 'Local Resilience Forums in Wales', 'Welsh Government',
    'https://www.gov.wales/local-resilience-forums', ['wales'],
    'Find the Local Resilience Forum for your part of Wales and links to local resources.'),
  card('northern-ireland', 'Be ready for emergencies in Northern Ireland', 'nidirect',
    'https://www.nidirect.gov.uk/campaigns/be-ready-emergencies', ['northern-ireland'],
    'Find advice on preparing your Northern Ireland household for common disruptions.'),
];

const tescoStore = 'https://www.tesco.com/shop/en-GB';

export const retailers = [{
  id: 'tesco',
  name: 'Tesco',
  website: 'https://www.tesco.com/',
  checkedOn,
  nations,
  conditions: 'UK online catalogue. Check local availability, delivery, minimum basket charges and any membership terms at Tesco.',
  conditionsUrl: 'https://www.tesco.com/shop/en-GB/zone/tesco-delivery-click-and-collect',
}];

const tescoLink = (productId, url) => ({
  productId, retailerId: 'tesco', url, source: 'Tesco Groceries',
  checkedOn, nations, commercial: 'ordinary',
});

function pack(productId, listingId, packSize, packName) {
  return {
    ...tescoLink(productId, `${tescoStore}/products/${listingId}`),
    id: `tesco-${listingId}`,
    packSize,
    packName,
    expiresOn: '2027-03-03',
  };
}

export const retailerOffers = [
  pack('water', '322147023', 2000, 'Tesco British Natural Mineral Water Still, 2 L'),
  pack('crackers', '300112569', 300, 'Tesco Cream Crackers, 300 g'),
  pack('dried-apricots', '258057537', 250, 'Tesco Soft Apricots, 250 g'),
  pack('pineapple', '308859526', 260, 'Tesco Pineapple Chunks in Juice, 425 g tin / 260 g drained'),
  pack('chickpeas', '321323513', 240, 'Merchant Gourmet Jumbo Chickpeas, 240 g ready-to-eat pouch'),
  pack('vegetable-soup', '250412487', 400, 'Tesco Vegetable Soup, 400 g'),
];

export const retailerSearches = [
  ['water', 'still water 2l'],
  ['crackers', 'cream crackers'],
  ['dried-apricots', 'dried apricots'],
  ['pineapple', 'tinned fruit'],
  ['vegetable-soup', 'vegetable soup'],
].map(([productId, term]) => tescoLink(productId, `${tescoStore}/search?query=${encodeURIComponent(term)}`));
