import type {
  Coordinates,
  DirectoryPlace,
  MapLayerDefinition,
  ResolvedLocation,
  SourceHealthStatus,
} from '../../src/types.ts';

const WMS_ENDPOINTS = {
  idebaWms: 'https://geoserver.ideba.gba.gob.ar/geoserver/wms',
  idebaWfs: 'https://geoserver.ideba.gba.gob.ar/geoserver/wfs',
  geoArbaWms: 'https://geo.arba.gov.ar/geoserver/wms',
  ignWms: 'https://wms.ign.gob.ar/geoserver/ows',
} as const;

const HEALTH_TTL_MS = 6 * 60 * 60 * 1000;
const ERROR_RETRY_TTL_MS = 2 * 60 * 1000;
const WFS_TTL_MS = 6 * 60 * 60 * 1000;

interface WmsProbeEntry {
  status: SourceHealthStatus;
  layerCount: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  fetchedAtMs: number;
  note: string;
}

export interface GeoLayersResult {
  mapLayers: MapLayerDefinition[];
  places: DirectoryPlace[];
  idebaStatus: SourceHealthStatus;
  idebaLastCheckedAt: string;
  idebaLastSuccessAt: string | null;
  idebaNote: string;
  geoArbaStatus: SourceHealthStatus;
  geoArbaLastCheckedAt: string;
  geoArbaLastSuccessAt: string | null;
  geoArbaNote: string;
  ignStatus: SourceHealthStatus;
  ignLastCheckedAt: string;
  ignLastSuccessAt: string | null;
  ignNote: string;
}

const wmsProbeCache = new Map<string, WmsProbeEntry>();
const bomberosCache = new Map<
  string,
  { places: DirectoryPlace[]; fetchedAtMs: number; checkedAt: string }
>();

export function clearGeoLayersCacheForTest(): void {
  wmsProbeCache.clear();
  bomberosCache.clear();
}

function extractWfsPoint(geometry: {
  type?: string;
  coordinates?: unknown;
} | undefined): Coordinates | undefined {
  if (!geometry?.coordinates) return undefined;
  let pair: unknown = geometry.coordinates;
  if (geometry.type === 'MultiPoint' && Array.isArray(geometry.coordinates)) {
    pair = geometry.coordinates[0];
  }
  if (!Array.isArray(pair) || pair.length < 2) return undefined;
  const lng = Number(pair[0]);
  const lat = Number(pair[1]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -42 ||
    lat > -33 ||
    lng < -64 ||
    lng > -56
  ) {
    return undefined;
  }
  return { lat, lng };
}

function cleanText(val: unknown): string {
  if (typeof val === 'number') return String(val);
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim();
}

