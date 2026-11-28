import type {
  Coordinates,
  DirectoryPlace,
  ResolvedLocation,
  SourceHealthStatus,
} from '../../src/types.ts';

const BA_DATA_URLS = {
  ckanProbe: 'https://data.buenosaires.gob.ar/api/3/action/package_search?rows=1',
  hospitales:
    'https://cdn.buenosaires.gob.ar/datosabiertos/datasets/ministerio-de-salud/hospitales/hospitales.geojson',
  cesac:
    'https://cdn.buenosaires.gob.ar/datosabiertos/datasets/ministerio-de-salud/centros-salud-accion-comunitaria-cesac/centros_salud_nivel_1_cesac.geojson',
  educacion:
    'https://cdn.buenosaires.gob.ar/datosabiertos/datasets/ministerio-de-educacion/establecimientos-educativos/establecimientos_educativos.geojson',
  comisarias:
    'https://cdn.buenosaires.gob.ar/datosabiertos/datasets/ministerio-de-justicia-y-seguridad/comisarias-policia-ciudad/comisarias_policia.geojson',
  cultura:
    'https://cdn.buenosaires.gob.ar/datosabiertos/datasets/ministerio-de-cultura/espacios-culturales/espacios-culturales.geojson',
  farmacias:
    'https://cdn.buenosaires.gob.ar/datosabiertos/datasets/ministerio-de-salud/farmacias/farmacias.geojson',
  puntosVerdes:
    'https://cdn.buenosaires.gob.ar/datosabiertos/datasets/agencia-de-proteccion-ambiental/puntos-verdes/puntos_verdes.geojson',
  usigDatosUtiles: 'https://ws.usig.buenosaires.gob.ar/datos_utiles',
  epokCategorias: 'https://epok.buenosaires.gob.ar/getCategorias/',
} as const;

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const HEALTH_TTL_MS = 30 * 60 * 1000;
const ERROR_RETRY_TTL_MS = 2 * 60 * 1000;

interface GeoJsonFeature {
  properties?: Record<string, unknown>;
  geometry?: {
    type?: string;
    coordinates?: unknown;
  };
}

interface GeoJsonCollection {
  features?: GeoJsonFeature[];
}

export interface UsigJurisdictionInfo {
  comuna: string;
  barrio: string;
  comisariaVecinal: string;
  areaHospitalaria: string;
  regionSanitaria: string;
  distritoEscolar: string;
}

export interface CabaOpenDataResult {
  places: DirectoryPlace[];
  usigInfo: UsigJurisdictionInfo | null;
  baDataStatus: SourceHealthStatus;
  baDataLastCheckedAt: string;
  baDataLastSuccessAt: string | null;
  baDataNote: string;
  usigStatus: SourceHealthStatus;
  usigLastCheckedAt: string;
  usigLastSuccessAt: string | null;
  usigNote: string;
  epokStatus: SourceHealthStatus;
  epokLastCheckedAt: string;
  epokLastSuccessAt: string | null;
  epokCategoryCount: number;
  epokNote: string;
}

const geoJsonCache = new Map<
  string,
  { features: GeoJsonFeature[]; fetchedAtMs: number; lastCheckedAt: string }
>();
const usigCache = new Map<
  string,
  {
    info: UsigJurisdictionInfo | null;
    status: SourceHealthStatus;
    fetchedAtMs: number;
    lastCheckedAt: string;
    lastSuccessAt: string | null;
  }
>();
let ckanHealthCache: {
  status: SourceHealthStatus;
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  datasetCount: number;
} | null = null;
let epokHealthCache: {
  status: SourceHealthStatus;
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  categoryCount: number;
} | null = null;

export function clearCabaOpenDataCacheForTest(): void {
  geoJsonCache.clear();
  usigCache.clear();
  ckanHealthCache = null;
  epokHealthCache = null;
}

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanText(val: unknown): string {
  if (typeof val === 'number') return String(val);
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim();
}

