import { resolvePhotoUrl } from '../../lib/constants';
import plumbingImg from '../../../assets/poster-templates/plumbing.webp';
import dentalImg from '../../../assets/poster-templates/dental.webp';
import restaurantImg from '../../../assets/poster-templates/restaurant.webp';
import fitnessImg from '../../../assets/poster-templates/fitness.webp';
import salonImg from '../../../assets/poster-templates/salon.webp';
import propertyImg from '../../../assets/poster-templates/property.webp';
import coachingImg from '../../../assets/poster-templates/coaching.webp';
import automotiveImg from '../../../assets/poster-templates/automotive.webp';
import fashionImg from '../../../assets/poster-templates/fashion.webp';
import physioImg from '../../../assets/poster-templates/physio.webp';
import cafeImg from '../../../assets/poster-templates/cafe.webp';
import diwaliImg from '../../../assets/poster-templates/diwali.webp';

// Bundled so gallery artwork works offline and before the web deployment.
export const PROFESSIONAL_ASSETS: Record<string, number> = {
  '/images/bgos/templates/plumbing.webp': plumbingImg,
  '/images/bgos/templates/dental.webp': dentalImg,
  '/images/bgos/templates/restaurant.webp': restaurantImg,
  '/images/bgos/templates/fitness.webp': fitnessImg,
  '/images/bgos/templates/salon.webp': salonImg,
  '/images/bgos/templates/property.webp': propertyImg,
  '/images/bgos/templates/coaching.webp': coachingImg,
  '/images/bgos/templates/automotive.webp': automotiveImg,
  '/images/bgos/templates/fashion.webp': fashionImg,
  '/images/bgos/templates/physio.webp': physioImg,
  '/images/bgos/templates/cafe.webp': cafeImg,
  '/images/bgos/templates/diwali.webp': diwaliImg,
};

/**
 * Resolves a template image reference into an Image source suitable for React Native `<Image source={...} />`.
 * Prefers the offline pre-bundled asset from PROFESSIONAL_ASSETS if matched, otherwise returns `{ uri: absoluteHttpsUrl }`.
 */
export function resolveTemplateSource(url?: string | null): any {
  if (!url || typeof url !== 'string' || !url.trim()) {
    return null;
  }
  if (PROFESSIONAL_ASSETS[url]) {
    return PROFESSIONAL_ASSETS[url];
  }
  const match = url.match(/\/images\/bgos\/templates\/[^?#]+/);
  if (match && PROFESSIONAL_ASSETS[match[0]]) {
    return PROFESSIONAL_ASSETS[match[0]];
  }
  const resolved = resolvePhotoUrl(url);
  if (resolved && resolved.trim()) {
    return { uri: resolved };
  }
  return null;
}
