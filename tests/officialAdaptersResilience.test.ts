import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearCabaOpenDataCacheForTest,
  queryCabaOpenDataForLocation,
} from '../server/adapters/cabaOpenData.ts';
import {
  clearGeoLayersCacheForTest,
  queryGeoLayersForLocation,
} from '../server/adapters/geoLayers.ts';
import {
  clearPbaCacheForTest,
  queryPbaDirectoryForLocation,
} from '../server/adapters/pbaOpenData.ts';
import type { ResolvedLocation } from '../src/types.ts';

const LANUS_LOCATION: ResolvedLocation = {
  id: '06434010000',
  provinceId: '06',
  provinceName: 'Buenos Aires',
  partidoId: '06434',
  partidoName: 'Lanús',
  municipioName: 'Lanús',
  localidadName: 'Lanús Oeste',
  coordinates: { lat: -34.7061, lng: -58.3976 },
  source: 'manual',
};

const PALERMO_LOCATION: ResolvedLocation = {
  id: '02014010001',
  provinceId: '02',
  provinceName: 'Ciudad Autónoma de Buenos Aires',
  partidoId: '02014',
  partidoName: 'Comuna 14',
  localidadName: 'Palermo',
  coordinates: { lat: -34.581, lng: -58.421 },
  source: 'manual',
};

describe('Official source adapters resilience and query normalization', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    clearPbaCacheForTest();
    clearGeoLayersCacheForTest();
    clearCabaOpenDataCacheForTest();
  });

  it('normalizes accented PBA partidos in CKAN fallback and recovers after 2-min error TTL', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00Z'));
    clearPbaCacheForTest();

    let shouldFail = true;
    const seenUrls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        seenUrls.push(url);

        if (shouldFail) {
          throw new Error('Timeout transitorio CKAN');
        }

        // Exact filters return empty so fallback q=lanus&limit=150 is exercised
        if (url.includes('&filters=')) {
          return new Response(JSON.stringify({ result: { records: [] } }), {
            status: 200,
          });
        }

        if (url.includes('c52f9497-9eab-4ecd-a382-b4e4c6033a02')) {
          return new Response(
            JSON.stringify({
              result: {
                records: [
                  {
                    id: 101,
                    nor: 'Hospital Evita',
                    cat: 'HOSPITAL',
                    dom: 'Río de Janeiro 1910',
                    nba: 'Lanús Oeste',
                    nde: 'LANUS',
                    lat: -34.704,
                    long: -58.402,
                  },
                ],
              },
            }),
            { status: 200 }
          );
        }

        return new Response(JSON.stringify({ result: { records: [] } }), {
          status: 200,
        });
      })
    );

    const failedResult = await queryPbaDirectoryForLocation(LANUS_LOCATION);
    expect(failedResult.healthStatus).toBe('unavailable');
    expect(failedResult.places).toHaveLength(0);

    // Advance 3 minutes (> 2-minute ERROR_RETRY_TTL_MS, far below 6-hour success TTL)
    shouldFail = false;
    vi.advanceTimersByTime(3 * 60 * 1000);

    const recovered = await queryPbaDirectoryForLocation(LANUS_LOCATION);
    expect(recovered.healthStatus).toBe('ok');
    expect(recovered.places.some((p) => p.name === 'Hospital Evita')).toBe(true);
    expect(seenUrls.some((u) => u.includes('q=lanus&limit=150'))).toBe(true);
  });

  it('retries unavailable WMS endpoints in geoLayers after 2 minutes instead of caching failure for 6 hours', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00Z'));
    clearGeoLayersCacheForTest();

    let ignAvailable = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (!ignAvailable) {
          throw new Error('503 Service Unavailable');
        }
        return new Response(
          '<WMS_Capabilities><Layer><Layer><Name>ign:departamento</Name></Layer></Layer></WMS_Capabilities>',
          { status: 200 }
        );
      })
    );

    const first = await queryGeoLayersForLocation(PALERMO_LOCATION, false);
    expect(first.ignStatus).toBe('unavailable');

    ignAvailable = true;
    vi.advanceTimersByTime(3 * 60 * 1000);

    const second = await queryGeoLayersForLocation(PALERMO_LOCATION, false);
    expect(second.ignStatus).toBe('ok');
    expect(
      second.mapLayers.some((l) => l.id === 'ign-departamentos' && l.status === 'ok')
    ).toBe(true);
  });

  it('marks BA Data as degraded when serving cached GeoJSON after a refresh error and reports epokCategoryCount', async () => {
    clearCabaOpenDataCacheForTest();
    let failHospitalesOnRefresh = false;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (failHospitalesOnRefresh && url.includes('hospitales.geojson')) {
          throw new Error('Error temporal CDN');
        }
        if (url.includes('package_search')) {
          return new Response(
            JSON.stringify({ success: true, result: { count: 420 } }),
            { status: 200 }
          );
        }
        if (url.includes('getCategorias')) {
          return new Response(
            JSON.stringify({ categorias: ['salud', 'educacion', 'cultura'] }),
            { status: 200 }
          );
        }
        if (url.includes('datos_utiles')) {
          return new Response(
            JSON.stringify({
              comuna: 'Comuna 14',
              barrio: 'Palermo',
              area_hospitalaria: 'HTAL. J. A. FERNANDEZ',
            }),
            { status: 200 }
          );
        }
        if (url.includes('hospitales.geojson')) {
          return new Response(
            JSON.stringify({
              features: [
                {
                  properties: {
                    id: 1,
                    nombre: 'Hospital Fernández',
                    barrio: 'Palermo',
                    comuna: '14',
                  },
                  geometry: { type: 'Point', coordinates: [-58.406, -34.581] },
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ features: [] }), { status: 200 });
      })
    );

    const initial = await queryCabaOpenDataForLocation(PALERMO_LOCATION, true);
    expect(initial.baDataStatus).toBe('ok');
    expect(initial.epokCategoryCount).toBe(3);

    failHospitalesOnRefresh = true;
    const refreshed = await queryCabaOpenDataForLocation(PALERMO_LOCATION, true);
    expect(refreshed.baDataStatus).toBe('degraded');
    expect(refreshed.baDataNote).toContain('copia en caché');
    expect(refreshed.places.some((p) => p.name === 'Hospital Fernández')).toBe(true);
  });
});
