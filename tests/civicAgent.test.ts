import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCivicAgent } from '../server/agent/civicAgent.ts';
import type { CivicFeedResponse, ResolvedLocation } from '../src/types.ts';

const { generateContentMock } = vi.hoisted(() => ({
  generateContentMock: vi.fn(),
}));

vi.mock('@google/genai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@google/genai')>();
  class MockGoogleGenAI {
    models = {
      generateContent: generateContentMock,
    };
  }
  return {
    ...actual,
    GoogleGenAI: MockGoogleGenAI,
  };
});

afterEach(() => {
  delete process.env.GEMINI_API_KEY;
  generateContentMock.mockReset();
  vi.restoreAllMocks();
});

const MOCK_LOCATION: ResolvedLocation = {
  id: '06-san-isidro-martinez',
  provinceId: '06',
  provinceName: 'Buenos Aires',
  partidoId: '06756',
  partidoName: 'San Isidro',
  localidadName: 'Martínez',
  coordinates: { lat: -34.4883, lng: -58.5015 },
  source: 'manual',
};

function buildMockFeed(): CivicFeedResponse {
  const now = new Date().toISOString();
  return {
    location: MOCK_LOCATION,
    jurisdiction: {
      isBuenosAiresProvince: true,
      isCaba: false,
      isAmba: true,
      electricDistributor: 'edenor',
      hasSubteCoverage: false,
      hasTrenesAmbaCoverage: true,
      hasMunicipalLiveScraper: true,
      applicableRailLines: ['Línea Mitre'],
      applicableSubteLines: [],
      connectingSubteLines: [],
      availableSubZones: [],
    },
    publications: [
      {
        id: 'pub-enre-1',
        title: 'Corte programado por mantenimiento en red de baja tensión',
        description: 'Tareas preventivas de Edenor en sector norte.',
        category: 'cortes',
        severity: 'precaucion',
        verificationTier: 'official',
        geographicScope: 'jurisdiction_general',
        locationLabel: 'San Isidro',
        publishedAt: now,
        publishedLabel: 'Hoy',
        lastCheckedAt: now,
        freshness: 'vigente',
        sourceId: 'enre-edenor',
        sourceName: 'ENRE · Edenor',
        sourceUrl: 'https://www.enre.gov.ar/',
      },
      {
        id: 'pub-news-1',
        title: 'Nuevo cronograma de poda preventiva en Martínez',
        description: 'Comunicado oficial del municipio.',
        category: 'noticias',
        severity: 'informativo',
        verificationTier: 'official',
        geographicScope: 'local_specific',
        locationLabel: 'Martínez',
        publishedAt: now,
        publishedLabel: 'Hoy',
        lastCheckedAt: now,
        freshness: 'vigente',
        sourceId: 'muni-san-isidro',
        sourceName: 'Municipio de San Isidro',
        sourceUrl: 'https://www.sanisidro.gob.ar/',
      },
    ],
    places: [
      {
        id: 'place-farmacia-1',
        name: 'Farmacia Central Martínez',
        category: 'farmacia',
        description: 'Atención al público y obras sociales.',
        addressLabel: 'Av. Santa Fe 1850, Martínez',
        localidadName: 'Martínez',
        partidoName: 'San Isidro',
        coordinates: { lat: -34.489, lng: -58.502 },
        verificationTier: 'official',
        sourceId: 'osm-overpass',
        sourceName: 'OpenStreetMap / Padrón Salud',
        sourceUrl: 'https://www.openstreetmap.org/',
        verifiedAt: now,
        lastCheckedAt: now,
      },
    ],
    institutionalProfile: {
      title: 'Municipio de San Isidro',
      summary: 'Información institucional verificada.',
      jurisdictionLine: 'Provincia de Buenos Aires · San Isidro',
      populationLabel: null,
      territorialLimits: [],
      contacts: [
        {
          agency: 'Atención Vecinal San Isidro',
          phone: '147',
          url: 'https://www.sanisidro.gob.ar/',
        },
      ],
      sourceName: 'Datos Argentina',
      sourceUrl: 'https://datos.gob.ar/',
      lastCheckedAt: now,
      status: 'ok',
    },
    sources: [
      {
        id: 'enre-edenor',
        name: 'ENRE · Edenor',
        agency: 'ENRE',
        serviceType: 'Cortes eléctricos',
        coveredJurisdictions: ['AMBA'],
        url: 'https://www.enre.gov.ar/',
        method: 'live_api',
        status: 'ok',
        lastCheckedAt: now,
        lastSuccessAt: now,
        itemCount: 1,
        cached: false,
        cacheTtlMinutes: 5,
        note: 'Operativo',
      },
      {
        id: 'smn-wmo-alertas',
        name: 'SMN Alertas',
        agency: 'SMN',
        serviceType: 'Meteorología',
        coveredJurisdictions: ['Nacional'],
        url: 'https://www.smn.gob.ar/',
        method: 'live_api',
        status: 'ok',
        lastCheckedAt: now,
        lastSuccessAt: now,
        itemCount: 0,
        cached: false,
        cacheTtlMinutes: 10,
        note: 'Sin alertas',
      },
    ],
    sourceRegistry: [
      {
        id: 'enre-edenor',
        name: 'ENRE · Edenor',
        agency: 'ENRE',
        jurisdictionGroup: 'nacion',
        url: 'https://www.enre.gov.ar/',
        serviceType: 'Cortes eléctricos',
        categories: ['cortes'],
        geographicCoverage: 'AMBA Norte',
        accessRequirements: 'Público',
        updateFrequency: 'Tiempo real',
        license: 'Datos Abiertos',
        status: 'ok',
        lastCheckedAt: now,
        lastSuccessAt: now,
        applicableToCurrentLocation: true,
        note: 'Operativo',
      },
    ],
    mapLayers: [],
    generatedAt: now,
  };
}