function titleCase(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/(^|\s|\/|\.)([a-záéíóúñ])/g, (m) => m.toUpperCase())
    .trim();
}

function detectPharmacyBrandLocal(raw: string): string | undefined {
  const norm = normalizeKey(raw);
  if (!norm) return undefined;
  if (/\bfarmacity\b/.test(norm)) return 'Farmacity';
  if (/\bfarmaplus\b/.test(norm) || /\bfarma plus\b/.test(norm)) return 'FarmaPlus';
  if (/\bdr\.?\s*ahorro\b/.test(norm) || /\bdoctor ahorro\b/.test(norm)) {
    return 'Dr. Ahorro';
  }
  if (/\bopenfarma\b/.test(norm)) return 'Openfarma';
  if (/\bcentral oeste\b/.test(norm)) return 'Central Oeste';
  if (/\bvantage\b/.test(norm)) return 'Vantage';
  if (/\bsoy tu farmacia\b/.test(norm)) return 'Soy Tu Farmacia';
  if (/\bselma\b/.test(norm)) return 'Selma';
  if (/\bzentner\b/.test(norm)) return 'Zentner';
  return undefined;
}

function extractPointCoords(feature: GeoJsonFeature): Coordinates | undefined {
  const coords = feature.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return undefined;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    lat < -35 ||
    lat > -34.4 ||
    lng < -58.65 ||
    lng > -58.3
  ) {
    return undefined;
  }
  return { lat, lng };
}