async function probeWmsCapabilities(
  key: string,
  baseUrl: string,
  label: string,
  force = false
): Promise<WmsProbeEntry> {
  const now = Date.now();
  const cached = wmsProbeCache.get(key);
  const effectiveTtl =
    cached?.status === 'ok' ? HEALTH_TTL_MS : ERROR_RETRY_TTL_MS;
  if (!force && cached && now - cached.fetchedAtMs < effectiveTtl) {
    return cached;
  }

  const checkedAt = new Date().toISOString();
  try {
    const capUrl = `${baseUrl}?service=WMS&version=1.3.0&request=GetCapabilities`;
    const res = await fetch(capUrl, {
      signal: AbortSignal.timeout(9000),
      headers: { Accept: 'application/xml,text/xml,*/*', 'User-Agent': 'AlertaEnTuBarrio/2.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const xml = await res.text();
    if (!xml.includes('WMS_Capabilities') && !xml.includes('WMT_MS_Capabilities')) {
      throw new Error('Respuesta XML WMS no válida');
    }
    const layerMatches = xml.match(/<Layer\b/g);
    const layerCount = Math.max(0, (layerMatches?.length ?? 1) - 1);

    const entry: WmsProbeEntry = {
      status: 'ok',
      layerCount,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      fetchedAtMs: now,
      note: `${label} operativo (${layerCount} capas WMS públicas sin autenticación).`,
    };
    wmsProbeCache.set(key, entry);
    return entry;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    const entry: WmsProbeEntry = {
      status: 'unavailable',
      layerCount: cached?.layerCount ?? 0,
      lastCheckedAt: checkedAt,
      lastSuccessAt: cached?.lastSuccessAt ?? null,
      fetchedAtMs: now,
      note: `No se pudo consultar ${label} (${msg}).`,
    };
    wmsProbeCache.set(key, entry);
    return entry;
  }
}

async function fetchIdebaBomberosNear(
  location: ResolvedLocation,
  force = false
): Promise<DirectoryPlace[]> {
  const cacheKey = `${location.coordinates.lat.toFixed(2)},${location.coordinates.lng.toFixed(2)}`;
  const now = Date.now();
  const cached = bomberosCache.get(cacheKey);
  if (!force && cached && now - cached.fetchedAtMs < WFS_TTL_MS) {
    return cached.places;
  }

  const checkedAt = new Date().toISOString();
  try {
    const dLat = 0.06;
    const dLng = 0.07;
    const minLng = (location.coordinates.lng - dLng).toFixed(5);
    const minLat = (location.coordinates.lat - dLat).toFixed(5);
    const maxLng = (location.coordinates.lng + dLng).toFixed(5);
    const maxLat = (location.coordinates.lat + dLat).toFixed(5);

    const wfsUrl = `${WMS_ENDPOINTS.idebaWfs}?service=WFS&version=1.1.0&request=GetFeature&typeName=IDEBA:Cuartel_de_bomberos&outputFormat=application/json&srsName=EPSG:4326&bbox=${minLng},${minLat},${maxLng},${maxLat},EPSG:4326&maxFeatures=10`;
    const res = await fetch(wfsUrl, {
      signal: AbortSignal.timeout(8000),
      headers: { Accept: 'application/json', 'User-Agent': 'AlertaEnTuBarrio/2.0' },
    });
    if (!res.ok) return cached?.places ?? [];
    const json = (await res.json()) as {
      features?: Array<{
        id?: string;
        properties?: Record<string, unknown>;
        geometry?: { type?: string; coordinates?: unknown };
      }>;
    };

    const places: DirectoryPlace[] = [];
    for (const [idx, feat] of (json.features ?? []).entries()) {
      const p = feat.properties ?? {};
      const coords = extractWfsPoint(feat.geometry);
      if (!coords) continue;
      const name = cleanText(p.fna || p.nam || p.gna) || 'Cuartel de bomberos';
      const sub = cleanText(p.gna || p.objeto) || 'Cuartel de bomberos';
      places.push({
        id: `ideba-bomberos-${cleanText(feat.id) || idx}`,
        name,
        category: 'seguridad',
        subcategory: sub,
        description: `${sub} geolocalizado en la cartografía oficial de IDEBA (entorno de ${location.localidadName}).`,
        addressLabel: `Entorno de ${location.localidadName} (${location.partidoName})`,
        localidadName: location.localidadName,
        partidoName: location.partidoName,
        coordinates: coords,
        verificationTier: 'official',
        sourceId: 'ideba-wms-wfs',
        sourceName: 'IDEBA · WFS Infraestructura de Datos Espaciales PBA',
        sourceAgency: 'Subsecretaría de Gobierno Digital / IDEBA PBA',
        sourceUrl: 'https://www.ideba.gba.gob.ar/',
        geographicCoverage: 'Provincia de Buenos Aires',
        verifiedAt: 'IDEBA WFS vigente',
        lastCheckedAt: checkedAt,
      });
    }

    bomberosCache.set(cacheKey, { places, fetchedAtMs: now, checkedAt });
    return places;
  } catch {
    return cached?.places ?? [];
  }
}

export async function queryGeoLayersForLocation(
  location: ResolvedLocation,
  isBuenosAiresProvince: boolean,
  force = false
): Promise<GeoLayersResult> {
  const fallbackCheckedAt = new Date().toISOString();
  const [idebaSettled, geoArbaSettled, ignSettled, bomberosSettled] =
    await Promise.allSettled([
      isBuenosAiresProvince
        ? probeWmsCapabilities('ideba', WMS_ENDPOINTS.idebaWms, 'IDEBA GeoServer WMS', force)
        : Promise.resolve({
            status: 'reference_only' as const,
            layerCount: 92,
            lastCheckedAt: fallbackCheckedAt,
            lastSuccessAt: null,
            fetchedAtMs: Date.now(),
            note: 'Cobertura exclusiva de la Provincia de Buenos Aires.',
          }),
      isBuenosAiresProvince
        ? probeWmsCapabilities('geoarba', WMS_ENDPOINTS.geoArbaWms, 'GeoARBA WMS', force)
        : Promise.resolve({
            status: 'reference_only' as const,
            layerCount: 13,
            lastCheckedAt: fallbackCheckedAt,
            lastSuccessAt: null,
            fetchedAtMs: Date.now(),
            note: 'Cobertura exclusiva de la Provincia de Buenos Aires.',
          }),
      probeWmsCapabilities('ign', WMS_ENDPOINTS.ignWms, 'IGN GeoServer WMS', force),
      isBuenosAiresProvince
        ? fetchIdebaBomberosNear(location, force)
        : Promise.resolve([]),
    ]);

  const unavailableProbe = (label: string) => ({
    status: 'unavailable' as const,
    layerCount: 0,
    lastCheckedAt: fallbackCheckedAt,
    lastSuccessAt: null,
    fetchedAtMs: Date.now(),
    note: `No se pudo consultar ${label}.`,
  });

  const idebaProbe =
    idebaSettled.status === 'fulfilled'
      ? idebaSettled.value
      : unavailableProbe('IDEBA GeoServer WMS');
  const geoArbaProbe =
    geoArbaSettled.status === 'fulfilled'
      ? geoArbaSettled.value
      : unavailableProbe('GeoARBA WMS');
  const ignProbe =
    ignSettled.status === 'fulfilled'
      ? ignSettled.value
      : unavailableProbe('IGN GeoServer WMS');
  const bomberos =
    bomberosSettled.status === 'fulfilled' ? bomberosSettled.value : [];

  const mapLayers: MapLayerDefinition[] = [];

  if (isBuenosAiresProvince) {
    const idebaStatus: 'ok' | 'unavailable' =
      idebaProbe.status === 'ok' ? 'ok' : 'unavailable';
    const geoArbaStatus: 'ok' | 'unavailable' =
      geoArbaProbe.status === 'ok' ? 'ok' : 'unavailable';

    mapLayers.push(
      {
        id: 'ideba-ferrocarril',
        name: 'Estaciones ferroviarias (IDEBA)',
        provider: 'IDEBA',
        kind: 'wms',
        wmsUrl: WMS_ENDPOINTS.idebaWms,
        wmsLayers: 'IDEBA:Estacion_ferroviaria',
        attribution: 'IDEBA · Provincia de Buenos Aires',
        jurisdictionScope: 'pba',
        category: 'Transporte',
        description: 'Capa WMS oficial de estaciones ferroviarias de la Provincia de Buenos Aires.',
        sourceUrl: 'https://www.ideba.gba.gob.ar/',
        status: idebaStatus,
      },
      {
        id: 'ideba-salud',
        name: 'Edificios de salud (IDEBA)',
        provider: 'IDEBA',
        kind: 'wms',
        wmsUrl: WMS_ENDPOINTS.idebaWms,
        wmsLayers: 'IDEBA:Edificio_salud',
        attribution: 'IDEBA · Provincia de Buenos Aires',
        jurisdictionScope: 'pba',
        category: 'Salud',
        description: 'Hospitales, centros de salud y efectores provinciales geolocalizados.',
        sourceUrl: 'https://www.ideba.gba.gob.ar/',
        status: idebaStatus,
      },
      {
        id: 'ideba-seguridad',
        name: 'Seguridad y bomberos (IDEBA)',
        provider: 'IDEBA',
        kind: 'wms',
        wmsUrl: WMS_ENDPOINTS.idebaWms,
        wmsLayers: 'IDEBA:Edificio_de_seguridad,IDEBA:Cuartel_de_bomberos',
        attribution: 'IDEBA · Provincia de Buenos Aires',
        jurisdictionScope: 'pba',
        category: 'Seguridad',
        description: 'Edificios de seguridad y cuarteles de bomberos en PBA.',
        sourceUrl: 'https://www.ideba.gba.gob.ar/',
        status: idebaStatus,
      },
      {
        id: 'ideba-areas-protegidas',
        name: 'Áreas protegidas PBA (IDEBA)',
        provider: 'IDEBA',
        kind: 'wms',
        wmsUrl: WMS_ENDPOINTS.idebaWms,
        wmsLayers: 'IDEBA:Area_protegida',
        attribution: 'IDEBA · Provincia de Buenos Aires',
        jurisdictionScope: 'pba',
        category: 'Territorio',
        description: 'Reservas naturales y áreas protegidas de la Provincia de Buenos Aires.',
        sourceUrl: 'https://www.ideba.gba.gob.ar/',
        status: idebaStatus,
      },
      {
        id: 'geoarba-departamentos',
        name: 'Partidos y Centros ARBA (GeoARBA)',
        provider: 'GeoARBA',
        kind: 'wms',
        wmsUrl: WMS_ENDPOINTS.geoArbaWms,
        wmsLayers: 'idera:Departamento,ideba:Centro de servicio local - ARBA',
        attribution: 'GeoARBA · Agencia de Recaudación de la Provincia de Buenos Aires',
        jurisdictionScope: 'pba',
        category: 'Catastro y límites',
        description: 'Límites de partidos bonaerenses y centros de servicio local de ARBA.',
        sourceUrl: 'https://geo.arba.gov.ar/',
        status: geoArbaStatus,
      },
      {
        id: 'geoarba-catastro',
        name: 'Secciones y manzanas catastrales (GeoARBA)',
        provider: 'GeoARBA',
        kind: 'wms',
        wmsUrl: WMS_ENDPOINTS.geoArbaWms,
        wmsLayers: 'idera:Seccion_Catastral,idera:Manzana',
        attribution: 'GeoARBA · Agencia de Recaudación de la Provincia de Buenos Aires',
        jurisdictionScope: 'pba',
        category: 'Catastro',
        description: 'Zonificación catastral y manzanas oficiales de la Provincia de Buenos Aires (visible a escala barrial).',
        sourceUrl: 'https://geo.arba.gov.ar/',
        status: geoArbaStatus,
      }
    );
  }

  const ignStatus: 'ok' | 'unavailable' =
    ignProbe.status === 'ok' ? 'ok' : 'unavailable';
  mapLayers.push(
    {
      id: 'ign-departamentos',
      name: 'Límites departamentales / partidos (IGN)',
      provider: 'IGN',
      kind: 'wms',
      wmsUrl: WMS_ENDPOINTS.ignWms,
      wmsLayers: 'ign:departamento',
      attribution: 'Instituto Geográfico Nacional (IGN)',
      jurisdictionScope: 'nacion',
      category: 'Límites territoriales',
      description: 'División política oficial de departamentos, partidos y comunas de la República Argentina.',
      sourceUrl: 'https://www.ign.gob.ar/NuestrasActividades/InformacionGeoespacial/ServiciosOGC',
      status: ignStatus,
    },
    {
      id: 'ign-areas-protegidas',
      name: 'Áreas protegidas nacionales (IGN)',
      provider: 'IGN',
      kind: 'wms',
      wmsUrl: WMS_ENDPOINTS.ignWms,
      wmsLayers: 'ign:area_protegida',
      attribution: 'Instituto Geográfico Nacional (IGN)',
      jurisdictionScope: 'nacion',
      category: 'Ambiente',
      description: 'Parques nacionales y áreas protegidas de la cartografía oficial nacional.',
      sourceUrl: 'https://www.ign.gob.ar/NuestrasActividades/InformacionGeoespacial/ServiciosOGC',
      status: ignStatus,
    }
  );

  return {
    mapLayers,
    places: bomberos,
    idebaStatus: idebaProbe.status,
    idebaLastCheckedAt: idebaProbe.lastCheckedAt,
    idebaLastSuccessAt: idebaProbe.lastSuccessAt,
    idebaNote: idebaProbe.note,
    geoArbaStatus: geoArbaProbe.status,
    geoArbaLastCheckedAt: geoArbaProbe.lastCheckedAt,
    geoArbaLastSuccessAt: geoArbaProbe.lastSuccessAt,
    geoArbaNote: geoArbaProbe.note,
    ignStatus: ignProbe.status,
    ignLastCheckedAt: ignProbe.lastCheckedAt,
    ignLastSuccessAt: ignProbe.lastSuccessAt,
    ignNote: ignProbe.note,
  };
}
