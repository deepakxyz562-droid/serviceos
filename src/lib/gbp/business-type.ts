export interface FoodBusinessInput {
  category?: string | null;
  additionalCategories?: Array<string | null | undefined> | null;
  industry?: string | null;
  types?: Array<string | null | undefined> | null;
}

const GOOGLE_FOOD_PLACE_TYPES = new Set([
  'restaurant',
  'cafe',
  'coffee_shop',
  'bakery',
  'bar',
  'pub',
  'meal_takeaway',
  'meal_delivery',
  'ice_cream_shop',
  'sandwich_shop',
  'pizza_restaurant',
  'seafood_restaurant',
  'steak_house',
  'fast_food_restaurant',
  'ramen_restaurant',
  'sushi_restaurant',
  'indian_restaurant',
  'chinese_restaurant',
  'italian_restaurant',
  'mexican_restaurant',
  'thai_restaurant',
  'vegetarian_restaurant',
  'vegan_restaurant',
  'dessert_shop',
  'tea_house',
  'juice_shop',
  'brunch_restaurant',
  'breakfast_restaurant',
  'barbecue_restaurant',
  'food_court',
]);

const FOOD_CATEGORY_RE =
  /\b(restaurant|restaurants|cafe|café|coffee\s*shop|coffee\s*house|bakery|bakeries|patisserie|pastry|bistro|diner|eatery|fine\s*dining|casual\s*dining|fast\s*food|takeaway|takeout|pizzeria|pizza|burger|biryani|dhaba|sweet\s*shop|mithai|halwai|confectionery|dessert|ice\s*cream|gelato|bar|pub|tavern|brewery|gastropub|grill|steakhouse|sushi|seafood|ramen|noodle|taco|taqueria|cantina|deli|delicatessen|sandwich|shawarma|kebab|momos|chaat|cloud\s*kitchen|ghost\s*kitchen|catering|caterer|food\s*truck|juice\s*bar|tea\s*house|tiffin|mess|thali|south\s*indian|north\s*indian|chinese\s*food|italian\s*restaurant)\b/i;

const NON_FOOD_EXCLUSION_RE =
  /\b(equipment|machinery|appliance|repair|software|agency|consulting|packaging|uniform|furniture|wholesale\s*supplier|real\s*estate|interior\s*design)\b/i;

/**
 * Determines whether a Google Business Profile / workspace represents a
 * food-serving business eligible for Google's structured Food Menu Manager.
 */
export function isFoodBusinessCategory(input: FoodBusinessInput | string | null | undefined): boolean {
  if (!input) return false;
  if (typeof input === 'string') {
    const clean = input.trim();
    if (!clean || NON_FOOD_EXCLUSION_RE.test(clean)) return false;
    return FOOD_CATEGORY_RE.test(clean);
  }

  const placeTypes = Array.isArray(input.types)
    ? input.types.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean)
    : [];
  if (placeTypes.some((t) => GOOGLE_FOOD_PLACE_TYPES.has(t))) {
    return true;
  }

  const candidates = [
    input.category,
    input.industry,
    ...(Array.isArray(input.additionalCategories) ? input.additionalCategories : []),
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  if (candidates.length === 0) return false;

  return candidates.some((label) => {
    if (NON_FOOD_EXCLUSION_RE.test(label)) return false;
    return FOOD_CATEGORY_RE.test(label);
  });
}

export function detectFoodBusinessLabel(input: FoodBusinessInput | string | null | undefined): string | null {
  if (!isFoodBusinessCategory(input)) return null;
  const combined =
    typeof input === 'string'
      ? input
      : [
          input?.category,
          input?.industry,
          ...(Array.isArray(input?.additionalCategories) ? input.additionalCategories : []),
        ]
          .filter(Boolean)
          .join(' ');

  if (/\b(bakery|patisserie|pastry|cake|sweet\s*shop|mithai|dessert|ice\s*cream|gelato)\b/i.test(combined)) {
    return 'Bakery & Desserts';
  }
  if (/\b(cafe|café|coffee|tea\s*house|juice\s*bar)\b/i.test(combined)) {
    return 'Cafe & Beverages';
  }
  if (/\b(bar|pub|tavern|brewery|gastropub)\b/i.test(combined)) {
    return 'Bar & Lounge';
  }
  if (/\b(cloud\s*kitchen|ghost\s*kitchen|catering|caterer|tiffin)\b/i.test(combined)) {
    return 'Kitchen & Catering';
  }
  return 'Restaurant & Dining';
}