function haversineKm(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const h =
    s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function extractComunaNumber(raw: unknown): number | null {
  const str = cleanText(raw);
  const m = str.match(/\d+/);
  if (!m) return null;
  const num = Number(m[0]);
  return Number.isFinite(num) && num >= 1 && num <= 15 ? num : null;
}

function matchesCabaJurisdiction(
  props: Record<string, unknown>,
  targetComunaNum: number | null,
  targetBarrioKey: string
): { matches: boolean; exactBarrio: boolean } {
  const rowBarrio = normalizeKey(
    cleanText(props.barrio ?? props.BARRIO ?? '')
  );
  const rowComuna = extractComunaNumber(props.comuna ?? props.COMUNA);

  const exactBarrio =
    Boolean(targetBarrioKey) &&
    Boolean(rowBarrio) &&
    (rowBarrio === targetBarrioKey ||
      rowBarrio.includes(targetBarrioKey) ||
      targetBarrioKey.includes(rowBarrio));

  if (targetComunaNum !== null && rowComuna !== null) {
    return {
      matches: rowComuna === targetComunaNum || exactBarrio,
      exactBarrio,
    };
  }

  return { matches: exactBarrio, exactBarrio };
}

async function fetchCachedGeoJson(
  key: string,
  url: string,
  force = false
): Promise<{
  features: GeoJsonFeature[];
  ok: boolean;
  stale: boolean;
  checkedAt: string;
}> {
  const now = Date.now();
  const cached = geoJsonCache.get(key);
  if (!force && cached && now - cached.fetchedAtMs < CACHE_TTL_MS) {
    return {
      features: cached.features,
      ok: true,
      stale: false,
      checkedAt: cached.lastCheckedAt,
    };
  }

  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(9000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'AlertaEnTuBarrio/2.0',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as GeoJsonCollection;
    const features = json.features ?? [];
    geoJsonCache.set(key, { features, fetchedAtMs: now, lastCheckedAt: checkedAt });
    return { features, ok: true, stale: false, checkedAt };
  } catch {
    const hasCached = Boolean(cached);
    return {
      features: cached?.features ?? [],
      ok: hasCached,
      stale: hasCached,
      checkedAt,
    };
  }
}

async function checkBaDataCkanHealth(force = false) {
  const now = Date.now();
  const ckanTtl =
    ckanHealthCache?.status === 'ok' ? HEALTH_TTL_MS : ERROR_RETRY_TTL_MS;
  if (!force && ckanHealthCache && now - ckanHealthCache.fetchedAtMs < ckanTtl) {
    return ckanHealthCache;
  }
  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch(BA_DATA_URLS.ckanProbe, {
      signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json', 'User-Agent': 'AlertaEnTuBarrio/2.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      success?: boolean;
      result?: { count?: number };
    };
    if (!json.success) throw new Error('CKAN error');
    ckanHealthCache = {
      status: 'ok',
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      datasetCount: json.result?.count ?? 0,
    };
    return ckanHealthCache;
  } catch {
    ckanHealthCache = {
      status: 'unavailable',
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: ckanHealthCache?.lastSuccessAt ?? null,
      datasetCount: ckanHealthCache?.datasetCount ?? 0,
    };
    return ckanHealthCache;
  }
}

async function checkEpokHealth(force = false) {
  const now = Date.now();
  const epokTtl =
    epokHealthCache?.status === 'ok' ? HEALTH_TTL_MS : ERROR_RETRY_TTL_MS;
  if (!force && epokHealthCache && now - epokHealthCache.fetchedAtMs < epokTtl) {
    return epokHealthCache;
  }
  const checkedAt = new Date().toISOString();
  try {
    const res = await fetch(BA_DATA_URLS.epokCategorias, {
      signal: AbortSignal.timeout(7000),
      headers: { Accept: 'application/json', 'User-Agent': 'AlertaEnTuBarrio/2.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as { categorias?: unknown[] };
    const count = json.categorias?.length ?? 0;
    epokHealthCache = {
      status: 'ok',
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      categoryCount: count,
    };
    return epokHealthCache;
  } catch {
    epokHealthCache = {
      status: 'unavailable',
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: epokHealthCache?.lastSuccessAt ?? null,
      categoryCount: epokHealthCache?.categoryCount ?? 0,
    };
    return epokHealthCache;
  }
}

async function fetchUsigDatosUtiles(
  coords: Coordinates,
  force = false
): Promise<{
  info: UsigJurisdictionInfo | null;
  status: SourceHealthStatus;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
}> {
  const key = `${coords.lat.toFixed(3)},${coords.lng.toFixed(3)}`;
  const now = Date.now();
  const cached = usigCache.get(key);
  const usigTtl =
    cached?.status === 'ok' ? CACHE_TTL_MS : ERROR_RETRY_TTL_MS;
  if (!force && cached && now - cached.fetchedAtMs < usigTtl) {
    return cached;
  }

  const checkedAt = new Date().toISOString();
  try {
    const url = `${BA_DATA_URLS.usigDatosUtiles}?x=${encodeURIComponent(
      coords.lng.toFixed(6)
    )}&y=${encodeURIComponent(coords.lat.toFixed(6))}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(6000),
      headers: { Accept: 'application/json', 'User-Agent': 'AlertaEnTuBarrio/2.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = (await res.json()) as Record<string, unknown>;
    const info: UsigJurisdictionInfo = {
      comuna: cleanText(j.comuna),
      barrio: cleanText(j.barrio),
      comisariaVecinal: cleanText(j.comisaria_vecinal || j.comisaria),
      areaHospitalaria: cleanText(j.area_hospitalaria),
      regionSanitaria: cleanText(j.region_sanitaria),
      distritoEscolar: cleanText(j.distrito_escolar),
    };
    const entry = {
      info,
      status: 'ok' as const,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
    };
    usigCache.set(key, entry);
    return entry;
  } catch {
    const entry = {
      info: cached?.info ?? null,
      status: 'unavailable' as const,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: cached?.lastSuccessAt ?? null,
    };
    usigCache.set(key, entry);
    return entry;
  }
}

export async function queryCabaOpenDataForLocation(
  location: ResolvedLocation,
  force = false
): Promise<CabaOpenDataResult> {
  const fallbackCheckedAt = new Date().toISOString();
  const [
    ckanSettled,
    epokSettled,
    usigSettled,
    hospSettled,
    cesacSettled,
    eduSettled,
    comiSettled,
    culturaSettled,
    farmSettled,
    pvSettled,
  ] = await Promise.allSettled([
    checkBaDataCkanHealth(force),
    checkEpokHealth(force),
    fetchUsigDatosUtiles(location.coordinates, force),
    fetchCachedGeoJson('caba-hospitales', BA_DATA_URLS.hospitales, force),
    fetchCachedGeoJson('caba-cesac', BA_DATA_URLS.cesac, force),
    fetchCachedGeoJson('caba-educacion', BA_DATA_URLS.educacion, force),
    fetchCachedGeoJson('caba-comisarias', BA_DATA_URLS.comisarias, force),
    fetchCachedGeoJson('caba-cultura', BA_DATA_URLS.cultura, force),
    fetchCachedGeoJson('caba-farmacias', BA_DATA_URLS.farmacias, force),
    fetchCachedGeoJson('caba-puntos-verdes', BA_DATA_URLS.puntosVerdes, force),
  ]);

  const ckanHealth =
    ckanSettled.status === 'fulfilled'
      ? ckanSettled.value
      : {
          status: 'unavailable' as const,
          fetchedAtMs: Date.now(),
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: ckanHealthCache?.lastSuccessAt ?? null,
          datasetCount: ckanHealthCache?.datasetCount ?? 0,
        };
  const epokHealth =
    epokSettled.status === 'fulfilled'
      ? epokSettled.value
      : {
          status: 'unavailable' as const,
          fetchedAtMs: Date.now(),
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: epokHealthCache?.lastSuccessAt ?? null,
          categoryCount: epokHealthCache?.categoryCount ?? 0,
        };
  const usigRes =
    usigSettled.status === 'fulfilled'
      ? usigSettled.value
      : {
          info: null,
          status: 'unavailable' as const,
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: null,
        };
  const emptyGeo = {
    features: [] as GeoJsonFeature[],
    ok: false,
    stale: false,
    checkedAt: fallbackCheckedAt,
  };
  const hospRes = hospSettled.status === 'fulfilled' ? hospSettled.value : emptyGeo;
  const cesacRes = cesacSettled.status === 'fulfilled' ? cesacSettled.value : emptyGeo;
  const eduRes = eduSettled.status === 'fulfilled' ? eduSettled.value : emptyGeo;
  const comiRes = comiSettled.status === 'fulfilled' ? comiSettled.value : emptyGeo;
  const culturaRes = culturaSettled.status === 'fulfilled' ? culturaSettled.value : emptyGeo;
  const farmRes = farmSettled.status === 'fulfilled' ? farmSettled.value : emptyGeo;
  const pvRes = pvSettled.status === 'fulfilled' ? pvSettled.value : emptyGeo;

  const targetComunaNum =
    extractComunaNumber(usigRes.info?.comuna) ??
    extractComunaNumber(location.partidoName);
  const targetBarrioKey = normalizeKey(
    usigRes.info?.barrio || location.localidadName
  );
  const comunaDisplay = targetComunaNum
    ? `Comuna ${targetComunaNum}`
    : location.partidoName;

  const places: DirectoryPlace[] = [];

  const rankAndLimit = <T extends { exactBarrio: boolean; distKm: number }>(
    items: T[],
    limit: number
  ): T[] =>
    items
      .sort((a, b) => {
        if (a.exactBarrio !== b.exactBarrio) return a.exactBarrio ? -1 : 1;
        return a.distKm - b.distKm;
      })
      .slice(0, limit);

  // 1. Hospitales GCBA
  const hospCandidates: Array<{
    place: DirectoryPlace;
    exactBarrio: boolean;
    distKm: number;
  }> = [];
  for (const f of hospRes.features) {
    const p = f.properties ?? {};
    const m = matchesCabaJurisdiction(p, targetComunaNum, targetBarrioKey);
    if (!m.matches) continue;
    const coords = extractPointCoords(f);
    const name = cleanText(p.nombre) || 'Hospital Público GCBA';
    hospCandidates.push({
      exactBarrio: m.exactBarrio,
      distKm: coords ? haversineKm(location.coordinates, coords) : 99,
      place: {
        id: `badata-hosp-${cleanText(p.id) || hospCandidates.length}`,
        name,
        category: 'hospital',
        subcategory: cleanText(p.tipo) || 'Hospital público',
        description: [
          cleanText(p.especialid) ? `Especialidad: ${cleanText(p.especialid)}` : '',
          cleanText(p.atencion),
        ]
          .filter(Boolean)
          .join(' · ') || 'Hospital del sistema público de salud GCBA',
        addressLabel: cleanText(p.dirreccion ?? p.direccion) || comunaDisplay,
        localidadName: cleanText(p.barrio) || location.localidadName,
        partidoName: comunaDisplay,
        phone: cleanText(p.telefono) || undefined,
        coordinates: coords,
        verificationTier: 'official',
        sourceId: 'ba-data-gcba',
        sourceName: 'BA Data · Ministerio de Salud GCBA',
        sourceAgency: 'Ministerio de Salud (GCBA)',
        sourceUrl: 'https://data.buenosaires.gob.ar/dataset/hospitales',
        geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
        verifiedAt: '2026-11 (Padrón oficial GCBA)',
        lastCheckedAt: hospRes.checkedAt,
      },
    });
  }
  places.push(...rankAndLimit(hospCandidates, 8).map((x) => x.place));

  // 2. CeSACs GCBA
  const cesacCandidates: Array<{
    place: DirectoryPlace;
    exactBarrio: boolean;
    distKm: number;
  }> = [];
  for (const f of cesacRes.features) {
    const p = f.properties ?? {};
    const m = matchesCabaJurisdiction(p, targetComunaNum, targetBarrioKey);
    if (!m.matches) continue;
    const coords = extractPointCoords(f);
    cesacCandidates.push({
      exactBarrio: m.exactBarrio,
      distKm: coords ? haversineKm(location.coordinates, coords) : 99,
      place: {
        id: `badata-cesac-${cleanText(p.id) || cesacCandidates.length}`,
        name: cleanText(p.nombre) || 'CeSAC GCBA',
        category: 'centro_salud',
        subcategory: 'CeSAC · Atención primaria',
        description:
          cleanText(p.especialid) ||
          cleanText(p.area_progr) ||
          'Centro de Salud y Acción Comunitaria del GCBA',
        addressLabel: cleanText(p.direccion) || comunaDisplay,
        localidadName: cleanText(p.barrio) || location.localidadName,
        partidoName: comunaDisplay,
        phone: cleanText(p.telefono) || undefined,
        coordinates: coords,
        verificationTier: 'official',
        sourceId: 'ba-data-gcba',
        sourceName: 'BA Data · Ministerio de Salud GCBA (CeSAC)',
        sourceAgency: 'Ministerio de Salud (GCBA)',
        sourceUrl:
          'https://data.buenosaires.gob.ar/dataset/centros-salud-accion-comunitaria-cesac',
        geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
        verifiedAt: '2026-11 (Padrón oficial GCBA)',
        lastCheckedAt: cesacRes.checkedAt,
      },
    });
  }
  places.push(...rankAndLimit(cesacCandidates, 8).map((x) => x.place));

  // 3. Comisarías Policía de la Ciudad
  const comiCandidates: Array<{
    place: DirectoryPlace;
    exactBarrio: boolean;
    distKm: number;
  }> = [];
  for (const f of comiRes.features) {
    const p = f.properties ?? {};
    const m = matchesCabaJurisdiction(p, targetComunaNum, targetBarrioKey);
    if (!m.matches) continue;
    const coords = extractPointCoords(f);
    comiCandidates.push({
      exactBarrio: m.exactBarrio,
      distKm: coords ? haversineKm(location.coordinates, coords) : 99,
      place: {
        id: `badata-comi-${cleanText(p.id) || comiCandidates.length}`,
        name: cleanText(p.nombre) || 'Comisaría Policía de la Ciudad',
        category: 'seguridad',
        subcategory: 'Policía de la Ciudad',
        description: `Dependencia policial de la Ciudad Autónoma de Buenos Aires (${
          cleanText(p.barrio) || comunaDisplay
        })`,
        addressLabel: cleanText(p.direccion) || comunaDisplay,
        localidadName: cleanText(p.barrio) || location.localidadName,
        partidoName: comunaDisplay,
        phone: cleanText(p.telefonos) || undefined,
        coordinates: coords,
        verificationTier: 'official',
        sourceId: 'ba-data-gcba',
        sourceName: 'BA Data · Ministerio de Justicia y Seguridad GCBA',
        sourceAgency: 'Ministerio de Justicia y Seguridad (GCBA)',
        sourceUrl:
          'https://data.buenosaires.gob.ar/dataset/comisarias-policia-ciudad',
        geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
        verifiedAt: '2026-11 (Padrón oficial GCBA)',
        lastCheckedAt: comiRes.checkedAt,
      },
    });
  }
  places.push(...rankAndLimit(comiCandidates, 6).map((x) => x.place));

  // 4. Establecimientos Educativos GCBA (prioritize Gestión Estatal & nearest)
  const eduCandidates: Array<{
    place: DirectoryPlace;
    exactBarrio: boolean;
    distKm: number;
  }> = [];
  for (const f of eduRes.features) {
    const p = f.properties ?? {};
    if (normalizeKey(cleanText(p.gestion)) !== 'estatal') continue;
    const m = matchesCabaJurisdiction(p, targetComunaNum, targetBarrioKey);
    if (!m.matches) continue;
    const coords = extractPointCoords(f);
    eduCandidates.push({
      exactBarrio: m.exactBarrio,
      distKm: coords ? haversineKm(location.coordinates, coords) : 99,
      place: {
        id: `badata-edu-${cleanText(p.id) || eduCandidates.length}`,
        name: cleanText(p.nombre) || 'Establecimiento educativo',
        category: 'educacion',
        subcategory: cleanText(p.tipo) || 'Gestión Estatal',
        description: `${cleanText(p.nivel_moda) || 'Educación oficial'} · Gestión Estatal (${
          cleanText(p.dependenci) || 'MEGCBA'
        })`,
        addressLabel: cleanText(p.dirreccion ?? p.direccion) || comunaDisplay,
        localidadName: cleanText(p.barrio) || location.localidadName,
        partidoName: comunaDisplay,
        coordinates: coords,
        verificationTier: 'official',
        sourceId: 'ba-data-gcba',
        sourceName: 'BA Data · Ministerio de Educación GCBA',
        sourceAgency: 'Ministerio de Educación (GCBA)',
        sourceUrl:
          'https://data.buenosaires.gob.ar/dataset/establecimientos-educativos',
        geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
        verifiedAt: '2026-11 (Padrón oficial GCBA)',
        lastCheckedAt: eduRes.checkedAt,
      },
    });
  }
  places.push(...rankAndLimit(eduCandidates, 12).map((x) => x.place));

  // 5. Espacios Culturales GCBA
  const culturaCandidates: Array<{
    place: DirectoryPlace;
    exactBarrio: boolean;
    distKm: number;
  }> = [];
  for (const f of culturaRes.features) {
    const p = f.properties ?? {};
    const m = matchesCabaJurisdiction(p, targetComunaNum, targetBarrioKey);
    if (!m.matches) continue;
    const coords = extractPointCoords(f);
    const name = cleanText(p.ESTABLECIM) || 'Espacio cultural';
    const func = cleanText(p.FUNCION_PR) || 'Espacio cultural';
    culturaCandidates.push({
      exactBarrio: m.exactBarrio,
      distKm: coords ? haversineKm(location.coordinates, coords) : 99,
      place: {
        id: `badata-cult-${cleanText(p.fid) || culturaCandidates.length}`,
        name: titleCase(name),
        category: 'cultura',
        subcategory: titleCase(func),
        description: `${titleCase(func)}${
          cleanText(p.SUBCATEGOR) ? ` · ${titleCase(cleanText(p.SUBCATEGOR))}` : ''
        }`,
        addressLabel:
          titleCase(cleanText(p.DIRECCION) || comunaDisplay),
        localidadName:
          titleCase(cleanText(p.BARRIO)) || location.localidadName,
        partidoName: comunaDisplay,
        phone: cleanText(p.TELEFONO) || undefined,
        coordinates: coords,
        verificationTier: 'official',
        sourceId: 'ba-data-gcba',
        sourceName: 'BA Data · Ministerio de Cultura GCBA',
        sourceAgency: 'Ministerio de Cultura (GCBA)',
        sourceUrl: 'https://data.buenosaires.gob.ar/dataset/espacios-culturales',
        geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
        verifiedAt: '2026-06 (Padrón oficial GCBA)',
        lastCheckedAt: culturaRes.checkedAt,
      },
    });
  }
  places.push(...rankAndLimit(culturaCandidates, 10).map((x) => x.place));

  // 6. Farmacias GCBA
  const farmCandidates: Array<{
    place: DirectoryPlace;
    exactBarrio: boolean;
    distKm: number;
  }> = [];
  for (const f of farmRes.features) {
    const p = f.properties ?? {};
    const m = matchesCabaJurisdiction(p, targetComunaNum, targetBarrioKey);
    if (!m.matches) continue;
    const coords = extractPointCoords(f);
    const addr = [cleanText(p.calle_nomb), cleanText(p.altura)]
      .filter(Boolean)
      .join(' ');
    const farmName = cleanText(p.objeto) || 'Farmacia';
    const brand = detectPharmacyBrandLocal(farmName);
    farmCandidates.push({
      exactBarrio: m.exactBarrio,
      distKm: coords ? haversineKm(location.coordinates, coords) : 99,
      place: {
        id: `badata-farm-${farmCandidates.length}-${normalizeKey(
          cleanText(p.objeto)
        ).slice(0, 12)}`,
        name: farmName,
        category: 'farmacia',
        subcategory: brand ? `Cadena ${brand}` : 'Farmacia habilitada',
        brand,
        description: `Farmacia registrada en ${
          cleanText(p.barrio) || comunaDisplay
        } (BA Data)`,
        addressLabel: addr || comunaDisplay,
        localidadName: cleanText(p.barrio) || location.localidadName,
        partidoName: comunaDisplay,
        phone: cleanText(p.telefono) || undefined,
        coordinates: coords,
        verificationTier: 'official',
        sourceId: 'ba-data-gcba',
        sourceName: 'BA Data · Ministerio de Salud GCBA',
        sourceAgency: 'Ministerio de Salud (GCBA)',
        sourceUrl: 'https://data.buenosaires.gob.ar/dataset/farmacias',
        geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
        verifiedAt: '2026-11 (Padrón oficial GCBA)',
        lastCheckedAt: farmRes.checkedAt,
      },
    });
  }
  places.push(...rankAndLimit(farmCandidates, 40).map((x) => x.place));

  // 7. Puntos Verdes GCBA (Ambiente / Reciclaje)
  const pvCandidates: Array<{
    place: DirectoryPlace;
    exactBarrio: boolean;
    distKm: number;
  }> = [];
  for (const f of pvRes.features) {
    const p = f.properties ?? {};
    const m = matchesCabaJurisdiction(p, targetComunaNum, targetBarrioKey);
    const coords = extractPointCoords(f);
    const distKm = coords ? haversineKm(location.coordinates, coords) : 99;
    if (!m.matches && distKm > 3.5) continue;
    pvCandidates.push({
      exactBarrio: m.exactBarrio,
      distKm,
      place: {
        id: `badata-pv-${cleanText(p.id) || pvCandidates.length}`,
        name: cleanText(p.nombre) || 'Punto Verde GCBA',
        category: 'espacio_verde',
        subcategory: `Punto Verde · ${cleanText(p.tipo) || 'Reciclaje'}`,
        description: cleanText(p.materiales)
          ? `Recepción de reciclables: ${cleanText(p.materiales)}.`
          : 'Punto Verde oficial de la Agencia de Protección Ambiental GCBA.',
        addressLabel: cleanText(p.direccion) || comunaDisplay,
        localidadName: cleanText(p.barrio) || location.localidadName,
        partidoName: comunaDisplay,
        hoursLabel: cleanText(p.horario) || undefined,
        coordinates: coords,
        verificationTier: 'official',
        sourceId: 'ba-data-gcba',
        sourceName: 'BA Data · Agencia de Protección Ambiental GCBA',
        sourceAgency: 'Agencia de Protección Ambiental (GCBA)',
        sourceUrl: 'https://data.buenosaires.gob.ar/dataset/puntos-verdes',
        geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
        verifiedAt: 'Padrón oficial APRA GCBA',
        lastCheckedAt: pvRes.checkedAt,
      },
    });
  }
  places.push(...rankAndLimit(pvCandidates, 6).map((x) => x.place));

  const geoResults = [
    hospRes,
    cesacRes,
    eduRes,
    comiRes,
    culturaRes,
    farmRes,
    pvRes,
  ];
  const geoOkCount = geoResults.filter((r) => r.ok).length;
  const anyGeoOk = geoOkCount > 0;
  const allGeoOk = geoOkCount === 7;
  const anyGeoStale = geoResults.some((r) => r.stale);
  const baStatus: SourceHealthStatus =
    !anyGeoOk && ckanHealth.status !== 'ok'
      ? 'unavailable'
      : allGeoOk && !anyGeoStale
      ? 'ok'
      : 'degraded';

  return {
    places,
    usigInfo: usigRes.info,
    baDataStatus: baStatus,
    baDataLastCheckedAt: ckanHealth.lastCheckedAt,
    baDataLastSuccessAt:
      ckanHealth.lastSuccessAt ?? (anyGeoOk ? hospRes.checkedAt : null),
    baDataNote:
      baStatus === 'ok'
        ? `BA Data GCBA operativo (${places.length} registros filtrados para ${comunaDisplay} · ${location.localidadName} entre hospitales, CeSAC, escuelas, comisarías, cultura, farmacias y puntos verdes).`
        : baStatus === 'degraded'
        ? anyGeoStale
          ? `BA Data GCBA usando copia en caché en alguno de sus datasets tras error temporal de red (${geoOkCount}/7 datasets disponibles; ${places.length} registros para ${comunaDisplay} · ${location.localidadName}).`
          : `BA Data GCBA con consulta parcial (${geoOkCount}/7 datasets GeoJSON respondieron; ${places.length} registros cargados para ${comunaDisplay} · ${location.localidadName}).`
        : 'No se pudo consultar el portal de datos abiertos BA Data (GCBA).',
    usigStatus: usigRes.status,
    usigLastCheckedAt: usigRes.lastCheckedAt,
    usigLastSuccessAt: usigRes.lastSuccessAt,
    usigNote:
      usigRes.status === 'ok' && usigRes.info
        ? `USIG GCBA operativo: ${usigRes.info.barrio || location.localidadName} · ${usigRes.info.comuna} · ${usigRes.info.areaHospitalaria}.`
        : 'API pública USIG GCBA temporalmente sin respuesta.',
    epokStatus: epokHealth.status,
    epokLastCheckedAt: epokHealth.lastCheckedAt,
    epokLastSuccessAt: epokHealth.lastSuccessAt,
    epokCategoryCount: epokHealth.categoryCount,
    epokNote:
      epokHealth.status === 'ok'
        ? `API EPOK GCBA operativa (${epokHealth.categoryCount} categorías temáticas de objetos geográficos disponibles sin credenciales).`
        : 'API EPOK GCBA temporalmente sin respuesta.',
  };
}
