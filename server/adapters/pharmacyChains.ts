import type {
  Coordinates,
  DirectoryCategory,
  DirectoryPlace,
  DirectoryPlaceKind,
  ResolvedLocation,
  SourceHealthStatus,
} from '../../src/types.ts';

interface VtexBusinessHour {
  DayOfWeek?: number;
  OpeningTime?: string;
  ClosingTime?: string;
}

interface VtexPickupItem {
  distance?: number;
  pickupPoint?: {
    id?: string;
    friendlyName?: string;
    additionalInfo?: string;
    instructions?: string;
    address?: {
      postalCode?: string;
      street?: string;
      number?: string;
      neighborhood?: string;
      city?: string;
      state?: string;
      geoCoordinates?: [number, number];
    };
    businessHours?: VtexBusinessHour[];
  };
}

interface VtexPickupResponse {
  items?: VtexPickupItem[];
}

interface ChainDefinition {
  id: string;
  brand: string;
  endpointBase: string;
  locatorUrl: string;
  sourceName: string;
  classifyPoint: (
    friendlyName: string,
    id: string
  ) => {
    category: DirectoryCategory;
    placeKind: DirectoryPlaceKind;
    brand: string;
    subcategory: string;
    isOnlinePickup: boolean;
  };
}

const PICKUP_POINT_RE =
  /\b(pickit|andreani|correo|oca|locker|hop|bind|punto\s*de\s*retiro|retiro\s*en\s*sucursal\s*bancaria)\b/i;

const CHAINS: ChainDefinition[] = [
  {
    id: 'farmacity',
    brand: 'Farmacity',
    endpointBase: 'https://www.farmacity.com/api/checkout/pub/pickup-points',
    locatorUrl: 'https://www.farmacity.com/sucursales',
    sourceName: 'Farmacity · Localizador oficial',
    classifyPoint: (friendlyName) => {
      if (PICKUP_POINT_RE.test(friendlyName)) {
        return {
          category: 'comercio',
          placeKind: 'pickup_point',
          brand: 'Farmacity',
          subcategory: 'Punto de retiro de pedidos online (no es farmacia)',
          isOnlinePickup: true,
        };
      }
      if (/\bsimplicity\b/i.test(friendlyName)) {
        return {
          category: 'comercio',
          placeKind: 'service_place',
          brand: 'Simplicity',
          subcategory: 'Tienda Simplicity (perfumería y cuidado personal)',
          isOnlinePickup: false,
        };
      }
      if (/\b(get the look|the food market)\b/i.test(friendlyName)) {
        return {
          category: 'comercio',
          placeKind: 'service_place',
          brand: 'Farmacity',
          subcategory: 'Comercio minorista (no farmacia)',
          isOnlinePickup: false,
        };
      }
      return {
        category: 'farmacia',
        placeKind: 'pharmacy_branch',
        brand: 'Farmacity',
        subcategory: 'Sucursal física Farmacity',
        isOnlinePickup: false,
      };
    },
  },
  {
    id: 'farmaonline',
    brand: 'Farmaonline',
    endpointBase: 'https://www.farmaonline.com/api/checkout/pub/pickup-points',
    locatorUrl: 'https://www.farmaonline.com/',
    sourceName: 'Farmaonline · Red de farmacias y puntos de retiro',
    classifyPoint: (friendlyName) => {
      if (PICKUP_POINT_RE.test(friendlyName)) {
        return {
          category: 'comercio',
          placeKind: 'pickup_point',
          brand: 'Farmaonline',
          subcategory: 'Punto de retiro de pedidos online (no es farmacia)',
          isOnlinePickup: true,
        };
      }
      return {
        category: 'farmacia',
        placeKind: 'pharmacy_branch',
        brand: 'Farmaonline',
        subcategory: 'Sucursal física adherida Farmaonline',
        isOnlinePickup: false,
      };
    },
  },
  {
    id: 'farmaplus',
    brand: 'FarmaPlus',
    endpointBase: 'https://www.farmaplus.com.ar/api/checkout/pub/pickup-points',
    locatorUrl: 'https://www.farmaplus.com.ar/sucursales',
    sourceName: 'FarmaPlus · Localizador oficial',
    classifyPoint: (friendlyName) => {
      if (PICKUP_POINT_RE.test(friendlyName)) {
        return {
          category: 'comercio',
          placeKind: 'pickup_point',
          brand: 'FarmaPlus',
          subcategory: 'Punto de retiro de pedidos online (no es farmacia)',
          isOnlinePickup: true,
        };
      }
      return {
        category: 'farmacia',
        placeKind: 'pharmacy_branch',
        brand: 'FarmaPlus',
        subcategory: 'Sucursal física FarmaPlus',
        isOnlinePickup: false,
      };
    },
  },
  {
    id: 'simplicity',
    brand: 'Simplicity',
    endpointBase: 'https://www.simplicity.com.ar/api/checkout/pub/pickup-points',
    locatorUrl: 'https://www.simplicity.com.ar/sucursales',
    sourceName: 'Simplicity · Localizador oficial',
    classifyPoint: (friendlyName) => {
      if (PICKUP_POINT_RE.test(friendlyName)) {
        return {
          category: 'comercio',
          placeKind: 'pickup_point',
          brand: 'Simplicity',
          subcategory: 'Punto de retiro de pedidos online (no es farmacia)',
          isOnlinePickup: true,
        };
      }
      return {
        category: 'comercio',
        placeKind: 'service_place',
        brand: 'Simplicity',
        subcategory: 'Perfumería y cuidado personal',
        isOnlinePickup: false,
      };
    },
  },
];