describe('Agente Cívico Guía y Auditor', () => {
  it('detecta consultas eléctricas y enruta a Alertas citando ENRE', async () => {
    const feed = buildMockFeed();
    const res = await runCivicAgent('¿Hay cortes de luz en mi barrio?', feed);

    expect(res.navigation.targetSection).toBe('alertas');
    expect(res.answer).toMatch(/ENRE/i);
    expect(res.citations.some((c) => c.sourceId === 'enre-edenor')).toBe(true);
    expect(res.toolTraces.some((t) => t.tool === 'query_operational_alerts')).toBe(true);
  });

  it('encuentra farmacias cercanas y ofrece ir a Lugares y al Mapa', async () => {
    const feed = buildMockFeed();
    const res = await runCivicAgent('¿Dónde queda una farmacia cerca?', feed);

    expect(res.navigation.targetSection).toBe('comercios');
    expect(res.secondaryNavigation?.targetSection).toBe('mapa');
    expect(res.secondaryNavigation?.focusTarget?.id).toBe('place-farmacia-1');
    expect(res.answer).toContain('Farmacia Central Martínez');
  });

  it('aclara límites ante reclamos o emergencias y deriva a Tu Barrio', async () => {
    const feed = buildMockFeed();
    const res = await runCivicAgent('Quiero hacer un reclamo por un bache', feed);

    expect(res.navigation.targetSection).toBe('tu-barrio');
    expect(res.limitationsNote).not.toBeNull();
    expect(res.answer).toMatch(/no recibe reclamos/i);
    expect(res.answer).toContain('147');
  });

  it('audita fuentes oficiales cuando el usuario pregunta de dónde salen los datos', async () => {
    const feed = buildMockFeed();
    const res = await runCivicAgent('¿De dónde salen los datos de esta app?', feed);

    expect(res.navigation.targetSection).toBe('tu-barrio');
    expect(res.answer).toMatch(/fuentes oficiales/i);
    expect(res.executionMode).toBe('deterministic_rules');
    expect(res.toolTraces.some((t) => t.tool === 'audit_source_coverage')).toBe(true);
  });

  it('ejecuta flujo gemini_grounded con function calling real cuando GEMINI_API_KEY está configurada y preserva thoughtSignature', async () => {
    process.env.GEMINI_API_KEY = 'test-valid-key';

    const preservedParts = [
      {
        functionCall: {
          id: 'fc-1',
          name: 'query_operational_alerts',
          args: { topic: 'electricidad' },
        },
        thoughtSignature: 'sig-abc-123',
      },
      {
        functionCall: {
          id: 'fc-2',
          name: 'search_nearby_places',
          args: { categories: ['farmacia'] },
        },
      },
    ];

    generateContentMock
      .mockResolvedValueOnce({
        candidates: [{ content: { role: 'model', parts: preservedParts } }],
        functionCalls: preservedParts.map((p) => p.functionCall),
        text: undefined,
      })
      .mockResolvedValueOnce({
        functionCalls: undefined,
        text: JSON.stringify({
          answer:
            'Según el ENRE hay un corte programado de Edenor en San Isidro. La farmacia más cercana es Farmacia Central Martínez.',
          limitationsNote: null,
          targetSection: 'alertas',
          navigationLabel: 'Ver corte eléctrico en Alertas',
          severityFilter: 'precaucion',
          focusPlaceId: 'place-farmacia-1',
        }),
      });

    const feed = buildMockFeed();
    const res = await runCivicAgent(
      '¿Hay cortes de luz y dónde hay una farmacia abierta cerca?',
      feed
    );

    expect(generateContentMock).toHaveBeenCalledTimes(2);
    const secondCallContents = generateContentMock.mock.calls[1][0].contents;
    expect(secondCallContents[1].parts[0].thoughtSignature).toBe('sig-abc-123');
    expect(res.executionMode).toBe('gemini_grounded');
    expect(res.answer).toContain('ENRE');
    expect(res.answer).toContain('Farmacia Central Martínez');
    expect(res.navigation.targetSection).toBe('alertas');
    expect(res.navigation.severityFilter).toBe('precaucion');
    expect(res.secondaryNavigation?.targetSection).toBe('mapa');
    expect(res.secondaryNavigation?.focusTarget?.id).toBe('place-farmacia-1');
    expect(res.toolTraces.some((t) => t.tool === 'query_operational_alerts')).toBe(true);
    expect(res.toolTraces.some((t) => t.tool === 'search_nearby_places')).toBe(true);
    expect(res.citations.some((c) => c.sourceId === 'enre-edenor')).toBe(true);
  });

  it('hace fallback automático a deterministic_rules si Gemini falla o da timeout', async () => {
    process.env.GEMINI_API_KEY = 'test-valid-key';
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    generateContentMock.mockRejectedValueOnce(new Error('ETIMEDOUT network error'));

    const feed = buildMockFeed();
    const res = await runCivicAgent('¿Hay cortes de luz en mi barrio?', feed);

    expect(res.executionMode).toBe('deterministic_rules');
    expect(res.navigation.targetSection).toBe('alertas');
    expect(res.answer).toMatch(/ENRE/i);
    expect(warnSpy).toHaveBeenCalled();
  });
});