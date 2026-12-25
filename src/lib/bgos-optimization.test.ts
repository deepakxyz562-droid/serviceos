import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { POSTER_TEMPLATES } from '../../shared/poster-templates';
import { resolveTemplatePhoto } from '../../shared/poster-photos';
import { buildMondayFirstMonthWeeks } from '../components/views/scheduling-view';

describe('BGOS Optimization Regressions', () => {
  it('resolves every poster template image without broken S3 category_library 404 URLs', () => {
    const localPaths = new Set<string>();
    for (const template of POSTER_TEMPLATES) {
      expect(template.photo).toBeTruthy();
      expect(template.photo).not.toContain('category_library');
      expect(template.photo.endsWith('...')).toBe(false);
      if (template.photo.startsWith('/images/')) {
        localPaths.add(template.photo);
      }
    }

    for (const rel of localPaths) {
      const diskPath = path.join(process.cwd(), 'public', decodeURIComponent(rel));
      expect(fs.existsSync(diskPath), `Missing public asset: ${rel}`).toBe(true);
    }

    expect(resolveTemplatePhoto('https://serviceos-assets-prod.s3.ap-south-1.amazonaws.com/bgos-business-images/category_library/cafe_cafe_bakery/cafe_cafe_bakery-001.webp')).toBe(
      '/images/bgos/templates/cafe.webp',
    );
  });

  it('builds sequential Monday-first mini calendar weeks with no duplicate or skipped dates across all months', () => {
    for (const year of [2024, 2026]) {
      for (let month = 0; month < 12; month++) {
        const weeks = buildMondayFirstMonthWeeks(year, month, new Date(year, month, 10));
        expect(weeks.length).toBeGreaterThanOrEqual(4);
        expect(weeks.every((w) => w.length === 7)).toBe(true);

        const activeDays = weeks
          .flat()
          .filter((cell) => !cell.muted)
          .map((cell) => cell.num);
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        expect(activeDays).toEqual(Array.from({ length: daysInMonth }, (_, i) => i + 1));
      }
    }
  });
});
