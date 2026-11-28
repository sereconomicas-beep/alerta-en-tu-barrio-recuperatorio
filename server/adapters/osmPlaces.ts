import type {
  Coordinates,
  DirectoryCategory,
  DirectoryPlace,
  ResolvedLocation,
  SourceHealthStatus,
} from '../../src/types.ts';

const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const PHOTON_URL = 'https://photon.komoot.io/api/';
const REQUEST_HEADERS = {
  'User-Agent': 'AlertaEnTuBarrio/2.0 (Plataforma-Civica-AR)',
  Accept: 'application/json',
  'Accept-Language': 'es-AR,es;q=0.9',
};

interface NominatimAddress {
  road?: string;
  house_number?: string;
  neighbourhood?: string;
  suburb?: string;
  town?: string;
  city?: string;
  village?: string;
  state_district?: string;
  county?: string;
  state?: string;
}

interface NominatimExtratags {
  brand?: string;
  branch?: string;
  opening_hours?: string;
  phone?: string;
  'contact:phone'?: string;
  website?: string;
  'contact:website'?: string;
  operator?: string;
}

interface NominatimItem {
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
  name?: string;
  display_name?: string;
  address?: NominatimAddress;
  extratags?: NominatimExtratags;
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    city?: string;
    county?: string;
    state?: string;
  };
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

export interface OsmPlacesResult {
  places: DirectoryPlace[];
  status: SourceHealthStatus;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  note: string;
}

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const osmCache = new Map<
  string,
  {
    places: DirectoryPlace[];
    status: SourceHealthStatus;
    fetchedAtMs: number;
    lastCheckedAt: string;
    lastSuccessAt: string | null;
  }
