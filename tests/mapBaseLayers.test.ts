import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BASE_MAP_ID,
  MAP_BASE_LAYERS,
  resolveNextFallbackBaseMap,
  shouldTriggerTileFallback,
  TILE_ERROR_FALLBACK_THRESHOLD,
} from '../src/utils/mapBaseLayers';

describe('Official IGN Argenmap & OpenStreetMap backup registry', () => {
  it('configures official IGN Argenmap TMS layers as primary and OSM as backup', () => {
    expect(DEFAULT_BASE_MAP_ID).toBe('argenmap');

    const argenmap = MAP_BASE_LAYERS.argenmap;
    expect(argenmap.isOfficial).toBe(true);
    expect(argenmap.tms).toBe(true);
    expect(argenmap.urlTemplate).toContain('https://wms.ign.gob.ar/');
    expect(argenmap.urlTemplate).toContain('capabaseargenmap');
    expect(argenmap.fallbackId).toBe('osm');

    const gris = MAP_BASE_LAYERS['argenmap-gris'];
    expect(gris.isOfficial).toBe(true);
    expect(gris.tms).toBe(true);
    expect(gris.urlTemplate).toContain('mapabase_gris');
    expect(gris.fallbackId).toBe('osm');

    const osm = MAP_BASE_LAYERS.osm;
    expect(osm.isOfficial).toBe(false);
    expect(osm.tms).toBe(false);
    expect(osm.urlTemplate).toBe('https://tile.openstreetmap.org/{z}/{x}/{y}.png');
    expect(osm.fallbackId).toBe('argenmap');
  });

  it('resolves fallback chain cleanly and stops once all backup providers are exhausted', () => {
    const attempted = new Set<typeof DEFAULT_BASE_MAP_ID>(['argenmap']);
    const firstFallback = resolveNextFallbackBaseMap('argenmap', attempted);
    expect(firstFallback?.id).toBe('osm');

    attempted.add('osm');
    const exhaustedFallback = resolveNextFallbackBaseMap('osm', attempted);
    expect(exhaustedFallback).toBeNull();
  });

  it('triggers tile fallback only when 0 tiles loaded and consecutive errors reach threshold', () => {
    expect(shouldTriggerTileFallback(TILE_ERROR_FALLBACK_THRESHOLD - 1, 0)).toBe(false);
    expect(shouldTriggerTileFallback(TILE_ERROR_FALLBACK_THRESHOLD, 0)).toBe(true);
    expect(shouldTriggerTileFallback(TILE_ERROR_FALLBACK_THRESHOLD + 2, 1)).toBe(false);
  });
});
