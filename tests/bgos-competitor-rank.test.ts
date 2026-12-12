import { describe, expect, it } from 'vitest';
import { resolveSelfCompetitorRank } from '@/lib/gbp/competitor-rank';

describe('Competitor Analysis Rank Resolution', () => {
  it('prefers live Top-20 Google Places rank as integer when present', () => {
    const res = resolveSelfCompetitorRank({
      livePlacesRank: 4,
      geoGridAvgRank: 18.6,
      placesChecked: true,
    });
    expect(res).toEqual({
      rankSource: 'places_live',
      effectiveRank: 4,
      liveMapsRank: 4,
      geoGridAvgRank: 18.6,
      selfRankOutOfTop20: false,
    });
  });

  it('distinguishes Geo-Grid average (e.g. 57.6) from live Top-20 position when outside Top 20', () => {
    const res = resolveSelfCompetitorRank({
      livePlacesRank: null,
      geoGridAvgRank: 57.6,
      placesChecked: true,
    });
    expect(res).toEqual({
      rankSource: 'geo_grid_avg',
      effectiveRank: 57.6,
      liveMapsRank: null,
      geoGridAvgRank: 57.6,
      selfRankOutOfTop20: true,
    });
  });

  it('marks outside_top_20 cleanly when neither Places match nor Geo-Grid scan exists', () => {
    const res = resolveSelfCompetitorRank({
      livePlacesRank: null,
      geoGridAvgRank: null,
      keywordAvgRank: null,
      placesChecked: true,
    });
    expect(res).toEqual({
      rankSource: 'outside_top_20',
      effectiveRank: null,
      liveMapsRank: null,
      geoGridAvgRank: null,
      selfRankOutOfTop20: true,
    });
  });

  it('returns pending when no live check or cached scan has run yet', () => {
    const res = resolveSelfCompetitorRank({
      placesChecked: false,
    });
    expect(res.rankSource).toBe('pending');
    expect(res.selfRankOutOfTop20).toBe(false);
  });
});