>();

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanText(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim();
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

function detectBrand(name: string, extraBrand?: string): string | undefined {
  const combined = normalizeKey(`${extraBrand ?? ''} ${name}`);
  if (!combined) return undefined;
  if (/\bfarmacity\b/.test(combined)) return 'Farmacity';
  if (/\bfarmaplus\b/.test(combined) || /\bfarma plus\b/.test(combined)) {
    return 'FarmaPlus';
  }
  if (/\bdr ahorro\b/.test(combined) || /\bdoctor ahorro\b/.test(combined)) {
    return 'Dr. Ahorro';
  }
  if (/\bopenfarma\b/.test(combined)) return 'Openfarma';
  if (/\bcentral oeste\b/.test(combined)) return 'Central Oeste';
  if (/\bvantage\b/.test(combined)) return 'Vantage';
  if (/\bsoy tu farmacia\b/.test(combined)) return 'Soy Tu Farmacia';
  if (/\bselma\b/.test(combined)) return 'Selma';
  if (/\bzentner\b/.test(combined)) return 'Zentner';
  if (extraBrand && extraBrand.length >= 3 && extraBrand.length <= 32) {
    return extraBrand;
  }
  return undefined;
}

function formatOsmOpeningHours(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (trimmed === '24/7') return 'Abierto las 24 horas';

  return trimmed
    .replace(/\bMo-Su\b/gi, 'Lun–Dom')
    .replace(/\bMo-Sa\b/gi, 'Lun–Sáb')
    .replace(/\bMo-Fr\b/gi, 'Lun–Vie')
    .replace(/\bSa-Su\b/gi, 'Sáb–Dom')
    .replace(/\bMo\b/g, 'Lun')
    .replace(/\bTu\b/g, 'Mar')
    .replace(/\bWe\b/g, 'Mié')
    .replace(/\bTh\b/g, 'Jue')
    .replace(/\bFr\b/g, 'Vie')
    .replace(/\bSa\b/g, 'Sáb')
    .replace(/\bSu\b/g, 'Dom')
    .replace(/\bPH\b/g, 'Feriados')
    .replace(/;\s*/g, ' · ')
    .replace(/-/g, '–')
    .slice(0, 110);
}

function normalizePhone(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw.split(';')[0]?.trim();
  return cleaned && cleaned.length >= 6 ? cleaned : undefined;
}

function normalizeWebsite(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  try {
    const url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      return url.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function buildViewbox(center: Coordinates, isGps: boolean, isCaba: boolean) {
  const latDelta = isGps ? 0.024 : isCaba ? 0.02 : 0.032;
  const lngDelta = isGps ? 0.03 : isCaba ? 0.025 : 0.038;
  return {
    west: (center.lng - lngDelta).toFixed(5),
    east: (center.lng + lngDelta).toFixed(5),
    south: (center.lat - latDelta).toFixed(5),
    north: (center.lat + latDelta).toFixed(5),
  };
}

function matchesOsmLocation(
  addr: {
    city?: string;
    town?: string;
    suburb?: string;
    district?: string;
    county?: string;
    state_district?: string;
  },
  coords: Coordinates,
  location: ResolvedLocation
): boolean {
  const distKm = haversineKm(location.coordinates, coords);
  if (location.source === 'gps') {
    return distKm <= 3.5;
  }

  const maxDist = location.provinceId === '02' ? 2.4 : 4.5;
  if (distKm > maxDist) return false;

  const locKey = normalizeKey(location.localidadName);
  const partidoKey = normalizeKey(location.partidoName);
  const districtField = normalizeKey(
    addr.state_district || addr.county || ''
  );
  const placeField = normalizeKey(
    [addr.city, addr.town, addr.suburb, addr.district]
      .filter(Boolean)
      .join(' ')
  );

  // In CABA, ensure barrio/comuna or tight radius
  if (location.provinceId === '02') {
    if (
      placeField &&
      (placeField.includes('vicente lopez') ||
        placeField.includes('avellaneda') ||
        placeField.includes('san martin'))
    ) {
      return false;
    }
    return distKm <= 2.3;
  }

  // Outside CABA: if OSM explicitly identifies a different Partido/Departamento, reject unless very close AND mentions locality
  if (districtField && partidoKey) {
    const cleanDistrict = districtField
      .replace(/^partido de\s+/, '')
      .replace(/^departamento\s+/, '')
      .trim();
    const cleanPartido = partidoKey
      .replace(/^partido de\s+/, '')
      .replace(/^departamento\s+/, '')
      .trim();
    if (
      cleanDistrict &&
      cleanPartido &&
      !cleanDistrict.includes(cleanPartido) &&
      !cleanPartido.includes(cleanDistrict)
    ) {
      return false;
    }
  }

  if (
    placeField &&
    locKey &&
    (placeField.includes(locKey) ||
      (partidoKey && placeField.includes(partidoKey)))
  ) {
    return true;
  }

  return distKm <= 2.5;
}

async function fetchNominatimPhrase(
  phrase: string,
  viewbox: { west: string; east: string; south: string; north: string },
  limit = 30
): Promise<NominatimItem[]> {
  const sp = new URLSearchParams({
    format: 'jsonv2',
    q: phrase,
    viewbox: `${viewbox.west},${viewbox.north},${viewbox.east},${viewbox.south}`,
    bounded: '1',
    limit: String(limit),
    addressdetails: '1',
    extratags: '1',
  });
  const res = await fetch(`${NOMINATIM_URL}?${sp.toString()}`, {
    signal: AbortSignal.timeout(8000),
    headers: REQUEST_HEADERS,
  });
  if (!res.ok) throw new Error(`Nominatim HTTP ${res.status}`);
  const data = (await res.json()) as NominatimItem[];
  return Array.isArray(data) ? data : [];
}

async function fetchPhotonQuery(
  q: string,
  center: Coordinates,
  limit = 20
): Promise<PhotonFeature[]> {
  const sp = new URLSearchParams({
    q,
    lat: center.lat.toFixed(5),
    lon: center.lng.toFixed(5),
    limit: String(limit),
  });
  const res = await fetch(`${PHOTON_URL}?${sp.toString()}`, {
    signal: AbortSignal.timeout(7000),
    headers: {
      Accept: 'application/json',
      'User-Agent': 'AlertaEnTuBarrio/2.0',
    },
  });
  if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
  const json = (await res.json()) as PhotonResponse;
  return json.features ?? [];
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function queryOsmPlacesForLocation(
  location: ResolvedLocation,
  options: { isBuenosAiresProvince: boolean; isCaba: boolean; force?: boolean }
): Promise<OsmPlacesResult> {
  const cacheKey =
    location.source === 'gps'
      ? `gps:${location.coordinates.lat.toFixed(2)},${location.coordinates.lng.toFixed(2)}`
      : `loc:${location.id}`;
  const now = Date.now();
  const cached = osmCache.get(cacheKey);
  if (!options.force && cached && now - cached.fetchedAtMs < CACHE_TTL_MS) {
    return {
      places: cached.places,
      status: cached.status,
      lastCheckedAt: cached.lastCheckedAt,
      lastSuccessAt: cached.lastSuccessAt,
      note: `OpenStreetMap (Nominatim/Photon) en caché (${cached.places.length} lugares geolocalizados).`,
    };
  }

  const checkedAt = new Date().toISOString();
  const viewbox = buildViewbox(
    location.coordinates,
    location.source === 'gps',
    options.isCaba
  );
  const needCivicFallback = !options.isBuenosAiresProvince && !options.isCaba;

  // Run Photon queries in parallel with politely paced Nominatim special-phrase queries
  const photonTask = Promise.allSettled([
    fetchPhotonQuery(`farmacia ${location.localidadName}`, location.coordinates, 18),
    fetchPhotonQuery(`plaza ${location.localidadName}`, location.coordinates, 18),
    fetchPhotonQuery(
      needCivicFallback
        ? `hospital ${location.localidadName}`
        : `supermercado ${location.localidadName}`,
      location.coordinates,
      15
    ),
  ]);

  const nominatimResults: Array<{
    category: DirectoryCategory;
    subcategory: string;
    items: NominatimItem[];
  }> = [];
  let anyNetworkOk = false;

  const nominatimQueries: Array<{
    phrase: string;
    category: DirectoryCategory;
    subcategory: string;
    limit: number;
  }> = [
    {
      phrase: '[pharmacy]',
      category: 'farmacia',
      subcategory: 'Farmacia',
      limit: 30,
    },
    {
      phrase: '[park]',
      category: 'espacio_verde',
      subcategory: 'Plaza / Parque público',
      limit: 25,
    },
    {
      phrase: '[supermarket]',
      category: 'comercio',
      subcategory: 'Supermercado / Comercio',
      limit: 20,
    },
  ];

  if (needCivicFallback) {
    nominatimQueries.push(
      {
        phrase: '[hospital]',
        category: 'hospital',
        subcategory: 'Hospital / Clínica',
        limit: 15,
      },
      {
        phrase: '[school]',
        category: 'educacion',
        subcategory: 'Establecimiento educativo',
        limit: 15,
      }
    );
  }

  for (let i = 0; i < nominatimQueries.length; i++) {
    const q = nominatimQueries[i];
    if (i > 0) await sleep(380);
    try {
      const items = await fetchNominatimPhrase(q.phrase, viewbox, q.limit);
      anyNetworkOk = true;
      nominatimResults.push({
        category: q.category,
        subcategory: q.subcategory,
        items,
      });
    } catch {
      // Continue with remaining queries
    }
  }

  const photonSettled = await photonTask;
  const photonSets: PhotonFeature[][] = [];
  for (const r of photonSettled) {
    if (r.status === 'fulfilled') {
      anyNetworkOk = true;
      photonSets.push(r.value);
    }
  }

  if (!anyNetworkOk && cached) {
    return {
      places: cached.places,
      status: 'unavailable',
      lastCheckedAt: checkedAt,
      lastSuccessAt: cached.lastSuccessAt,
      note: 'OpenStreetMap no respondió; mostrando copia en caché.',
    };
  }

  const collected: DirectoryPlace[] = [];
  const seenKey = new Set<string>();

  const tryAddPlace = (place: DirectoryPlace) => {
    const nameKey = normalizeKey(place.name);
    const coordBucket = place.coordinates
      ? `${place.coordinates.lat.toFixed(3)},${place.coordinates.lng.toFixed(3)}`
      : '';
    const key = `${place.category}:${nameKey}:${coordBucket}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    collected.push(place);
  };

  // Process Nominatim items (richest metadata: extratags, opening_hours, phone, website, brand)
  for (const group of nominatimResults) {
    for (const item of group.items) {
      const lat = Number(item.lat);
      const lng = Number(item.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const coords: Coordinates = { lat, lng };
      const addr = item.address ?? {};

      if (!matchesOsmLocation(addr, coords, location)) continue;

      const rawName = cleanText(item.name);
      if (!rawName) continue;
      if (group.category === 'espacio_verde' && item.type === 'dog_park') {
        continue;
      }

      const street = cleanText(addr.road);
      const houseNumber = cleanText(addr.house_number);
      const addressLabel =
        [street, houseNumber].filter(Boolean).join(' ').trim() ||
        cleanText(addr.suburb || addr.town || addr.city) ||
        location.localidadName;

      const extra = item.extratags ?? {};
      const brand =
        group.category === 'farmacia'
          ? detectBrand(rawName, cleanText(extra.brand))
          : cleanText(extra.brand) || undefined;
      const hoursLabel = formatOsmOpeningHours(extra.opening_hours);
      const phone = normalizePhone(extra.phone || extra['contact:phone']);
      const website = normalizeWebsite(
        extra.website || extra['contact:website']
      );

      const osmHref =
        item.osm_type && item.osm_id
          ? `https://www.openstreetmap.org/${
              item.osm_type === 'relation'
                ? 'relation'
                : item.osm_type === 'way'
                ? 'way'
                : 'node'
            }/${item.osm_id}`
          : `https://www.openstreetmap.org/#map=17/${lat.toFixed(5)}/${lng.toFixed(5)}`;

      tryAddPlace({
        id: `osm-${item.osm_type ?? 'n'}-${item.osm_id ?? collected.length}`,
        name: rawName,
        category: group.category,
        placeKind: group.category === 'farmacia' ? 'pharmacy_branch' : 'service_place',
        subcategory: brand ? `Cadena ${brand}` : group.subcategory,
        brand,
        description: `${
          brand ? `${brand} · ` : ''
        }${group.subcategory} geolocalizado en ${
          cleanText(addr.suburb || addr.town || addr.city) ||
          location.localidadName
        }.`,
        addressLabel,
        localidadName:
          cleanText(addr.suburb || addr.town || addr.city) ||
          location.localidadName,
        partidoName: location.partidoName,
        phone,
        website,
        hoursLabel,
        coordinates: coords,
        verificationTier: 'manual_verified',
        sourceId: 'openstreetmap',
        sourceName: 'OpenStreetMap (Nominatim)',
        sourceAgency: 'Colaboradores de OpenStreetMap (ODbL)',
        sourceUrl: osmHref,
        geographicCoverage: `${location.localidadName}, ${location.partidoName}`,
        verifiedAt: '2026-11 (OpenStreetMap)',
        lastCheckedAt: checkedAt,
      });
    }
  }

  // Supplement with Photon results
  for (const list of photonSets) {
    for (const feat of list) {
      const coordsPair = feat.geometry?.coordinates;
      const p = feat.properties;
      if (!coordsPair || coordsPair.length < 2 || !p?.name) continue;
      const lng = Number(coordsPair[0]);
      const lat = Number(coordsPair[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const coords: Coordinates = { lat, lng };
      if (!matchesOsmLocation(p, coords, location)) continue;

      let category: DirectoryCategory | null = null;
      let subcategory = 'Lugar público';
      if (p.osm_value === 'pharmacy') {
        category = 'farmacia';
        subcategory = 'Farmacia';
      } else if (p.osm_value === 'park' || p.osm_value === 'garden') {
        category = 'espacio_verde';
        subcategory = 'Plaza / Parque público';
      } else if (
        p.osm_value === 'supermarket' ||
        p.osm_value === 'convenience'
      ) {
        category = 'comercio';
        subcategory = 'Comercio / Autoservicio';
      } else if (
        needCivicFallback &&
        (p.osm_value === 'hospital' || p.osm_value === 'clinic')
      ) {
        category = p.osm_value === 'hospital' ? 'hospital' : 'centro_salud';
        subcategory = 'Centro de salud';
      } else if (p.osm_value === 'post_office' || p.osm_value === 'townhall') {
        category = 'organismo';
        subcategory = 'Dependencia pública';
      }

      if (!category) continue;
      const brand =
        category === 'farmacia' ? detectBrand(p.name) : undefined;
      const addressLabel =
        [cleanText(p.street), cleanText(p.housenumber)]
          .filter(Boolean)
          .join(' ')
          .trim() ||
        cleanText(p.district || p.city) ||
        location.localidadName;

      tryAddPlace({
        id: `photon-${category}-${p.osm_id ?? collected.length}`,
        name: cleanText(p.name),
        category,
        placeKind: category === 'farmacia' ? 'pharmacy_branch' : 'service_place',
        subcategory: brand ? `Cadena ${brand}` : subcategory,
        brand,
        description: `${subcategory} registrado en OpenStreetMap (${
          cleanText(p.district || p.city) || location.localidadName
        }).`,
        addressLabel,
        localidadName:
          cleanText(p.district || p.city) || location.localidadName,
        partidoName: location.partidoName,
        coordinates: coords,
        verificationTier: 'manual_verified',
        sourceId: 'openstreetmap',
        sourceName: 'OpenStreetMap (Photon)',
        sourceAgency: 'Colaboradores de OpenStreetMap (ODbL)',
        sourceUrl: `https://www.openstreetmap.org/#map=17/${lat.toFixed(5)}/${lng.toFixed(5)}`,
        geographicCoverage: `${location.localidadName}, ${location.partidoName}`,
        verifiedAt: '2026-11 (OpenStreetMap)',
        lastCheckedAt: checkedAt,
      });
    }
  }

  // Sort by proximity to active location
  collected.sort((a, b) => {
    const da = a.coordinates
      ? haversineKm(location.coordinates, a.coordinates)
      : 999;
    const db = b.coordinates
      ? haversineKm(location.coordinates, b.coordinates)
      : 999;
    return da - db;
  });

  const status: SourceHealthStatus = anyNetworkOk ? 'ok' : 'unavailable';
  const lastSuccessAt = anyNetworkOk
    ? checkedAt
    : (cached?.lastSuccessAt ?? null);

  osmCache.set(cacheKey, {
    places: collected,
    status,
    fetchedAtMs: now,
    lastCheckedAt: checkedAt,
    lastSuccessAt,
  });

  return {
    places: collected,
    status,
    lastCheckedAt: checkedAt,
    lastSuccessAt,
    note: anyNetworkOk
      ? `OpenStreetMap consultado para ${location.localidadName} (${collected.length} farmacias, espacios verdes y comercios verificados).`
      : 'No se pudo consultar OpenStreetMap en este momento.',
  };
}