export interface PharmacyChainsResult {
  places: DirectoryPlace[];
  status: SourceHealthStatus;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  note: string;
}

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const chainCache = new Map<
  string,
  {
    rawByChain: Map<string, VtexPickupItem[]>;
    okAny: boolean;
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

function titleCaseClean(raw: string): string {
  if (raw === raw.toUpperCase() && raw.length > 4) {
    return raw
      .toLowerCase()
      .replace(/(^|\s|\/|\.|-)([a-záéíóúñ])/g, (m) => m.toUpperCase())
      .trim();
  }
  return raw;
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

const DAY_NAMES_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

function formatTimeHM(raw: string | undefined): string {
  if (!raw) return '';
  const m = raw.match(/^(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : '';
}

function formatBusinessHours(hours?: VtexBusinessHour[]): string | undefined {
  if (!hours || hours.length === 0) return undefined;

  const byDay = new Map<number, string>();
  for (const h of hours) {
    if (typeof h.DayOfWeek !== 'number' || h.DayOfWeek < 0 || h.DayOfWeek > 6) {
      continue;
    }
    const open = formatTimeHM(h.OpeningTime);
    const close = formatTimeHM(h.ClosingTime);
    if (!open || !close || (open === '00:00' && close === '00:00')) continue;
    byDay.set(h.DayOfWeek, `${open}–${close}`);
  }

  if (byDay.size === 0) return undefined;

  const orderedDays = [1, 2, 3, 4, 5, 6, 0];
  const segments: Array<{ days: number[]; range: string }> = [];

  for (const day of orderedDays) {
    const range = byDay.get(day);
    if (!range) continue;
    const prev = segments[segments.length - 1];
    if (prev && prev.range === range) {
      prev.days.push(day);
    } else {
      segments.push({ days: [day], range });
    }
  }

  if (segments.length === 0) return undefined;
  if (segments.length === 1 && segments[0].days.length === 7) {
    return `Todos los días ${segments[0].range}`;
  }

  return segments
    .map((seg) => {
      if (seg.days.length === 1) {
        return `${DAY_NAMES_SHORT[seg.days[0]]} ${seg.range}`;
      }
      if (seg.days.length === 2) {
        return `${DAY_NAMES_SHORT[seg.days[0]]} y ${DAY_NAMES_SHORT[seg.days[1]]} ${seg.range}`;
      }
      return `${DAY_NAMES_SHORT[seg.days[0]]}–${DAY_NAMES_SHORT[seg.days[seg.days.length - 1]]} ${seg.range}`;
    })
    .join(' · ');
}

function matchesLocationScope(
  addr: NonNullable<NonNullable<VtexPickupItem['pickupPoint']>['address']>,
  branchCoords: Coordinates,
  location: ResolvedLocation
): boolean {
  const distKm = haversineKm(location.coordinates, branchCoords);

  if (location.source === 'gps') {
    return distKm <= 3.5;
  }

  const cityKey = normalizeKey(addr.city ?? '');
  const hoodKey = normalizeKey(addr.neighborhood ?? '');
  const stateKey = normalizeKey(addr.state ?? '');
  const locKey = normalizeKey(location.localidadName);
  const partidoKey = normalizeKey(location.partidoName);
  const isCaba = location.provinceId === '02';

  if (isCaba) {
    const inCabaState =
      stateKey.includes('caba') ||
      stateKey.includes('capital federal') ||
      stateKey.includes('ciudad autonoma') ||
      cityKey.includes('ciudad autonoma') ||
      cityKey.includes('caba') ||
      cityKey.includes('capital federal') ||
      cityKey === 'buenos aires';

    if (!inCabaState && distKm > 1.5) return false;
    if (hoodKey && locKey && (hoodKey.includes(locKey) || locKey.includes(hoodKey))) {
      return distKm <= 4.5;
    }
    return distKm <= 2.4;
  }

  const matchesLocalidad =
    Boolean(locKey) &&
    ((cityKey && (cityKey.includes(locKey) || locKey.includes(cityKey))) ||
      (hoodKey && (hoodKey.includes(locKey) || locKey.includes(hoodKey))));

  const matchesPartido =
    Boolean(partidoKey) &&
    ((cityKey && (cityKey.includes(partidoKey) || partidoKey.includes(cityKey))) ||
      (hoodKey && (hoodKey.includes(partidoKey) || partidoKey.includes(hoodKey))));

  if (matchesLocalidad) {
    return distKm <= 10;
  }
  if (matchesPartido) {
    return distKm <= 5.5;
  }

  return distKm <= 1.8 && (!cityKey || cityKey === 'gba' || cityKey === 'buenos aires');
}

function formatDisplayName(
  rawName: string,
  brand: string,
  isOnlinePickup: boolean,
  category: DirectoryCategory
): string {
  const cleaned = titleCaseClean(
    rawName
      .replace(/\s*\(retiro.*?\)/gi, '')
      .replace(/\s*-\s*receta digital/gi, '')
      .replace(/\s*express\b/gi, '')
      .replace(/\s*\[[^\]]+\]/g, '')
      .trim()
  );

  if (isOnlinePickup) {
    return `Punto de retiro ${brand} · ${cleaned}`;
  }
  if (category === 'farmacia' && brand === 'Farmaonline') {
    return cleaned;
  }
  if (!cleaned.toLowerCase().includes(brand.toLowerCase())) {
    return `${brand} · ${cleaned}`;
  }
  return cleaned;
}

export async function queryPharmacyChainsForLocation(
  location: ResolvedLocation,
  force = false
): Promise<PharmacyChainsResult> {
  const gridKey = `${location.coordinates.lat.toFixed(2)},${location.coordinates.lng.toFixed(2)}`;
  const now = Date.now();
  const cached = chainCache.get(gridKey);

  let rawByChain: Map<string, VtexPickupItem[]>;
  let okAny = false;
  let checkedAt = new Date().toISOString();
  let lastSuccessAt: string | null = cached?.lastSuccessAt ?? null;

  if (!force && cached && now - cached.fetchedAtMs < CACHE_TTL_MS) {
    rawByChain = cached.rawByChain;
    okAny = cached.okAny;
    checkedAt = cached.lastCheckedAt;
  } else {
    rawByChain = new Map<string, VtexPickupItem[]>();
    const geoParam = `${location.coordinates.lng.toFixed(5)};${location.coordinates.lat.toFixed(5)}`;

    const results = await Promise.allSettled(
      CHAINS.map(async (chain) => {
        const res = await fetch(
          `${chain.endpointBase}?geoCoordinates=${encodeURIComponent(geoParam)}`,
          {
            signal: AbortSignal.timeout(7000),
            headers: {
              Accept: 'application/json',
              'User-Agent': 'AlertaEnTuBarrio/2.0',
            },
          }
        );
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const json = (await res.json()) as VtexPickupResponse;
        return { id: chain.id, items: json.items ?? [] };
      })
    );

    for (const r of results) {
      if (r.status === 'fulfilled') {
        okAny = true;
        rawByChain.set(r.value.id, r.value.items);
      }
    }

    if (okAny) {
      lastSuccessAt = checkedAt;
    } else if (cached) {
      rawByChain = cached.rawByChain;
      okAny = cached.okAny;
    }

    chainCache.set(gridKey, {
      rawByChain,
      okAny,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt,
    });
  }

  const places: DirectoryPlace[] = [];
  const seenKeys = new Set<string>();

  for (const chain of CHAINS) {
    const items = rawByChain.get(chain.id) ?? [];
    const matched: Array<{ place: DirectoryPlace; distKm: number }> = [];

    for (const item of items) {
      const pp = item.pickupPoint;
      const addr = pp?.address;
      const rawName = cleanText(pp?.friendlyName);
      if (!pp || !addr || !rawName) continue;

      const classification = chain.classifyPoint(rawName, pp.id ?? '');

      const coordsPair = addr.geoCoordinates;
      if (!Array.isArray(coordsPair) || coordsPair.length < 2) continue;
      const lng = Number(coordsPair[0]);
      const lat = Number(coordsPair[1]);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -56 ||
        lat > -21 ||
        lng < -74 ||
        lng > -53
      ) {
        continue;
      }

      const branchCoords: Coordinates = { lat, lng };
      if (!matchesLocationScope(addr, branchCoords, location)) continue;

      const street = cleanText(addr.street);
      const number = cleanText(addr.number);
      const streetAddr = titleCaseClean(
        [street, number].filter(Boolean).join(' ').trim()
      );
      const dedupeAddrKey = normalizeKey(
        `${classification.brand}:${classification.placeKind}:${street}:${number}`
      );
      const dedupeCoordKey = `${classification.brand}:${classification.placeKind}:${lat.toFixed(4)},${lng.toFixed(4)}`;
      if (
        (street && seenKeys.has(dedupeAddrKey)) ||
        seenKeys.has(dedupeCoordKey)
      ) {
        continue;
      }
      if (street) seenKeys.add(dedupeAddrKey);
      seenKeys.add(dedupeCoordKey);

      const hoursLabel = formatBusinessHours(pp.businessHours);
      const neighborhood = titleCaseClean(cleanText(addr.neighborhood));
      const city = titleCaseClean(cleanText(addr.city));
      const displayName = formatDisplayName(
        rawName,
        classification.brand,
        classification.isOnlinePickup,
        classification.category
      );
      const distKm = haversineKm(location.coordinates, branchCoords);

      const description = classification.isOnlinePickup
        ? `Punto de retiro habilitado para pedidos online de ${classification.brand}${
            neighborhood ? ` en ${neighborhood}` : ''
          }. No es una sucursal física de farmacia.`
        : classification.category === 'farmacia'
        ? `Sucursal física de farmacia (${classification.brand})${
            neighborhood ? ` en ${neighborhood}` : ''
          }${city ? ` (${city})` : ''}.`
        : `Sucursal física de ${classification.brand}${
            neighborhood ? ` en ${neighborhood}` : ''
          }.`;

      matched.push({
        distKm,
        place: {
          id: `chain-${chain.id}-${classification.placeKind}-${pp.id ?? matched.length}-${lat.toFixed(4)}`,
          name: displayName,
          category: classification.category,
          placeKind: classification.placeKind,
          subcategory: classification.subcategory,
          brand: classification.brand,
          description,
          addressLabel:
            streetAddr || neighborhood || city || location.localidadName,
          localidadName: neighborhood || city || location.localidadName,
          partidoName: location.partidoName,
          hoursLabel,
          website: chain.locatorUrl,
          coordinates: branchCoords,
          verificationTier: 'official',
          sourceId: 'pharmacy-chains-vtex',
          sourceName: chain.sourceName,
          sourceAgency: chain.brand,
          sourceUrl: chain.locatorUrl,
          geographicCoverage: 'Red nacional de sucursales y puntos de retiro verificados por coordenada',
          verifiedAt: '2026-11 (Localizador oficial)',
          lastCheckedAt: checkedAt,
        },
      });
    }

    matched.sort((a, b) => a.distKm - b.distKm);
    places.push(...matched.slice(0, 24).map((m) => m.place));
  }

  const respondedChainsCount = CHAINS.filter((c) => rawByChain.has(c.id)).length;
  const status: SourceHealthStatus = !okAny
    ? 'unavailable'
    : respondedChainsCount === CHAINS.length
    ? 'ok'
    : 'degraded';

  return {
    places,
    status,
    lastCheckedAt: checkedAt,
    lastSuccessAt,
    note:
      status === 'ok'
        ? `Localizadores oficiales de Farmacity, Farmaonline, FarmaPlus y Simplicity consultados (${places.length} registros verificados en ${location.localidadName}, diferenciando sucursales físicas de puntos de retiro online).`
        : status === 'degraded'
        ? `Localizadores oficiales consultados parcialmente (${respondedChainsCount}/${CHAINS.length} cadenas respondieron; ${places.length} registros verificados en ${location.localidadName}).`
        : 'No se pudieron consultar los localizadores oficiales de cadenas.',
  };
}
