/**
 * Shared location-parsing and category keyword-suggestion helpers
 * used by BGOS public audit & Places typeahead endpoints.
 */
export function extractLocationParts(formattedAddress?: string): {
  city: string;
  region: string;
  country: string;
  label: string;
} {
  const parts = (formattedAddress || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { city: '', region: '', country: '', label: '' };
  if (parts.length === 1) return { city: parts[0], region: '', country: '', label: parts[0] };
  const country = parts[parts.length - 1] || '';
  const rawSecondLast = (parts[parts.length - 2] || '')
    .replace(/\s+[A-Z]\d[A-Z]\s*\d[A-Z]\d$/i, '')
    .replace(/\s+[A-Z]{1,2}\d[\dA-Z]?\s*\d[A-Z]{2}$/i, '')
    .replace(/\s+\d[\w-]*$/, '')
    .trim();
  const stateSplit = rawSecondLast.match(/^(.+?)\s+([A-Z]{2,3})$/);
  let cityPart = rawSecondLast;
  let regionPart = '';
  if (stateSplit) {
    cityPart = stateSplit[1].trim();
    regionPart = stateSplit[2].trim();
  } else if (parts.length >= 4) {
    cityPart = (parts[parts.length - 3] || '').replace(/\s+\d[\w-]*$/, '').trim();
    regionPart = rawSecondLast;
  } else if (parts.length === 3 && !/^\d/.test(parts[0])) {
    cityPart = parts[0];
    regionPart = rawSecondLast;
  }
  const label = [cityPart, regionPart && regionPart !== cityPart ? regionPart : '', country]
    .filter(Boolean)
    .join(', ');
  return { city: cityPart, region: regionPart, country, label };
}

export function buildCategoryKeywordSuggestions(params: {
  category?: string;
  businessName: string;
  city?: string;
  region?: string;
}): string[] {
  const ctx = `${params.category || ''} ${params.businessName}`.toLowerCase();
  const city = (params.city || '').trim();
  const region = (params.region || '').trim();
  let stems: string[] = [];
  if (/\b(caravan|rv|camper|motorhome)\b/.test(ctx)) {
    stems = ['Caravan dealers', 'RV dealers', 'Used caravans'];
  } else if (/\b(auto|car|automotive|mechanic|garage)\b/.test(ctx)) {
    stems = ['Car dealers', 'Auto repair', 'Car service'];
  } else if (/\b(plumb|plumber|plumbing)\b/.test(ctx)) {
    stems = ['Plumber', 'Emergency plumber', 'Drain cleaning'];
  } else if (/\b(electric|electrical|electrician)\b/.test(ctx)) {
    stems = ['Electrician', 'Emergency electrician', 'Electrical repair'];
  } else if (/\b(restaurant|restaurants|cafe|bakery|pizza|biryani|bistro|diner)\b/.test(ctx)) {
    stems = ['Best restaurant', 'Family restaurant', 'Takeaway food'];
  } else if (/\b(salon|hair|spa|beauty|barber|parlour)\b/.test(ctx)) {
    stems = ['Hair salon', 'Beauty salon', 'Barbershop'];
  } else if (/\b(clinic|dental|dentist|doctor|medical|hospital)\b/.test(ctx)) {
    stems = ['Dental clinic', 'Dentist', 'Medical clinic'];
  } else if (params.category) {
    stems = [params.category, `Best ${params.category.toLowerCase()}`, `Top ${params.category.toLowerCase()}`];
  } else {
    stems = ['Local services', 'Best rated near me', 'Trusted specialist'];
  }
  return stems.map((stem, idx) => {
    const loc = idx === 2 && region && region !== city ? region : city;
    return loc ? `${stem} in ${loc}` : stem;
  });
}
