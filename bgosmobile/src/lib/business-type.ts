const FOOD_CATEGORY_RE =
  /\b(restaurant|restaurants|cafe|café|coffee\s*shop|coffee\s*house|bakery|bakeries|patisserie|pastry|bistro|diner|eatery|fine\s*dining|casual\s*dining|fast\s*food|takeaway|takeout|pizzeria|pizza|burger|biryani|dhaba|sweet\s*shop|mithai|halwai|confectionery|dessert|ice\s*cream|gelato|bar|pub|tavern|brewery|gastropub|grill|steakhouse|sushi|seafood|ramen|noodle|taco|taqueria|cantina|deli|delicatessen|sandwich|shawarma|kebab|momos|chaat|cloud\s*kitchen|ghost\s*kitchen|catering|caterer|food\s*truck|juice\s*bar|tea\s*house|tiffin|mess|thali)\b/i;

const NON_FOOD_EXCLUSION_RE =
  /\b(equipment|machinery|appliance|repair|software|agency|consulting|packaging|uniform|furniture|wholesale\s*supplier|real\s*estate|interior\s*design)\b/i;

export function isFoodBusinessCategory(input?: {
  isFoodBusiness?: boolean;
  category?: string | null;
  additionalCategories?: Array<string | null | undefined> | null;
  industry?: string | null;
}): boolean {
  if (!input) return false;
  if (typeof input.isFoodBusiness === 'boolean') return input.isFoodBusiness;

  const candidates = [
    input.category,
    input.industry,
    ...(Array.isArray(input.additionalCategories) ? input.additionalCategories : []),
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean);

  return candidates.some((label) => {
    if (NON_FOOD_EXCLUSION_RE.test(label)) return false;
    return FOOD_CATEGORY_RE.test(label);
  });
}
