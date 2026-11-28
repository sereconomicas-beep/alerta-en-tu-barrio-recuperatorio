import { load } from 'cheerio';
import type {
  AlertSeverity,
  CivicFeedResponse,
  CivicPublication,
  DirectoryPlace,
  FreshnessStatus,
  GeographicScope,
  InstitutionalLocationProfile,
  JurisdictionSource,
  OfficialSourceCatalogEntry,
  PublicationCategory,
  ResolvedLocation,
} from '../src/types.ts';
import {
  type CabaOpenDataResult,
  queryCabaOpenDataForLocation,
  type UsigJurisdictionInfo,
} from './adapters/cabaOpenData.ts';
import {
  type EmovaQueryResult,
  queryEmovaForLocation,
} from './adapters/emova.ts';
import {
  type EnreCheckResult,
  queryEnreStatusForLocation,
} from './adapters/enre.ts';
import {
  type GeoLayersResult,
  queryGeoLayersForLocation,
} from './adapters/geoLayers.ts';
import {
  type NacionOpenDataResult,
  queryNacionOpenDataForLocation,
} from './adapters/nacionOpenData.ts';
import {
  type NewsMediaResult,
  queryNewsMediaForLocation,
} from './adapters/newsMedia.ts';
import {
  type OsmPlacesResult,
  queryOsmPlacesForLocation,
} from './adapters/osmPlaces.ts';
import {
  PBA_DATASETS,
  type PbaDirectoryResult,
  queryPbaDirectoryForLocation,
} from './adapters/pbaOpenData.ts';
import {
  queryPharmacyChainsForLocation,
  type PharmacyChainsResult,
} from './adapters/pharmacyChains.ts';
import {
  querySmnWeatherForLocation,
  type SmnWeatherQueryResult,
} from './adapters/smnWeather.ts';
import {
  queryTrenesForLocation,
  type TrenesQueryResult,
} from './adapters/trenes.ts';
import {
  AYSA_INTERRUPTION_URL,
  queryWorksAndUtilitiesForLocation,
  VIALIDAD_RUTAS_URL,
  type WorksAndUtilitiesResult,
} from './adapters/worksAndUtilities.ts';
import { resolveJurisdictionContext } from './jurisdictions.ts';
import { getGeorefHealthSnapshot } from './locations.ts';

const REQUEST_HEADERS = {
  'User-Agent': 'AlertaEnTuBarrio/2.0 (Plataforma-Civica-Local)',
  Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
  'Accept-Language': 'es-AR,es;q=0.9',
};

const OFFICIAL_URLS = {
  sanFernandoNoticias: 'https://www.sanfernando.gob.ar/noticias',
  sanFernandoObras: 'https://www.sanfernando.gob.ar/noticias/obras-publicas',
  sanFernandoServicios:
    'https://www.sanfernando.gob.ar/noticias/servicios-y-espacios-publicos',
  sanFernandoSeguridad: 'https://www.sanfernando.gob.ar/noticias/seguridad',
  sanFernandoVirreyes:
    'https://www.sanfernando.gob.ar/municipio/localidades-del-partido/virreyes',
  sanFernandoTransito:
    'https://www.sanfernando.gob.ar/municipio/secretarias/secretaria-de-proteccion-ciudadana/direccion-de-transito/',
  trenesArgentinosHome:
    'https://www.argentina.gob.ar/transporte/trenes-argentinos',
  emovaHome: 'https://emova.com.ar/',
  cnrtHome: 'https://www.argentina.gob.ar/transporte/cnrt',
  saludNacion: 'https://www.argentina.gob.ar/salud',
  ocebaHome: 'https://oceba.gba.gov.ar/',
  georefBase: 'https://apis.datos.gob.ar/georef/api',
  datosGobAr: 'https://datos.gob.ar/',
  infraDatosGobAr: 'https://infra.datos.gob.ar/catalog/salud/data.json',
  transporteAeropuertos:
    'https://datos.gob.ar/dataset/transporte-lista-aeropuertos',
  ignOgc:
    'https://www.ign.gob.ar/NuestrasActividades/InformacionGeoespacial/ServiciosOGC',
  idebaHome: 'https://www.ideba.gba.gob.ar/',
  geoArbaHome: 'https://geo.arba.gov.ar/',
  baDataPortal: 'https://data.buenosaires.gob.ar/',
  usigPortal: 'https://ws.usig.buenosaires.gob.ar/',
  epokPortal: 'https://epok.buenosaires.gob.ar/getCategorias/',
} as const;

const ALLOWED_EXTERNAL_HOSTS = new Set([
  'www.sanfernando.gob.ar',
  'www.argentina.gob.ar',
  'apis.datos.gob.ar',
]);

interface CacheEntry<T> {
  data: T;
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  status: 'ok' | 'degraded' | 'unavailable';
  note: string;
}

const TTL = {
  noticiasMs: 30 * 60 * 1000,
  institutionalMs: 6 * 60 * 60 * 1000,
  errorRetryMs: 2 * 60 * 1000,
};

let sanFernandoNoticiasCache: CacheEntry<
  Array<{
    title: string;
    description: string;
    category: PublicationCategory;
    categoryRaw: string;
    publishedAt: string | null;
    publishedLabel: string;
    freshness: FreshnessStatus;
    sourceUrl: string;
  }>
> | null = null;
let virreyesProfileCache: CacheEntry<InstitutionalLocationProfile> | null = null;
let lastManualRefreshMs = 0;

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function safeHttpUrl(rawUrl: string | undefined, fallback: string): string {
  if (!rawUrl) return fallback;
  try {
    const resolved = rawUrl.startsWith('/')
      ? new URL(rawUrl, fallback)
      : new URL(rawUrl);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') {
      return fallback;
    }
    return resolved.toString();
  } catch {
    return fallback;
  }
}

async function fetchAllowlisted(url: string, timeoutMs = 8000): Promise<Response> {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    !ALLOWED_EXTERNAL_HOSTS.has(parsed.hostname)
  ) {
    throw new Error(`Host no autorizado: ${parsed.hostname}`);
  }
  const response = await fetch(parsed.toString(), {
    signal: AbortSignal.timeout(timeoutMs),
    headers: REQUEST_HEADERS,
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response;
}

function cleanText(input: string): string {
  return input.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseArgentineSlashDate(raw: string): string | null {
  const match = raw.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!match) return null;
  const day = match[1].padStart(2, '0');
  const month = match[2].padStart(2, '0');
  const year = match[3];
  return `${year}-${month}-${day}T12:00:00-03:00`;
}

function computeFreshness(isoDate: string | null): FreshnessStatus {
  if (!isoDate) return 'vigente';
  const pubMs = Date.parse(isoDate);
  if (Number.isNaN(pubMs)) return 'reciente';
  const ageDays = (Date.now() - pubMs) / (1000 * 60 * 60 * 24);
  if (ageDays <= 3) return 'vigente';
  if (ageDays <= 14) return 'reciente';
  return 'anterior';
}

function mapSanFernandoCategory(rawCat: string): PublicationCategory {
  const normalized = rawCat.toLowerCase();
  if (
    normalized.includes('obra') ||
    normalized.includes('tránsito') ||
    normalized.includes('transito') ||
    normalized.includes('corte')
  ) {
    return 'cortes';
  }
  if (normalized.includes('servicio')) return 'servicios';
  if (normalized.includes('seguridad')) return 'seguridad';
  if (normalized.includes('salud') || normalized.includes('zoonosis')) {
    return 'salud';
  }
  if (normalized.includes('comercio')) return 'comercios';
  if (
    normalized.includes('cultura') ||
    normalized.includes('deporte') ||
    normalized.includes('evento') ||
    normalized.includes('desarrollo')
  ) {
    return 'eventos';
  }
  return 'noticias';
}

async function fetchArticleSnippet(articleUrl: string): Promise<string> {
  try {
    const res = await fetchAllowlisted(articleUrl, 5000);
    const html = await res.text();
    const $ = load(html);
    const metaDesc = cleanText($('meta[name="description"]').attr('content') || '');
    if (metaDesc.length > 35) return metaDesc;

    const ogDesc = cleanText(
      $('meta[property="og:description"]').attr('content') || ''
    );
    if (ogDesc.length > 35) return ogDesc;

    const firstPara = $('p')
      .map((_, el) => cleanText($(el).text()))
      .get()
      .find((t) => t.length > 55 && !/0800-777-6864|atenci[oó]n vecinal/i.test(t));

    return firstPara ? firstPara.slice(0, 260) : '';
  } catch {
    return '';
  }
}

async function loadSanFernandoNoticias(
  location: ResolvedLocation,
  force = false
): Promise<{ entry: CacheEntry<unknown>; publications: CivicPublication[] }> {
  const now = Date.now();
  const noticiasTtl =
    sanFernandoNoticiasCache?.status === 'ok'
      ? TTL.noticiasMs
      : TTL.errorRetryMs;
  if (
    !force &&
    sanFernandoNoticiasCache &&
    now - sanFernandoNoticiasCache.fetchedAtMs < noticiasTtl
  ) {
    return {
      entry: sanFernandoNoticiasCache,
      publications: mapSanFernandoToLocation(
        sanFernandoNoticiasCache.data,
        sanFernandoNoticiasCache.lastCheckedAt,
        location
      ),
    };
  }

  const checkedAt = new Date().toISOString();
  try {
    const pages = [
      OFFICIAL_URLS.sanFernandoNoticias,
      OFFICIAL_URLS.sanFernandoObras,
      OFFICIAL_URLS.sanFernandoServicios,
      OFFICIAL_URLS.sanFernandoSeguridad,
    ];

    const responses = await Promise.allSettled(
      pages.map(async (url) => {
        const res = await fetchAllowlisted(url, 8000);
        return res.text();
      })
    );

    const rawItems = new Map<
      string,
      {
        title: string;
        categoryRaw: string;
        dateRaw: string;
        isoDate: string | null;
        href: string;
      }
    >();

    for (const result of responses) {
      if (result.status !== 'fulfilled') continue;
      const $ = load(result.value);
      $('.item').each((_, el) => {
        const titleEl = $(el).find('.item-info h3').first();
        const linkEl = titleEl.closest('a');
        const href = safeHttpUrl(linkEl.attr('href'), '');
        const title = cleanText(titleEl.text());
        if (!href || !title || rawItems.has(href)) return;

        const h5Text = cleanText($(el).find('.item-info h5').first().text());
        const catText = cleanText($(el).find('.item-info h5 a').first().text());
        const dateMatch = h5Text.match(/\d{1,2}\/\d{1,2}\/\d{4}/);
        const dateRaw = dateMatch ? dateMatch[0] : '';
        const isoDate = dateRaw ? parseArgentineSlashDate(dateRaw) : null;

        rawItems.set(href, {
          title,
          categoryRaw: catText || 'Municipalidad',
          dateRaw,
          isoDate,
          href,
        });
      });
    }

    const sorted = Array.from(rawItems.values())
      .sort((a, b) => {
        const ta = a.isoDate ? Date.parse(a.isoDate) : 0;
        const tb = b.isoDate ? Date.parse(b.isoDate) : 0;
        return tb - ta;
      })
      .slice(0, 14);

    if (sorted.length === 0) {
      throw new Error('Sin publicaciones parseables en sanfernando.gob.ar/noticias');
    }

    const parsedResults = await Promise.allSettled(
      sorted.map(async (item, index) => {
        const snippet = index < 8 ? await fetchArticleSnippet(item.href) : '';
        const category = mapSanFernandoCategory(item.categoryRaw);
        const freshness = computeFreshness(item.isoDate);
        return {
          title: item.title,
          description:
            snippet ||
            `Comunicado oficial de la Municipalidad de San Fernando en la sección ${item.categoryRaw}. Consultá el texto completo en el enlace original.`,
          category,
          categoryRaw: item.categoryRaw,
          publishedAt: item.isoDate,
          publishedLabel: item.dateRaw || 'Fecha no informada',
          freshness,
          sourceUrl: item.href,
        };
      })
    );
    const parsedItems = parsedResults
      .filter((r): r is PromiseFulfilledResult<NonNullable<typeof sanFernandoNoticiasCache>['data'][number]> => r.status === 'fulfilled')
      .map((r) => r.value);

    const fulfilledPages = responses.filter(
      (r) => r.status === 'fulfilled'
    ).length;
    const isPartial = fulfilledPages > 0 && fulfilledPages < pages.length;

    sanFernandoNoticiasCache = {
      data: parsedItems,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      status: isPartial ? 'degraded' : 'ok',
      note: isPartial
        ? `Portal municipal oficial de San Fernando consultado parcialmente (${fulfilledPages}/${pages.length} secciones respondieron).`
        : 'Portal municipal oficial de San Fernando consultado con caché de 30 minutos.',
    };

    return {
      entry: sanFernandoNoticiasCache,
      publications: mapSanFernandoToLocation(parsedItems, checkedAt, location),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error de conexión';
    const prevData = sanFernandoNoticiasCache?.data ?? [];
    const hasPrev = prevData.length > 0;
    sanFernandoNoticiasCache = {
      data: prevData,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: sanFernandoNoticiasCache?.lastSuccessAt ?? null,
      status: hasPrev ? 'degraded' : 'unavailable',
      note: hasPrev
        ? `No se pudo actualizar sanfernando.gob.ar/noticias (${message}); se conserva la última copia válida.`
        : `No se pudo consultar sanfernando.gob.ar/noticias (${message}).`,
    };
    return {
      entry: sanFernandoNoticiasCache,
      publications: hasPrev
        ? mapSanFernandoToLocation(prevData, checkedAt, location)
        : [],
    };
  }
}

function mapSanFernandoToLocation(
  items: NonNullable<typeof sanFernandoNoticiasCache>['data'],
  checkedAt: string,
  location: ResolvedLocation
): CivicPublication[] {
  const locKey = normalizeKey(location.localidadName);
  return items.map((item) => {
    const fullText = normalizeKey(`${item.title} ${item.description}`);
    const mentionsLocalidad =
      locKey.length >= 4 && fullText.includes(locKey);
    const scope: GeographicScope = mentionsLocalidad
      ? 'local_specific'
      : 'jurisdiction_general';

    return {
      id: `sf-${Buffer.from(item.sourceUrl).toString('base64url').slice(0, 16)}`,
      title: item.title,
      description: item.description,
      category: item.category,
      severity: 'informativo',
      verificationTier: 'official',
      geographicScope: scope,
      locationLabel: mentionsLocalidad
        ? `${location.localidadName}, San Fernando (mención en comunicado)`
        : 'Partido de San Fernando (alcance municipal general)',
      publishedAt: item.publishedAt,
      publishedLabel: item.publishedLabel,
      lastCheckedAt: checkedAt,
      freshness: item.freshness,
      validityLabel:
        item.freshness === 'anterior'
          ? 'Publicación anterior (más de 14 días)'
          : 'Publicación reciente',
      sourceId: 'san-fernando-noticias',
      sourceName: `Municipalidad de San Fernando · ${item.categoryRaw}`,
      sourceAgency: 'Municipalidad de San Fernando',
      sourceUrl: item.sourceUrl,
      geographicCoverage: 'Partido de San Fernando, Buenos Aires',
    };
  });
}

async function loadVirreyesProfile(
  force = false
): Promise<CacheEntry<InstitutionalLocationProfile>> {
  const now = Date.now();
  const institutionalTtl =
    virreyesProfileCache?.status === 'ok'
      ? TTL.institutionalMs
      : TTL.errorRetryMs;
  if (
    !force &&
    virreyesProfileCache &&
    now - virreyesProfileCache.fetchedAtMs < institutionalTtl
  ) {
    return virreyesProfileCache;
  }

  const checkedAt = new Date().toISOString();
  try {
    const res = await fetchAllowlisted(OFFICIAL_URLS.sanFernandoVirreyes, 8000);
    const html = await res.text();
    const $ = load(html);
    const paragraphs = $('p')
      .map((_, el) => cleanText($(el).text()))
      .get()
      .filter((t) => t.length > 40);

    const delimPara =
      paragraphs.find((t) => /delimitada por las calles|virreyes centro/i.test(t)) ||
      '';
    const popMatch = delimPara.match(/poblaci[oó]n de\s+([\d.]+\s+habitantes)/i);
    const centroMatch = delimPara.match(/Virreyes Centro\s+([^;]+)/i);
    const oesteMatch = delimPara.match(/Virreyes Oeste,\s*([^.]+)/i);

    const summary =
      paragraphs.find((t) => /nace el 15 de abril|apeadero/i.test(t)) ||
      'Localidad del Partido de San Fernando ubicada en la zona centro-este con conexión directa al Acceso Norte (Ramal Tigre) y Estación Virreyes de la Línea Mitre.';

    const limits: string[] = [];
    if (centroMatch) limits.push(`Virreyes Centro: ${cleanText(centroMatch[1])}`);
    if (oesteMatch) limits.push(`Virreyes Oeste: ${cleanText(oesteMatch[1])}`);

    const profile: InstitutionalLocationProfile = {
      title: 'Ficha institucional oficial de Virreyes',
      summary,
      jurisdictionLine: 'Localidad de Virreyes · Partido de San Fernando, Buenos Aires',
      populationLabel: popMatch ? `${popMatch[1]} (referencia censal municipal)` : null,
      territorialLimits: limits,
      contacts: [
        {
          agency: 'Secretaría de Protección Ciudadana · Dirección de Tránsito',
          phone: '0800-777-6864 (Atención Vecinal)',
          address: 'Av. Pte. J. D. Perón 926, 1° Piso, San Fernando',
          url: OFFICIAL_URLS.sanFernandoTransito,
        },
      ],
      sourceName: 'Municipalidad de San Fernando',
      sourceUrl: OFFICIAL_URLS.sanFernandoVirreyes,
      lastCheckedAt: checkedAt,
      status: 'ok',
    };

    virreyesProfileCache = {
      data: profile,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      status: 'ok',
      note: 'Ficha territorial oficial de Virreyes consultada en sanfernando.gob.ar.',
    };
    return virreyesProfileCache;
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    const prevGoodProfile =
      virreyesProfileCache && virreyesProfileCache.status !== 'unavailable'
        ? virreyesProfileCache.data
        : null;
    const fallback: InstitutionalLocationProfile = prevGoodProfile
      ? {
          ...prevGoodProfile,
          lastCheckedAt: checkedAt,
          status: 'degraded',
        }
      : {
          title: 'Ficha institucional oficial de Virreyes',
          summary:
            'Información institucional no disponible temporalmente desde el portal municipal.',
          jurisdictionLine: 'Localidad de Virreyes · Partido de San Fernando, Buenos Aires',
          populationLabel: null,
          territorialLimits: [],
          contacts: [
            {
              agency: 'Dirección de Tránsito · San Fernando',
              phone: '0800-777-6864',
              address: 'Av. Pte. J. D. Perón 926, San Fernando',
              url: OFFICIAL_URLS.sanFernandoTransito,
            },
          ],
          sourceName: 'Municipalidad de San Fernando',
          sourceUrl: OFFICIAL_URLS.sanFernandoVirreyes,
          lastCheckedAt: checkedAt,
          status: 'unavailable',
        };
    virreyesProfileCache = {
      data: fallback,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: virreyesProfileCache?.lastSuccessAt ?? null,
      status: prevGoodProfile ? 'degraded' : 'unavailable',
      note: `No se pudo consultar la ficha oficial de Virreyes (${msg}).`,
    };
    return virreyesProfileCache;
  }
}

function buildGenericInstitutionalProfile(
  location: ResolvedLocation,
  hasMunicipalLiveScraper: boolean,
  checkedAt: string,
  usigInfo?: UsigJurisdictionInfo | null
): InstitutionalLocationProfile {
  if (usigInfo) {
    const territorialLimits = [
      usigInfo.barrio ? `Barrio oficial GCBA: ${usigInfo.barrio}` : '',
      usigInfo.comuna ? `Jurisdicción: ${usigInfo.comuna}` : '',
      usigInfo.areaHospitalaria
        ? `Área Hospitalaria: ${usigInfo.areaHospitalaria}`
        : '',
      usigInfo.regionSanitaria
        ? `Región Sanitaria: ${usigInfo.regionSanitaria}`
        : '',
      usigInfo.distritoEscolar
        ? `Distrito Escolar: ${usigInfo.distritoEscolar}`
        : '',
      usigInfo.comisariaVecinal
        ? `Comisaría Vecinal: ${usigInfo.comisariaVecinal}`
        : '',
    ].filter(Boolean);

    return {
      title: `Datos jurisdiccionales oficiales de ${
        usigInfo.barrio || location.localidadName
      }`,
      summary:
        'Información territorial consultada en vivo mediante la API pública USIG del Gobierno de la Ciudad Autónoma de Buenos Aires junto con los datasets abiertos de BA Data.',
      jurisdictionLine: `${usigInfo.barrio || location.localidadName} · ${
        usigInfo.comuna || location.partidoName
      }, CABA`,
      populationLabel: null,
      territorialLimits,
      contacts: [
        {
          agency: 'Atención Ciudadana GCBA · Línea 147',
          phone: '147',
          url: 'https://buenosaires.gob.ar/jefaturadegabinete/atencion-ciudadana',
        },
      ],
      sourceName: 'USIG · Gobierno de la Ciudad de Buenos Aires',
      sourceUrl: OFFICIAL_URLS.usigPortal,
      lastCheckedAt: checkedAt,
      status: 'ok',
    };
  }

  return {
    title: `Contexto jurisdiccional de ${location.localidadName}`,
    summary: hasMunicipalLiveScraper
      ? `Consultamos comunicados oficiales publicados por el gobierno local de ${location.partidoName} junto con servicios nacionales y provinciales aplicables.`
      : `Esta ubicación cuenta con normalización oficial de Georef y consulta en vivo de los datasets y servicios oficiales abiertos disponibles para ${location.partidoName}. No hay un conector de prensa municipal específico para ${location.partidoName}, por lo que no se inventan comunicados locales.`,
    jurisdictionLine: `${location.localidadName} · ${location.partidoName}, ${location.provinceName}`,
    populationLabel: null,
    territorialLimits: [],
    contacts: [],
    sourceName: 'Georef · Datos Abiertos de Argentina',
    sourceUrl: `${OFFICIAL_URLS.georefBase}/localidades?nombre=${encodeURIComponent(
      location.localidadName
    )}`,
    lastCheckedAt: checkedAt,
    status: 'ok',
  };
}

export async function getCivicFeed(
  location: ResolvedLocation,
  forceRefresh = false
): Promise<CivicFeedResponse> {
  const now = Date.now();
  const canForce = forceRefresh && now - lastManualRefreshMs > 60_000;
  if (canForce) {
    lastManualRefreshMs = now;
  }

  const generatedAt = new Date().toISOString();
  const jurisdiction = resolveJurisdictionContext(location);

  const publications: CivicPublication[] = [];
  const places: DirectoryPlace[] = [];
  const sources: JurisdictionSource[] = [];

  const isVirreyes =
    jurisdiction.hasMunicipalLiveScraper &&
    normalizeKey(location.localidadName) === 'virreyes';

  const formatSettledError = (sourceLabel: string, reason: unknown): string => {
    const msg = reason instanceof Error ? reason.message : String(reason || 'Error desconocido');
    console.warn(`[sources] Fallo aislado en ${sourceLabel}: ${msg}`);
    return msg;
  };

  const [
    sanFernandoSettled,
    virreyesProfileSettled,
    enreSettled,
    trenesSettled,
    emovaSettled,
    pbaSettled,
    nacionSettled,
    cabaSettled,
    geoLayersSettled,
    pharmacyChainsSettled,
    osmPlacesSettled,
    newsMediaSettled,
    smnSettled,
    worksSettled,
  ] = await Promise.allSettled([
    jurisdiction.hasMunicipalLiveScraper
      ? loadSanFernandoNoticias(location, canForce)
      : Promise.resolve(null),
    isVirreyes ? loadVirreyesProfile(canForce) : Promise.resolve(null),
    jurisdiction.electricDistributor
      ? queryEnreStatusForLocation(
          jurisdiction.electricDistributor,
          location,
          jurisdiction.isCaba,
          canForce
        )
      : Promise.resolve(null),
    jurisdiction.hasTrenesAmbaCoverage
      ? queryTrenesForLocation(
          location,
          jurisdiction.applicableRailLines,
          canForce
        )
      : Promise.resolve(null),
    jurisdiction.hasSubteCoverage
      ? queryEmovaForLocation(
          location,
          jurisdiction.applicableSubteLines,
          jurisdiction.connectingSubteLines,
          canForce
        )
      : Promise.resolve(null),
    jurisdiction.isBuenosAiresProvince
      ? queryPbaDirectoryForLocation(location, canForce)
      : Promise.resolve(null),
    queryNacionOpenDataForLocation(location, canForce),
    jurisdiction.isCaba
      ? queryCabaOpenDataForLocation(location, canForce)
      : Promise.resolve(null),
    queryGeoLayersForLocation(
      location,
      jurisdiction.isBuenosAiresProvince,
      canForce
    ),
    queryPharmacyChainsForLocation(location, canForce),
    queryOsmPlacesForLocation(location, {
      isBuenosAiresProvince: jurisdiction.isBuenosAiresProvince,
      isCaba: jurisdiction.isCaba,
      force: canForce,
    }),
    queryNewsMediaForLocation(location, canForce),
    querySmnWeatherForLocation(location, canForce),
    queryWorksAndUtilitiesForLocation(location, jurisdiction, canForce),
  ]);

  const sanFernandoRes: { entry: CacheEntry<unknown>; publications: CivicPublication[] } | null =
    sanFernandoSettled.status === 'fulfilled'
      ? sanFernandoSettled.value
      : jurisdiction.hasMunicipalLiveScraper
      ? {
          entry: {
            data: [],
            fetchedAtMs: now,
            lastCheckedAt: generatedAt,
            lastSuccessAt: null,
            status: 'unavailable',
            note: `No se pudo consultar sanfernando.gob.ar/noticias (${formatSettledError(
              'san-fernando-noticias',
              sanFernandoSettled.reason
            )}).`,
          },
          publications: [],
        }
      : null;

  const virreyesProfileRes: CacheEntry<InstitutionalLocationProfile> | null =
    virreyesProfileSettled.status === 'fulfilled'
      ? virreyesProfileSettled.value
      : (() => {
          if (isVirreyes) {
            formatSettledError('virreyes-profile', virreyesProfileSettled.reason);
          }
          return null;
        })();

  const enreRes: EnreCheckResult | null =
    enreSettled.status === 'fulfilled'
      ? enreSettled.value
      : jurisdiction.electricDistributor
      ? {
          distributor: jurisdiction.electricDistributor,
          status: 'unavailable',
          lastCheckedAt: generatedAt,
          lastSuccessAt: null,
          publications: [],
          note: `No se pudo consultar el parte oficial ENRE (${formatSettledError(
            `enre-${jurisdiction.electricDistributor}`,
            enreSettled.reason
          )}).`,
          sourceUrl:
            jurisdiction.electricDistributor === 'edenor'
              ? 'https://www.enre.gov.ar/paginacorte/tabla_cortes_edenor.html'
              : 'https://www.enre.gov.ar/paginacorte/tabla_cortes_edesur.html',
        }
      : null;

  const trenesRes: TrenesQueryResult | null =
    trenesSettled.status === 'fulfilled'
      ? trenesSettled.value
      : jurisdiction.hasTrenesAmbaCoverage
      ? {
          status: 'unavailable',
          method: 'live_scrape',
          cacheTtlMinutes: 10,
          lastCheckedAt: generatedAt,
          lastSuccessAt: null,
          publications: [],
          places: [],
          matchedBranches: [],
          note: `No se pudo consultar Trenes Argentinos (${formatSettledError(
            'trenes-argentinos',
            trenesSettled.reason
          )}).`,
          sourceUrl: OFFICIAL_URLS.trenesArgentinosHome,
        }
      : null;

  const emovaRes: EmovaQueryResult | null =
    emovaSettled.status === 'fulfilled'
      ? emovaSettled.value
      : jurisdiction.hasSubteCoverage
      ? {
          status: 'unavailable',
          method: 'live_api',
          cacheTtlMinutes: 15,
          lastCheckedAt: generatedAt,
          lastSuccessAt: null,
          publications: [],
          places: [],
          coveredLines: jurisdiction.applicableSubteLines,
          note: `No se pudo consultar EMOVA / Subte (${formatSettledError(
            'emova-subte',
            emovaSettled.reason
          )}).`,
          sourceUrl: OFFICIAL_URLS.emovaHome,
        }
      : null;

  const pbaRes: PbaDirectoryResult | null =
    pbaSettled.status === 'fulfilled'
      ? pbaSettled.value
      : jurisdiction.isBuenosAiresProvince
      ? (() => {
          const msg = formatSettledError('pba-open-data', pbaSettled.reason);
          const note = `No se pudo consultar Datos Abiertos PBA (${msg}).`;
          return {
            places: [],
            publications: [],
            healthStatus: 'unavailable',
            eduStatus: 'unavailable',
            culturaStatus: 'unavailable',
            seguridadStatus: 'unavailable',
            organismosStatus: 'unavailable',
            lastCheckedAt: generatedAt,
            healthNote: note,
            eduNote: note,
            culturaNote: note,
            seguridadNote: note,
            organismosNote: note,
          };
        })()
      : null;

  const nacionRes: NacionOpenDataResult =
    nacionSettled.status === 'fulfilled'
      ? nacionSettled.value
      : (() => {
          const msg = formatSettledError('nacion-open-data', nacionSettled.reason);
          const note = `No se pudo consultar Datos Abiertos Nación (${msg}).`;
          return {
            places: [],
            ckanStatus: 'unavailable',
            ckanLastCheckedAt: generatedAt,
            ckanLastSuccessAt: null,
            ckanNote: note,
            dcatStatus: 'unavailable',
            dcatModifiedAt: null,
            dcatLastCheckedAt: generatedAt,
            dcatLastSuccessAt: null,
            dcatNote: note,
            airportsStatus: 'unavailable',
            airportsLastCheckedAt: generatedAt,
            airportsLastSuccessAt: null,
            airportsNote: note,
          };
        })();

  const cabaRes: CabaOpenDataResult | null =
    cabaSettled.status === 'fulfilled'
      ? cabaSettled.value
      : jurisdiction.isCaba
      ? (() => {
          const msg = formatSettledError('caba-open-data', cabaSettled.reason);
          const note = `No se pudo consultar fuentes abiertas de CABA (${msg}).`;
          return {
            places: [],
            usigInfo: null,
            baDataStatus: 'unavailable',
            baDataLastCheckedAt: generatedAt,
            baDataLastSuccessAt: null,
            baDataNote: note,
            usigStatus: 'unavailable',
            usigLastCheckedAt: generatedAt,
            usigLastSuccessAt: null,
            usigNote: note,
            epokStatus: 'unavailable',
            epokLastCheckedAt: generatedAt,
            epokLastSuccessAt: null,
            epokCategoryCount: 0,
            epokNote: note,
          };
        })()
      : null;

  const geoLayersRes: GeoLayersResult =
    geoLayersSettled.status === 'fulfilled'
      ? geoLayersSettled.value
      : (() => {
          const msg = formatSettledError('geo-layers', geoLayersSettled.reason);
          const note = `No se pudo consultar capas cartográficas (${msg}).`;
          return {
            mapLayers: [],
            places: [],
            idebaStatus: jurisdiction.isBuenosAiresProvince
              ? 'unavailable'
              : 'reference_only',
            idebaLastCheckedAt: generatedAt,
            idebaLastSuccessAt: null,
            idebaNote: note,
            geoArbaStatus: jurisdiction.isBuenosAiresProvince
              ? 'unavailable'
              : 'reference_only',
            geoArbaLastCheckedAt: generatedAt,
            geoArbaLastSuccessAt: null,
            geoArbaNote: note,
            ignStatus: 'unavailable',
            ignLastCheckedAt: generatedAt,
            ignLastSuccessAt: null,
            ignNote: note,
          };
        })();

  const pharmacyChainsRes: PharmacyChainsResult =
    pharmacyChainsSettled.status === 'fulfilled'
      ? pharmacyChainsSettled.value
      : {
          places: [],
          status: 'unavailable',
          lastCheckedAt: generatedAt,
          lastSuccessAt: null,
          note: `No se pudo consultar cadenas de farmacias (${formatSettledError(
            'pharmacy-chains',
            pharmacyChainsSettled.reason
          )}).`,
        };

  const osmPlacesRes: OsmPlacesResult =
    osmPlacesSettled.status === 'fulfilled'
      ? osmPlacesSettled.value
      : {
          places: [],
          status: 'unavailable',
          lastCheckedAt: generatedAt,
          lastSuccessAt: null,
          note: `No se pudo consultar OpenStreetMap (${formatSettledError(
            'openstreetmap',
            osmPlacesSettled.reason
          )}).`,
        };

  const newsMediaRes: NewsMediaResult =
    newsMediaSettled.status === 'fulfilled'
      ? newsMediaSettled.value
      : (() => {
          formatSettledError('news-media', newsMediaSettled.reason);
          return {
            publications: [],
            outlets: [],
          };
        })();

  const smnRes: SmnWeatherQueryResult =
    smnSettled.status === 'fulfilled'
      ? smnSettled.value
      : {
          status: 'unavailable',
          lastCheckedAt: generatedAt,
          lastSuccessAt: null,
          publications: [],
          activeCountryAlertCount: 0,
          note: `No se pudo consultar alertas meteorológicas SMN (${formatSettledError(
            'smn-wmo-alertas',
            smnSettled.reason
          )}).`,
          sourceUrl: 'https://www.smn.gob.ar/alertas',
        };

  const worksRes: WorksAndUtilitiesResult =
    worksSettled.status === 'fulfilled'
      ? worksSettled.value
      : {
          subePlaces: [],
          subeStatus: 'unavailable',
          subeLastCheckedAt: generatedAt,
          subeLastSuccessAt: null,
          subeNote: 'No se pudo consultar Terminales Automáticas SUBE.',
          gcbaCortesPublications: [],
          gcbaCortesStatus: 'reference_only',
          gcbaCortesLastCheckedAt: generatedAt,
          gcbaCortesLastSuccessAt: null,
          gcbaCortesNote: 'API de cortes de tránsito GCBA no consultada.',
          aysaApplies: false,
        };

  const georefHealth = getGeorefHealthSnapshot();

  // 1. Georef (Nationwide)
  sources.push({
    id: 'georef-argentina',
    name: 'Georef · Normalización Territorial y Calles',
    agency: 'Instituto Geográfico Nacional / INDEC / Secretaría de Innovación',
    jurisdictionGroup: 'nacion',
    serviceType: 'Provincias, departamentos, localidades y calles',
    categories: ['Georreferenciación', 'Límites', 'Calles'],
    coveredJurisdictions: ['Toda la República Argentina'],
    url: `${OFFICIAL_URLS.georefBase}/localidades?nombre=${encodeURIComponent(
      location.localidadName
    )}`,
    method: 'live_api',
    status: georefHealth.status,
    accessRequirements: 'Pública sin credenciales',
    updateFrequency: 'Padrón oficial continuo',
    lastCheckedAt: georefHealth.lastCheckedAt,
    lastSuccessAt: georefHealth.lastSuccessAt ?? generatedAt,
    itemCount: 1,
    cached: true,
    cacheTtlMinutes: 720,
    note: `Centroide oficial y callejero consultable para ${location.localidadName} (${location.partidoName}).`,
  });

  // 2. Nación Open Data
  places.push(...nacionRes.places);
  sources.push({
    id: 'nacion-datos-gob-ar',
    name: 'Datos Argentina · Portal CKAN Nacional',
    agency: 'Jefatura de Gabinete / Subsecretaría de Innovación Administrativa',
    jurisdictionGroup: 'nacion',
    serviceType: 'Catálogo nacional CKAN y DCAT',
    categories: ['Catálogo nacional', 'Salud', 'Transporte', 'Infraestructura'],
    coveredJurisdictions: ['Toda la República Argentina'],
    url: OFFICIAL_URLS.datosGobAr,
    method: 'live_api',
    status: nacionRes.ckanStatus,
    accessRequirements: 'Pública sin credenciales',
    updateFrequency: 'Variable según organismo publicador',
    lastCheckedAt: nacionRes.ckanLastCheckedAt,
    lastSuccessAt: nacionRes.ckanLastSuccessAt,
    itemCount: 0,
    cached: !canForce,
    cacheTtlMinutes: 15,
    note: nacionRes.ckanNote,
  });

  sources.push({
    id: 'nacion-infra-dcat',
    name: 'Infraestructura Datos Argentina · Catálogo DCAT',
    agency: 'Secretaría de Innovación Pública',
    jurisdictionGroup: 'nacion',
    serviceType: 'Metadatos DCAT de recursos abiertos nacionales',
    categories: ['Metadatos abiertos', 'Salud', 'Transporte'],
    coveredJurisdictions: ['Toda la República Argentina'],
    url: OFFICIAL_URLS.infraDatosGobAr,
    method: 'live_api',
    status: nacionRes.dcatStatus,
    accessRequirements: 'Pública sin credenciales',
    updateFrequency: 'Archivo DCAT estático',
    datasetUpdatedAt: nacionRes.dcatModifiedAt,
    lastCheckedAt: nacionRes.dcatLastCheckedAt,
    lastSuccessAt: nacionRes.dcatLastSuccessAt,
    itemCount: 0,
    cached: !canForce,
    cacheTtlMinutes: 360,
    note: nacionRes.dcatNote,
  });

  sources.push({
    id: 'transporte-nacion-aeropuertos',
    name: 'Transporte Nación · Aeropuertos y Aeródromos',
    agency: 'Ministerio de Transporte de la Nación / ANAC',
    jurisdictionGroup: 'nacion',
    serviceType: 'Infraestructura aérea geolocalizada',
    categories: ['Transporte'],
    coveredJurisdictions: ['Toda la República Argentina'],
    url: OFFICIAL_URLS.transporteAeropuertos,
    method: 'live_api',
    status: nacionRes.airportsStatus,
    accessRequirements: 'Pública sin credenciales',
    updateFrequency: 'Actualización periódica de catálogo',
    lastCheckedAt: nacionRes.airportsLastCheckedAt,
    lastSuccessAt: nacionRes.airportsLastSuccessAt,
    itemCount: nacionRes.places.length,
    cached: !canForce,
    cacheTtlMinutes: 360,
    note: nacionRes.airportsNote,
  });

  // 3. IGN WMS
  sources.push({
    id: 'ign-wms',
    name: 'IGN · Geoservicios WMS Oficiales',
    agency: 'Instituto Geográfico Nacional',
    jurisdictionGroup: 'nacion',
    serviceType: 'Capas cartográficas WMS (límites y áreas protegidas)',
    categories: ['Cartografía', 'Límites territoriales', 'Ambiente'],
    coveredJurisdictions: ['Toda la República Argentina'],
    url: OFFICIAL_URLS.ignOgc,
    method: 'live_api',
    status: geoLayersRes.ignStatus,
    accessRequirements: 'Pública sin credenciales (OGC WMS)',
    updateFrequency: 'Cartografía oficial continua',
    lastCheckedAt: geoLayersRes.ignLastCheckedAt,
    lastSuccessAt: geoLayersRes.ignLastSuccessAt,
    itemCount: geoLayersRes.mapLayers.filter((l) => l.provider === 'IGN').length,
    cached: !canForce,
    cacheTtlMinutes: 360,
    note: geoLayersRes.ignNote,
  });

  // 3b. Servicio Meteorológico Nacional (Alertas CAP oficiales vía WMO SWIC)
  publications.push(...smnRes.publications);
  sources.push({
    id: 'smn-wmo-alertas',
    name: 'SMN · Alertas Meteorológicas Oficiales (CAP)',
    agency: 'Servicio Meteorológico Nacional (vía WMO SWIC)',
    jurisdictionGroup: 'nacion',
    serviceType: 'Feed CAP XML oficial con polígonos de alerta',
    categories: ['Alertas meteorológicas', 'Emergencias'],
    coveredJurisdictions: ['Toda la República Argentina (24 jurisdicciones)'],
    url: smnRes.sourceUrl,
    method: 'live_api',
    status: smnRes.status,
    accessRequirements: 'Pública sin credenciales (WMO SWIC CAP)',
    updateFrequency: 'Actualización continua (caché 10 min)',
    lastCheckedAt: smnRes.lastCheckedAt,
    lastSuccessAt: smnRes.lastSuccessAt,
    itemCount: smnRes.publications.length,
    cached: !canForce,
    cacheTtlMinutes: 10,
    note: smnRes.note,
  });

  // 3c. Vialidad Nacional (Referencia oficial de rutas nacionales)
  sources.push({
    id: 'vialidad-nacional',
    name: 'Vialidad Nacional · Estado de Rutas',
    agency: 'Dirección Nacional de Vialidad',
    jurisdictionGroup: 'nacion',
    serviceType: 'Portal oficial de estado de rutas y pasos fronterizos',
    categories: ['Rutas', 'Tránsito', 'Infraestructura'],
    coveredJurisdictions: ['Red Vial Nacional (Argentina)'],
    url: VIALIDAD_RUTAS_URL,
    method: 'official_reference',
    status: 'reference_only',
    accessRequirements: 'Portal web público sin API JSON en tiempo real',
    updateFrequency: 'Partes viales en portal oficial',
    lastCheckedAt: generatedAt,
    lastSuccessAt: null,
    itemCount: 0,
    cached: false,
    cacheTtlMinutes: 360,
    note: 'Consulta oficial de rutas nacionales y cortes en argentina.gob.ar/vialidad-nacional (sin API JSON pública directa).',
  });

  // 4. Municipal adapter (San Fernando or honest coverage note)
  if (sanFernandoRes) {
    publications.push(...sanFernandoRes.publications);
    sources.push({
      id: 'san-fernando-noticias',
      name: 'Municipalidad de San Fernando · Noticias',
      agency: 'Municipio de San Fernando',
      jurisdictionGroup: 'municipal',
      serviceType: 'Gobierno local y obras',
      categories: ['Noticias', 'Obras', 'Seguridad', 'Servicios'],
      coveredJurisdictions: ['San Fernando', 'Virreyes', 'Victoria', 'Islas'],
      url: OFFICIAL_URLS.sanFernandoNoticias,
      method: 'live_scrape',
      status: sanFernandoRes.entry.status,
      accessRequirements: 'Portal público sin credenciales',
      updateFrequency: 'Publicación diaria municipal',
      lastCheckedAt: sanFernandoRes.entry.lastCheckedAt,
      lastSuccessAt: sanFernandoRes.entry.lastSuccessAt,
      itemCount: sanFernandoRes.publications.length,
      cached: !canForce,
      cacheTtlMinutes: 30,
      note: sanFernandoRes.entry.note,
    });
  } else {
    sources.push({
      id: `municipal-coverage-${normalizeKey(location.partidoName).replace(/\s+/g, '-')}`,
      name: `Gobierno local · ${location.partidoName}`,
      agency: jurisdiction.isCaba
        ? 'Gobierno de la Ciudad de Buenos Aires'
        : `Municipio de ${location.partidoName}`,
      jurisdictionGroup: jurisdiction.isCaba ? 'caba' : 'municipal',
      serviceType: 'Noticias y avisos municipales',
      categories: ['Gobierno local'],
      coveredJurisdictions: [location.partidoName],
      url: jurisdiction.isCaba
        ? 'https://buenosaires.gob.ar/noticias'
        : `${OFFICIAL_URLS.georefBase}/municipios?nombre=${encodeURIComponent(
            location.partidoName
          )}`,
      method: 'official_reference',
      status: 'reference_only',
      accessRequirements: 'Portal público sin conector de prensa automatizado',
      updateFrequency: 'Consulta externa directa',
      lastCheckedAt: generatedAt,
      lastSuccessAt: null,
      itemCount: 0,
      cached: false,
      cacheTtlMinutes: 360,
      note: `No hay conector automático de prensa municipal integrado para ${location.partidoName} todavía; no se generan noticias simuladas.`,
    });
  }

  // 5. ENRE (Edenor / Edesur strictly for concession partidos)
  if (enreRes) {
    publications.push(...enreRes.publications);
    const label = enreRes.distributor === 'edenor' ? 'Edenor' : 'Edesur';
    sources.push({
      id: `enre-${enreRes.distributor}`,
      name: `ENRE · Red Eléctrica ${label}`,
      agency: 'Ente Nacional Regulador de la Electricidad (ENRE)',
      jurisdictionGroup: 'nacion',
      serviceType: 'Energía eléctrica en vivo',
      categories: ['Servicios públicos', 'Cortes'],
      coveredJurisdictions: [
        location.partidoName,
        `Área de concesión ${label} (AMBA)`,
      ],
      url: enreRes.sourceUrl,
      method: 'live_api',
      status: enreRes.status,
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Actualización continua (~5-15 min)',
      lastCheckedAt: enreRes.lastCheckedAt,
      lastSuccessAt: enreRes.lastSuccessAt,
      itemCount: enreRes.publications.length,
      cached: !canForce,
      cacheTtlMinutes: 5,
      note: enreRes.note,
    });
  } else if (jurisdiction.isBuenosAiresProvince) {
    sources.push({
      id: 'oceba-pba',
      name: 'OCEBA · Energía Eléctrica Interior PBA',
      agency: 'Organismo de Control de Energía Eléctrica PBA',
      jurisdictionGroup: 'pba',
      serviceType: 'Energía eléctrica',
      categories: ['Servicios públicos'],
      coveredJurisdictions: ['Interior de la Provincia de Buenos Aires'],
      url: OFFICIAL_URLS.ocebaHome,
      method: 'official_reference',
      status: 'reference_only',
      accessRequirements: 'Referencia web oficial (sin API de cortes)',
      updateFrequency: 'Portal institucional',
      lastCheckedAt: generatedAt,
      lastSuccessAt: null,
      itemCount: 0,
      cached: false,
      cacheTtlMinutes: 360,
      note: `${location.partidoName} está fuera del área AMBA de Edenor/Edesur; el control eléctrico provincial corresponde a OCEBA y cooperativas/distribuidoras locales.`,
    });
  }

  // 6. Trenes Argentinos
  if (trenesRes) {
    publications.push(...trenesRes.publications);
    places.push(...trenesRes.places);
    const branchLabel =
      trenesRes.matchedBranches.length > 0
        ? trenesRes.matchedBranches.join(' · ')
        : jurisdiction.applicableRailLines.join(', ');
    sources.push({
      id: 'trenes-argentinos',
      name: `Trenes Argentinos · ${branchLabel}`,
      agency: 'Operadora Ferroviaria Sociedad del Estado',
      jurisdictionGroup: 'nacion',
      serviceType: 'Transporte ferroviario AMBA',
      categories: ['Transporte'],
      coveredJurisdictions:
        trenesRes.matchedBranches.length > 0
          ? trenesRes.matchedBranches
          : jurisdiction.applicableRailLines.map((l) => `Línea ${l}`),
      url: trenesRes.sourceUrl,
      method: trenesRes.method,
      status: trenesRes.status,
      accessRequirements: 'Portal público sin credenciales',
      updateFrequency: 'Novedades del día (caché 10 min)',
      lastCheckedAt: trenesRes.lastCheckedAt,
      lastSuccessAt: trenesRes.lastSuccessAt,
      itemCount: trenesRes.publications.length + trenesRes.places.length,
      cached: !canForce,
      cacheTtlMinutes: trenesRes.cacheTtlMinutes,
      note: trenesRes.note,
    });
  }

  // 7. CABA: EMOVA + BA Data + USIG + EPOK (STRICTLY CABA only)
  if (emovaRes) {
    publications.push(...emovaRes.publications);
    places.push(...emovaRes.places);
    const linesLabel =
      emovaRes.coveredLines.length > 0
        ? emovaRes.coveredLines
            .map((l) => (l === 'Premetro' ? 'Premetro' : `Línea ${l}`))
            .join(', ')
        : 'Red de Subte';
    sources.push({
      id: 'emova-subte',
      name: `EMOVA · Subte (${linesLabel})`,
      agency: 'EMOVA Movilidad S.A. / Subterráneos de Buenos Aires (SBASE)',
      jurisdictionGroup: 'caba',
      serviceType: 'Subte y Premetro',
      categories: ['Transporte'],
      coveredJurisdictions: [
        location.partidoName,
        ...emovaRes.coveredLines.map((l) =>
          l === 'Premetro' ? 'Premetro' : `Línea ${l}`
        ),
      ],
      url: emovaRes.sourceUrl,
      method: emovaRes.method,
      status: emovaRes.status,
      accessRequirements: 'Portal público sin credenciales',
      updateFrequency: 'Novedades operativas (caché 10 min)',
      lastCheckedAt: emovaRes.lastCheckedAt,
      lastSuccessAt: emovaRes.lastSuccessAt,
      itemCount: emovaRes.publications.length + emovaRes.places.length,
      cached: !canForce,
      cacheTtlMinutes: emovaRes.cacheTtlMinutes,
      note: emovaRes.note,
    });
  }

  if (cabaRes) {
    places.push(...cabaRes.places);
    sources.push({
      id: 'ba-data-gcba',
      name: 'BA Data · Datasets Abiertos GCBA',
      agency: 'Dirección General de Ciencia de Datos / GCBA',
      jurisdictionGroup: 'caba',
      serviceType: 'CKAN y GeoJSON abiertos por Comuna y Barrio',
      categories: ['Salud', 'Educación', 'Seguridad', 'Cultura', 'Farmacias'],
      coveredJurisdictions: [
        'Ciudad Autónoma de Buenos Aires',
        location.partidoName,
      ],
      url: OFFICIAL_URLS.baDataPortal,
      method: 'live_api',
      status: cabaRes.baDataStatus,
      accessRequirements: 'Pública sin credenciales (CKAN / GeoJSON CDN)',
      updateFrequency: 'Actualización periódica de padrones',
      lastCheckedAt: cabaRes.baDataLastCheckedAt,
      lastSuccessAt: cabaRes.baDataLastSuccessAt,
      itemCount: cabaRes.places.length,
      cached: !canForce,
      cacheTtlMinutes: 360,
      note: cabaRes.baDataNote,
    });

    sources.push({
      id: 'usig-gcba',
      name: 'USIG · Datos Útiles y Normalización GCBA',
      agency: 'Unidad de Sistemas de Información Geográfica (GCBA)',
      jurisdictionGroup: 'caba',
      serviceType: 'Información territorial por coordenada en CABA',
      categories: ['Comuna', 'Barrio', 'Distrito Escolar', 'Región Sanitaria'],
      coveredJurisdictions: ['Ciudad Autónoma de Buenos Aires'],
      url: OFFICIAL_URLS.usigPortal,
      method: 'live_api',
      status: cabaRes.usigStatus,
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'API geográfica continua',
      lastCheckedAt: cabaRes.usigLastCheckedAt,
      lastSuccessAt: cabaRes.usigLastSuccessAt,
      itemCount: cabaRes.usigInfo ? 1 : 0,
      cached: !canForce,
      cacheTtlMinutes: 360,
      note: cabaRes.usigNote,
    });

    sources.push({
      id: 'epok-gcba',
      name: 'EPOK · Objetos Geográficos Públicos GCBA',
      agency: 'Gobierno de la Ciudad de Buenos Aires (USIG)',
      jurisdictionGroup: 'caba',
      serviceType: 'API pública de categorías y lugares geográficos',
      categories: ['Lugares públicos', 'Servicios urbanos'],
      coveredJurisdictions: ['Ciudad Autónoma de Buenos Aires'],
      url: OFFICIAL_URLS.epokPortal,
      method: 'live_api',
      status: cabaRes.epokStatus,
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'API pública continua',
      lastCheckedAt: cabaRes.epokLastCheckedAt,
      lastSuccessAt: cabaRes.epokLastSuccessAt,
      itemCount: cabaRes.epokCategoryCount,
      cached: !canForce,
      cacheTtlMinutes: 30,
      note: cabaRes.epokNote,
    });
  }

  // 8. Provincia de Buenos Aires (Datos Abiertos PBA + IDEBA + GeoARBA)
  if (pbaRes) {
    places.push(...pbaRes.places);
    publications.push(...pbaRes.publications);
    places.push(...geoLayersRes.places);

    sources.push({
      id: 'pba-salud',
      name: 'Datos Abiertos PBA · Establecimientos de Salud',
      agency: 'Ministerio de Salud de la Provincia de Buenos Aires',
      jurisdictionGroup: 'pba',
      serviceType: 'Hospitales y C.A.P.S. (CKAN DataStore)',
      categories: ['Salud'],
      coveredJurisdictions: ['Provincia de Buenos Aires', location.partidoName],
      url: PBA_DATASETS.salud.url,
      method: 'live_api',
      status: pbaRes.healthStatus,
      accessRequirements: 'Pública sin credenciales (CKAN DataStore)',
      updateFrequency: 'Padrón provincial periódico',
      lastCheckedAt: pbaRes.lastCheckedAt,
      lastSuccessAt: pbaRes.healthStatus === 'ok' ? pbaRes.lastCheckedAt : null,
      itemCount: pbaRes.places.filter(
        (p) => p.category === 'hospital' || p.category === 'centro_salud'
      ).length,
      cached: !canForce,
      cacheTtlMinutes: 360,
      note: pbaRes.healthNote,
    });

    sources.push({
      id: 'pba-educacion',
      name: 'Datos Abiertos PBA · Establecimientos Educativos',
      agency: 'Dirección General de Cultura y Educación PBA',
      jurisdictionGroup: 'pba',
      serviceType: 'Escuelas estatales (CKAN DataStore)',
      categories: ['Educación'],
      coveredJurisdictions: ['Provincia de Buenos Aires', location.partidoName],
      url: PBA_DATASETS.educacion.url,
      method: 'live_api',
      status: pbaRes.eduStatus,
      accessRequirements: 'Pública sin credenciales (CKAN DataStore)',
      updateFrequency: 'Actualización anual / semestral',
      lastCheckedAt: pbaRes.lastCheckedAt,
      lastSuccessAt: pbaRes.eduStatus === 'ok' ? pbaRes.lastCheckedAt : null,
      itemCount: pbaRes.places.filter(
        (p) => p.category === 'educacion' && p.sourceId === 'pba-educacion'
      ).length,
      cached: !canForce,
      cacheTtlMinutes: 360,
      note: pbaRes.eduNote,
    });

    sources.push({
      id: 'pba-cultura',
      name: 'Datos Abiertos PBA · Cultura y Agenda Cultural',
      agency: 'Instituto Cultural de la Provincia de Buenos Aires',
      jurisdictionGroup: 'pba',
      serviceType: 'Espacios y eventos culturales (CKAN DataStore)',
      categories: ['Cultura', 'Eventos'],
      coveredJurisdictions: ['Provincia de Buenos Aires', location.partidoName],
      url: PBA_DATASETS.cultura.url,
      method: 'live_api',
      status: pbaRes.culturaStatus,
      accessRequirements: 'Pública sin credenciales (CKAN DataStore)',
      updateFrequency: 'Agenda y padrón periódico (no tiempo real)',
      lastCheckedAt: pbaRes.lastCheckedAt,
      lastSuccessAt:
        pbaRes.culturaStatus === 'ok' || pbaRes.culturaStatus === 'degraded'
          ? pbaRes.lastCheckedAt
          : null,
      itemCount:
        pbaRes.places.filter((p) => p.category === 'cultura').length +
        pbaRes.publications.length,
      cached: !canForce,
      cacheTtlMinutes: 360,
      note: pbaRes.culturaNote,
    });

    sources.push({
      id: 'pba-seguridad',
      name: 'Datos Abiertos PBA · Comisarías y Dependencias',
      agency: 'Ministerio de Seguridad de la Provincia de Buenos Aires',
      jurisdictionGroup: 'pba',
      serviceType: 'Seguridad ciudadana geolocalizada (CKAN DataStore)',
      categories: ['Seguridad'],
      coveredJurisdictions: ['Provincia de Buenos Aires', location.partidoName],
      url: PBA_DATASETS.comisarias.url,
      method: 'live_api',
      status: pbaRes.seguridadStatus,
      accessRequirements: 'Pública sin credenciales (CKAN DataStore)',
      updateFrequency: 'Actualización periódica provincial',
      lastCheckedAt: pbaRes.lastCheckedAt,
      lastSuccessAt:
        pbaRes.seguridadStatus === 'ok' ? pbaRes.lastCheckedAt : null,
      itemCount: pbaRes.places.filter((p) => p.sourceId === 'pba-seguridad')
        .length,
      cached: !canForce,
      cacheTtlMinutes: 360,
      note: pbaRes.seguridadNote,
    });

    sources.push({
      id: 'pba-organismos',
      name: 'Datos Abiertos PBA · Organismos, Universidades y BAPRO',
      agency: 'IDEBA / Min. Transporte PBA / Banco Provincia',
      jurisdictionGroup: 'pba',
      serviceType: 'Universidades, juzgados viales y sucursales bancarias',
      categories: ['Educación', 'Organismos oficiales', 'Tránsito'],
      coveredJurisdictions: ['Provincia de Buenos Aires', location.partidoName],
      url: PBA_DATASETS.vial.url,
      method: 'live_api',
      status: pbaRes.organismosStatus,
      accessRequirements: 'Pública sin credenciales (CKAN DataStore)',
      updateFrequency: 'Actualización periódica provincial',
      lastCheckedAt: pbaRes.lastCheckedAt,
      lastSuccessAt:
        pbaRes.organismosStatus === 'ok' || pbaRes.organismosStatus === 'degraded'
          ? pbaRes.lastCheckedAt
          : null,
      itemCount: pbaRes.places.filter((p) => p.sourceId === 'pba-organismos')
        .length,
      cached: !canForce,
      cacheTtlMinutes: 360,
      note: pbaRes.organismosNote,
    });

    sources.push({
      id: 'ideba-wms-wfs',
      name: 'IDEBA · Capas Geográficas WMS y WFS',
      agency: 'Infraestructura de Datos Espaciales de Buenos Aires',
      jurisdictionGroup: 'pba',
      serviceType: 'Geoservicios WMS/WFS (salud, seguridad, bomberos, trenes)',
      categories: ['Cartografía', 'Salud', 'Seguridad', 'Transporte'],
      coveredJurisdictions: ['Provincia de Buenos Aires'],
      url: OFFICIAL_URLS.idebaHome,
      method: 'live_api',
      status: geoLayersRes.idebaStatus,
      accessRequirements: 'Pública sin credenciales (OGC WMS/WFS)',
      updateFrequency: 'Cartografía provincial continua',
      lastCheckedAt: geoLayersRes.idebaLastCheckedAt,
      lastSuccessAt: geoLayersRes.idebaLastSuccessAt,
      itemCount:
        geoLayersRes.mapLayers.filter((l) => l.provider === 'IDEBA').length +
        geoLayersRes.places.length,
      cached: !canForce,
      cacheTtlMinutes: 360,
      note: geoLayersRes.idebaNote,
    });

    sources.push({
      id: 'geoarba-wms',
      name: 'GeoARBA · Capas Catastrales y Centros ARBA',
      agency: 'Agencia de Recaudación de la Provincia de Buenos Aires (ARBA)',
      jurisdictionGroup: 'pba',
      serviceType: 'Geoservicios WMS (partidos, secciones, manzanas)',
      categories: ['Catastro', 'Límites territoriales'],
      coveredJurisdictions: ['Provincia de Buenos Aires'],
      url: OFFICIAL_URLS.geoArbaHome,
      method: 'live_api',
      status: geoLayersRes.geoArbaStatus,
      accessRequirements: 'Pública sin credenciales (OGC WMS)',
      updateFrequency: 'Cartografía catastral provincial',
      lastCheckedAt: geoLayersRes.geoArbaLastCheckedAt,
      lastSuccessAt: geoLayersRes.geoArbaLastSuccessAt,
      itemCount: geoLayersRes.mapLayers.filter((l) => l.provider === 'GeoARBA')
        .length,
      cached: !canForce,
      cacheTtlMinutes: 360,
      note: geoLayersRes.geoArbaNote,
    });
  } else if (!jurisdiction.isCaba) {
    sources.push({
      id: 'salud-jurisdiccional',
      name: `Ministerio de Salud · ${location.provinceName}`,
      agency: 'Ministerio de Salud de la Nación / Provincial',
      jurisdictionGroup: 'nacion',
      serviceType: 'Salud y emergencias',
      categories: ['Salud'],
      coveredJurisdictions: [location.provinceName],
      url: OFFICIAL_URLS.saludNacion,
      method: 'official_reference',
      status: 'reference_only',
      accessRequirements: 'Referencia web oficial',
      updateFrequency: 'Portal institucional',
      lastCheckedAt: generatedAt,
      lastSuccessAt: null,
      itemCount: 0,
      cached: false,
      cacheTtlMinutes: 360,
      note: 'Referencia oficial sanitaria para la jurisdicción (sin padrón abierto directo integrado aún para esta provincia).',
    });
  }

  // 9. Secretaría de Transporte Nación (Terminales SUBE) + GCBA Tránsito + AySA + CNRT
  places.push(...worksRes.subePlaces);
  sources.push({
    id: 'transporte-nacion-sube',
    name: 'Secretaría de Transporte · Terminales Automáticas SUBE',
    agency: 'Secretaría de Transporte de la Nación',
    jurisdictionGroup: 'nacion',
    serviceType: 'GeoJSON abierto de Terminales Automáticas SUBE',
    categories: ['Transporte', 'SUBE'],
    coveredJurisdictions: ['Red Nacional SUBE (Argentina)'],
    url: 'https://datos.transporte.gob.ar/dataset/terminales-automaticas-sube',
    method: 'live_api',
    status: worksRes.subeStatus,
    accessRequirements: 'Pública sin credenciales (GeoJSON)',
    updateFrequency: 'Padrón oficial publicado en datos.transporte.gob.ar',
    datasetUpdatedAt: '2019-10-01',
    lastCheckedAt: worksRes.subeLastCheckedAt,
    lastSuccessAt: worksRes.subeLastSuccessAt,
    itemCount: worksRes.subePlaces.length,
    cached: !canForce,
    cacheTtlMinutes: 720,
    note: worksRes.subeNote,
  });

  if (jurisdiction.isCaba) {
    publications.push(...worksRes.gcbaCortesPublications);
    sources.push({
      id: 'gcba-transito-cortes',
      name: 'GCBA · Cortes de Tránsito y Obras',
      agency: 'Secretaría de Transporte y Obras Públicas (GCBA)',
      jurisdictionGroup: 'caba',
      serviceType: 'API REST JSON de cortes de calzada vigentes',
      categories: ['Cortes de calles', 'Tránsito', 'Obras'],
      coveredJurisdictions: ['Ciudad Autónoma de Buenos Aires'],
      url: 'https://buenosaires.gob.ar/desarrollourbano/transporte/apitransporte',
      method:
        worksRes.gcbaCortesStatus === 'reference_only'
          ? 'official_reference'
          : 'live_api',
      status: worksRes.gcbaCortesStatus,
      accessRequirements: 'Credenciales gratuitas API Transporte GCBA',
      updateFrequency: 'Actualización continua en horario operativo',
      lastCheckedAt: worksRes.gcbaCortesLastCheckedAt,
      lastSuccessAt: worksRes.gcbaCortesLastSuccessAt,
      itemCount: worksRes.gcbaCortesPublications.length,
      cached: !canForce,
      cacheTtlMinutes: 5,
      note: worksRes.gcbaCortesNote,
    });
  }

  if (worksRes.aysaApplies) {
    sources.push({
      id: 'aysa-cortes',
      name: 'AySA · Interrupción de Servicio de Agua',
      agency: 'Agua y Saneamientos Argentinos (AySA)',
      jurisdictionGroup: 'nacion',
      serviceType: 'Consulta por domicilio/cuenta con verificación',
      categories: ['Servicios públicos', 'Agua'],
      coveredJurisdictions: ['CABA y 26 partidos del GBA (área AySA)'],
      url: AYSA_INTERRUPTION_URL,
      method: 'official_reference',
      status: 'reference_only',
      accessRequirements:
        'Consulta individual por número de cuenta/domicilio y captcha en web oficial (0800-321-2482)',
      updateFrequency: 'Consulta oficial bajo demanda',
      lastCheckedAt: generatedAt,
      lastSuccessAt: null,
      itemCount: 0,
      cached: false,
      cacheTtlMinutes: 360,
      note: 'La verificación de cortes de AySA requiere número de cuenta o domicilio con captcha en aysa.com.ar; acceso directo oficial disponible (0800-321-2482).',
    });
  }

  // CNRT & SUBE (official reference)
  sources.push({
    id: 'cnrt-sube-transporte',
    name: 'CNRT y Red SUBE',
    agency: 'Comisión Nacional de Regulación del Transporte / Nación Servicios',
    jurisdictionGroup: 'nacion',
    serviceType: 'Colectivos y tarjeta SUBE',
    categories: ['Transporte'],
    coveredJurisdictions: jurisdiction.isAmba
      ? ['AMBA', location.partidoName]
      : ['Red Nacional / Localidades adheridas a SUBE'],
    url: OFFICIAL_URLS.cnrtHome,
    method: 'official_reference',
    status: 'reference_only',
    accessRequirements: 'Portal público sin API abierta de arribos',
    updateFrequency: 'Canales institucionales',
    lastCheckedAt: generatedAt,
    lastSuccessAt: null,
    itemCount: 0,
    cached: false,
    cacheTtlMinutes: 360,
    note: 'Canales oficiales para reclamos de transporte automotor (CNRT) y puntos/gestiones SUBE (sin API pública de arribos en tiempo real).',
  });

  // 10. Official pharmacy chain locators (Farmacity, Farmaonline, FarmaPlus, Simplicity) + OpenStreetMap
  places.push(...pharmacyChainsRes.places);
  sources.push({
    id: 'pharmacy-chains-vtex',
    name: 'Cadenas de Farmacias · Localizadores Oficiales',
    agency: 'Farmacity / Farmaonline / FarmaPlus / Simplicity',
    jurisdictionGroup: 'nacion',
    serviceType: 'API pública de sucursales y horarios por coordenada',
    categories: ['Farmacias', 'Comercios'],
    coveredJurisdictions: ['Cobertura nacional según sucursales oficiales'],
    url: 'https://www.farmacity.com/sucursales',
    method: 'live_api',
    status: pharmacyChainsRes.status,
    accessRequirements: 'Pública sin credenciales',
    updateFrequency: 'Consulta directa por coordenada (caché 6h)',
    lastCheckedAt: pharmacyChainsRes.lastCheckedAt,
    lastSuccessAt: pharmacyChainsRes.lastSuccessAt,
    itemCount: pharmacyChainsRes.places.length,
    cached: !canForce,
    cacheTtlMinutes: 360,
    note: pharmacyChainsRes.note,
  });

  places.push(...osmPlacesRes.places);
  sources.push({
    id: 'openstreetmap',
    name: 'OpenStreetMap · Farmacias, Plazas y Comercios',
    agency: 'OpenStreetMap (Nominatim & Photon)',
    jurisdictionGroup: 'nacion',
    serviceType: 'Datos geográficos abiertos (ODbL)',
    categories: ['Farmacias', 'Espacios verdes', 'Comercios'],
    coveredJurisdictions: ['Toda la República Argentina'],
    url: 'https://www.openstreetmap.org/',
    method: 'live_api',
    status: osmPlacesRes.status,
    accessRequirements: 'Pública sin credenciales',
    updateFrequency: 'Datos comunitarios abiertos (caché 6h)',
    lastCheckedAt: osmPlacesRes.lastCheckedAt,
    lastSuccessAt: osmPlacesRes.lastSuccessAt,
    itemCount: osmPlacesRes.places.length,
    cached: !canForce,
    cacheTtlMinutes: 360,
    note: osmPlacesRes.note,
  });

  // Deduplicate overlapping places (e.g. BA Data + Chain API + OSM for same branch) while enriching missing metadata
  const dedupedPlaces: DirectoryPlace[] = [];
  const distSq = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
    const dLat = (a.lat - b.lat) * 111.32;
    const dLng = (a.lng - b.lng) * 91.5;
    return dLat * dLat + dLng * dLng;
  };

  for (const pl of places) {
    const plName = normalizeKey(pl.name);
    const plBrand = pl.brand ? normalizeKey(pl.brand) : '';
    const existing = dedupedPlaces.find((ex) => {
      if (ex.category !== pl.category) return false;
      if (ex.coordinates && pl.coordinates) {
        const km2 = distSq(ex.coordinates, pl.coordinates);
        if (plBrand && ex.brand && normalizeKey(ex.brand) === plBrand && km2 < 0.015) {
          return true; // Same chain branch within ~120m
        }
        if (km2 < 0.005) {
          const exName = normalizeKey(ex.name);
          if (
            exName === plName ||
            exName.includes(plName) ||
            plName.includes(exName)
          ) {
            return true;
          }
        }
      }
      return (
        ex.name &&
        plName === normalizeKey(ex.name) &&
        normalizeKey(ex.addressLabel) === normalizeKey(pl.addressLabel)
      );
    });

    if (existing) {
      if (!existing.hoursLabel && pl.hoursLabel) existing.hoursLabel = pl.hoursLabel;
      if (!existing.phone && pl.phone) existing.phone = pl.phone;
      if (!existing.website && pl.website) existing.website = pl.website;
      if (!existing.brand && pl.brand) existing.brand = pl.brand;
      if (!existing.placeKind && pl.placeKind) existing.placeKind = pl.placeKind;
      if (!existing.coordinates && pl.coordinates) existing.coordinates = pl.coordinates;
      continue;
    }

    dedupedPlaces.push({ ...pl });
  }

  // 11. News Media RSS outlets (Infobae, TN, C5N, La Nación, Clarín)
  publications.push(...newsMediaRes.publications);
  for (const outlet of newsMediaRes.outlets) {
    sources.push({
      id: outlet.id,
      name: outlet.name,
      agency: outlet.agency,
      jurisdictionGroup: 'medios',
      serviceType: 'Feed RSS público oficial',
      categories: ['Noticias'],
      coveredJurisdictions: ['Argentina (filtrado dinámico por localidad/alcance)'],
      url: outlet.homeUrl,
      method: 'live_api',
      status: outlet.status,
      accessRequirements: 'RSS público sin credenciales',
      updateFrequency: 'Actualización continua (caché 20 min)',
      lastCheckedAt: outlet.lastCheckedAt,
      lastSuccessAt: outlet.lastSuccessAt,
      itemCount: newsMediaRes.publications.filter(
        (p) => p.sourceId === outlet.id
      ).length,
      cached: !canForce,
      cacheTtlMinutes: 20,
      note: outlet.note,
    });
  }

  // Normalize missing metadata fields across all places & publications
  const normalizedPlaces: DirectoryPlace[] = dedupedPlaces.map((pl) => ({
    ...pl,
    sourceAgency: pl.sourceAgency || pl.sourceName,
    geographicCoverage:
      pl.geographicCoverage || `${pl.partidoName}, ${location.provinceName}`,
  }));

  const normalizedPublications: CivicPublication[] = publications.map((pub) => ({
    ...pub,
    sourceAgency: pub.sourceAgency || pub.sourceName,
    geographicCoverage:
      pub.geographicCoverage ||
      `${location.partidoName}, ${location.provinceName}`,
  }));

  // Sort publications: urgent -> precaution -> resolved -> informative, and local_specific first
  const severityRank: Record<AlertSeverity, number> = {
    urgente: 0,
    precaucion: 1,
    resuelto: 2,
    informativo: 3,
  };
  const scopeRank: Record<GeographicScope, number> = {
    local_specific: 0,
    corridor_regional: 1,
    jurisdiction_general: 2,
    general_national: 3,
  };

  normalizedPublications.sort((a, b) => {
    const sr = severityRank[a.severity] - severityRank[b.severity];
    if (sr !== 0) return sr;
    const sc = scopeRank[a.geographicScope] - scopeRank[b.geographicScope];
    if (sc !== 0) return sc;
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });

  // Build Complete Technical Source Registry (for "Fuentes de información")
  const sourceById = new Map(sources.map((s) => [s.id, s]));
  const pbaPlaceholderChecked = pbaRes?.lastCheckedAt ?? generatedAt;
  const cabaPlaceholderChecked = cabaRes?.baDataLastCheckedAt ?? generatedAt;

  const sourceRegistry: OfficialSourceCatalogEntry[] = [
    // Nación
    {
      id: 'georef-argentina',
      name: 'API Georef (datos.gob.ar)',
      agency: 'Instituto Geográfico Nacional / INDEC / Innovación Pública',
      jurisdictionGroup: 'nacion',
      url: `${OFFICIAL_URLS.georefBase}/provincias`,
      serviceType: 'API REST JSON',
      categories: ['Provincias', 'Departamentos', 'Localidades', 'Calles'],
      geographicCoverage: 'Toda la República Argentina (24 jurisdicciones)',
      accessRequirements: 'Pública sin credenciales ni API Key',
      updateFrequency: 'Actualización oficial continua (BAHRA / INDEC)',
      license: 'Datos Abiertos Argentina (CC-BY 4.0)',
      status: georefHealth.status,
      lastCheckedAt: georefHealth.lastCheckedAt,
      lastSuccessAt: georefHealth.lastSuccessAt ?? generatedAt,
      applicableToCurrentLocation: true,
      note: 'Resuelve el selector jerárquico de provincia, partido, localidad, localidad censal, calles y coordenadas.',
    },
    {
      id: 'nacion-datos-gob-ar',
      name: 'Datos Argentina (Portal CKAN)',
      agency: 'Subsecretaría de Innovación Administrativa',
      jurisdictionGroup: 'nacion',
      url: OFFICIAL_URLS.datosGobAr,
      serviceType: 'API CKAN v3 JSON',
      categories: ['Catálogo nacional abierto'],
      geographicCoverage: 'República Argentina',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Según organismo publicador',
      license: 'Datos Abiertos Argentina (CC-BY 4.0)',
      status: nacionRes.ckanStatus,
      lastCheckedAt: nacionRes.ckanLastCheckedAt,
      lastSuccessAt: nacionRes.ckanLastSuccessAt,
      applicableToCurrentLocation: true,
      note: nacionRes.ckanNote,
    },
    {
      id: 'nacion-infra-dcat',
      name: 'Infraestructura Datos Argentina (DCAT)',
      agency: 'Secretaría de Innovación Pública',
      jurisdictionGroup: 'nacion',
      url: OFFICIAL_URLS.infraDatosGobAr,
      serviceType: 'Archivo DCAT JSON',
      categories: ['Salud', 'Metadatos nacionales'],
      geographicCoverage: 'República Argentina',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Archivo histórico / periódico',
      license: 'Datos Abiertos Argentina (CC-BY 4.0)',
      datasetUpdatedAt: nacionRes.dcatModifiedAt,
      status: nacionRes.dcatStatus,
      lastCheckedAt: nacionRes.dcatLastCheckedAt,
      lastSuccessAt: nacionRes.dcatLastSuccessAt,
      applicableToCurrentLocation: true,
      note: nacionRes.dcatNote,
    },
    {
      id: 'transporte-nacion-aeropuertos',
      name: 'Transporte Nación · Aeropuertos',
      agency: 'Ministerio de Transporte de la Nación / ANAC',
      jurisdictionGroup: 'nacion',
      url: OFFICIAL_URLS.transporteAeropuertos,
      serviceType: 'CSV Abierto',
      categories: ['Transporte', 'Aeródromos'],
      geographicCoverage: 'República Argentina',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Actualización periódica de padrón',
      license: 'Datos Abiertos Argentina',
      status: nacionRes.airportsStatus,
      lastCheckedAt: nacionRes.airportsLastCheckedAt,
      lastSuccessAt: nacionRes.airportsLastSuccessAt,
      applicableToCurrentLocation: true,
      note: nacionRes.airportsNote,
    },
    {
      id: 'ign-wms',
      name: 'IGN · Geoservicios OGC WMS',
      agency: 'Instituto Geográfico Nacional',
      jurisdictionGroup: 'nacion',
      url: OFFICIAL_URLS.ignOgc,
      serviceType: 'OGC WMS 1.1.1 / 1.3.0',
      categories: ['Límites políticos', 'Áreas protegidas', 'Cartografía'],
      geographicCoverage: 'República Argentina',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Cartografía oficial continua',
      license: 'IGN Datos Geoespaciales Abiertos',
      status: geoLayersRes.ignStatus,
      lastCheckedAt: geoLayersRes.ignLastCheckedAt,
      lastSuccessAt: geoLayersRes.ignLastSuccessAt,
      applicableToCurrentLocation: true,
      note: geoLayersRes.ignNote,
    },
    {
      id: 'smn-wmo-alertas',
      name: 'SMN · Alertas Meteorológicas Oficiales (CAP)',
      agency: 'Servicio Meteorológico Nacional (vía WMO SWIC)',
      jurisdictionGroup: 'nacion',
      url: smnRes.sourceUrl,
      serviceType: 'Feed CAP XML oficial con polígonos',
      categories: ['Alertas meteorológicas', 'Clima'],
      geographicCoverage: 'Toda la República Argentina (24 jurisdicciones)',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Actualización continua (caché 10 min)',
      license: 'Información pública oficial SMN / WMO SWIC',
      status: smnRes.status,
      lastCheckedAt: smnRes.lastCheckedAt,
      lastSuccessAt: smnRes.lastSuccessAt,
      applicableToCurrentLocation: true,
      note: smnRes.note,
    },
    {
      id: 'transporte-nacion-sube',
      name: 'Transporte Nación · Terminales Automáticas SUBE',
      agency: 'Secretaría de Transporte de la Nación',
      jurisdictionGroup: 'nacion',
      url: 'https://datos.transporte.gob.ar/dataset/terminales-automaticas-sube',
      serviceType: 'GeoJSON Abierto',
      categories: ['Transporte', 'SUBE'],
      geographicCoverage: 'Red Nacional SUBE (Argentina)',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Padrón oficial periódico',
      license: 'Datos Abiertos Argentina (CC-BY 4.0)',
      datasetUpdatedAt: '2019-10-01',
      status: worksRes.subeStatus,
      lastCheckedAt: worksRes.subeLastCheckedAt,
      lastSuccessAt: worksRes.subeLastSuccessAt,
      applicableToCurrentLocation: true,
      note: worksRes.subeNote,
    },
    {
      id: 'vialidad-nacional',
      name: 'Vialidad Nacional · Estado de Rutas',
      agency: 'Dirección Nacional de Vialidad',
      jurisdictionGroup: 'nacion',
      url: VIALIDAD_RUTAS_URL,
      serviceType: 'Portal institucional oficial',
      categories: ['Rutas', 'Tránsito'],
      geographicCoverage: 'Red Vial Nacional (Argentina)',
      accessRequirements: 'Portal público web (sin API JSON abierta)',
      updateFrequency: 'Partes viales oficiales',
      license: 'Información pública oficial',
      status: 'reference_only',
      lastCheckedAt: generatedAt,
      lastSuccessAt: null,
      applicableToCurrentLocation: true,
      note: 'Portal oficial de estado de rutas nacionales de Vialidad Nacional.',
    },
    {
      id: 'aysa-cortes',
      name: 'AySA · Interrupción de Servicio de Agua',
      agency: 'Agua y Saneamientos Argentinos (AySA)',
      jurisdictionGroup: 'nacion',
      url: AYSA_INTERRUPTION_URL,
      serviceType: 'Portal de consulta por domicilio/cuenta',
      categories: ['Servicios públicos', 'Agua'],
      geographicCoverage: 'CABA y 26 partidos del GBA',
      accessRequirements: 'Consulta por número de cuenta/domicilio con captcha (0800-321-2482)',
      updateFrequency: 'Consulta oficial bajo demanda',
      license: 'Información pública operativa',
      status: 'reference_only',
      lastCheckedAt: generatedAt,
      lastSuccessAt: null,
      applicableToCurrentLocation: worksRes.aysaApplies,
      note: worksRes.aysaApplies
        ? 'Portal oficial y línea 0800-321-2482 para verificar interrupciones de agua por domicilio/cuenta.'
        : `${location.partidoName} está fuera del área de concesión de AySA.`,
    },
    {
      id: 'enre-cortes',
      name: 'ENRE · Estado del Servicio Eléctrico (Edenor / Edesur)',
      agency: 'Ente Nacional Regulador de la Electricidad',
      jurisdictionGroup: 'nacion',
      url: 'https://www.argentina.gob.ar/enre/estado-del-servicio-electrico-de-edenor-y-edesur',
      serviceType: 'API JSON oficial sin credenciales',
      categories: ['Servicios públicos', 'Cortes eléctricos'],
      geographicCoverage: 'Área Metropolitana de Buenos Aires (CABA y GBA)',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Tiempo real / cada 5-15 minutos',
      license: 'Información pública oficial',
      status: enreRes ? enreRes.status : 'reference_only',
      lastCheckedAt: enreRes?.lastCheckedAt ?? generatedAt,
      lastSuccessAt: enreRes?.lastSuccessAt ?? null,
      applicableToCurrentLocation: Boolean(enreRes),
      note:
        enreRes?.note ??
        `${location.partidoName} está fuera del área de concesión AMBA de Edenor y Edesur.`,
    },
    {
      id: 'trenes-argentinos',
      name: 'Trenes Argentinos · Estado del Servicio AMBA',
      agency: 'Operadora Ferroviaria Sociedad del Estado',
      jurisdictionGroup: 'nacion',
      url: OFFICIAL_URLS.trenesArgentinosHome,
      serviceType: 'Portal oficial + datos ferroviarios abiertos',
      categories: ['Transporte ferroviario'],
      geographicCoverage: 'Red Metropolitana de Trenes (AMBA)',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Novedades operativas del día',
      license: 'Información pública oficial',
      status: trenesRes ? trenesRes.status : 'reference_only',
      lastCheckedAt: trenesRes?.lastCheckedAt ?? generatedAt,
      lastSuccessAt: trenesRes?.lastSuccessAt ?? null,
      applicableToCurrentLocation: Boolean(trenesRes),
      note:
        trenesRes?.note ??
        'Aplica exclusivamente a partidos y comunas del AMBA con cobertura ferroviaria metropolitana.',
    },

    // Provincia de Buenos Aires
    {
      id: 'pba-salud',
      name: 'Datos Abiertos PBA · Establecimientos de Salud',
      agency: 'Ministerio de Salud PBA',
      jurisdictionGroup: 'pba',
      url: PBA_DATASETS.salud.url,
      serviceType: 'API CKAN DataStore JSON',
      categories: ['Salud', 'Hospitales', 'CAPS'],
      geographicCoverage: '135 municipios de la Provincia de Buenos Aires',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Actualización periódica provincial',
      license: 'Licencia Abierta PBA (CC-BY)',
      status: pbaRes ? pbaRes.healthStatus : 'reference_only',
      lastCheckedAt: pbaPlaceholderChecked,
      lastSuccessAt:
        pbaRes?.healthStatus === 'ok' ? pbaRes.lastCheckedAt : null,
      applicableToCurrentLocation: jurisdiction.isBuenosAiresProvince,
      note:
        pbaRes?.healthNote ??
        'Dataset exclusivo de la Provincia de Buenos Aires.',
    },
    {
      id: 'pba-educacion',
      name: 'Datos Abiertos PBA · Establecimientos Educativos',
      agency: 'Dirección General de Cultura y Educación PBA',
      jurisdictionGroup: 'pba',
      url: PBA_DATASETS.educacion.url,
      serviceType: 'API CKAN DataStore JSON',
      categories: ['Educación'],
      geographicCoverage: '135 municipios de la Provincia de Buenos Aires',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Actualización anual / semestral',
      license: 'Licencia Abierta PBA (CC-BY)',
      status: pbaRes ? pbaRes.eduStatus : 'reference_only',
      lastCheckedAt: pbaPlaceholderChecked,
      lastSuccessAt: pbaRes?.eduStatus === 'ok' ? pbaRes.lastCheckedAt : null,
      applicableToCurrentLocation: jurisdiction.isBuenosAiresProvince,
      note:
        pbaRes?.eduNote ??
        'Dataset exclusivo de la Provincia de Buenos Aires.',
    },
    {
      id: 'pba-cultura',
      name: 'Datos Abiertos PBA · Cultura y Eventos Culturales',
      agency: 'Instituto Cultural PBA',
      jurisdictionGroup: 'pba',
      url: PBA_DATASETS.cultura.url,
      serviceType: 'API CKAN DataStore JSON',
      categories: ['Cultura', 'Eventos'],
      geographicCoverage: 'Provincia de Buenos Aires',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Padrón y agenda periódica (no tiempo real)',
      license: 'Licencia Abierta PBA (CC-BY)',
      datasetUpdatedAt: '2026-11-18',
      status: pbaRes ? pbaRes.culturaStatus : 'reference_only',
      lastCheckedAt: pbaPlaceholderChecked,
      lastSuccessAt:
        pbaRes?.culturaStatus === 'ok' || pbaRes?.culturaStatus === 'degraded'
          ? pbaRes.lastCheckedAt
          : null,
      applicableToCurrentLocation: jurisdiction.isBuenosAiresProvince,
      note:
        pbaRes?.culturaNote ??
        'Dataset exclusivo de la Provincia de Buenos Aires.',
    },
    {
      id: 'pba-seguridad',
      name: 'Datos Abiertos PBA · Comisarías',
      agency: 'Ministerio de Seguridad PBA',
      jurisdictionGroup: 'pba',
      url: PBA_DATASETS.comisarias.url,
      serviceType: 'API CKAN DataStore JSON',
      categories: ['Seguridad', 'Comisarías'],
      geographicCoverage: 'Provincia de Buenos Aires',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Actualización periódica provincial',
      license: 'Licencia Abierta PBA (CC-BY)',
      datasetUpdatedAt: '2026-06-02',
      status: pbaRes ? pbaRes.seguridadStatus : 'reference_only',
      lastCheckedAt: pbaPlaceholderChecked,
      lastSuccessAt:
        pbaRes?.seguridadStatus === 'ok' ? pbaRes.lastCheckedAt : null,
      applicableToCurrentLocation: jurisdiction.isBuenosAiresProvince,
      note:
        pbaRes?.seguridadNote ??
        'Dataset exclusivo de la Provincia de Buenos Aires.',
    },
    {
      id: 'pba-organismos',
      name: 'Datos Abiertos PBA · Universidades, Juzgados Viales y BAPRO',
      agency: 'IDEBA / Min. Transporte PBA / Banco Provincia',
      jurisdictionGroup: 'pba',
      url: PBA_DATASETS.vial.url,
      serviceType: 'API CKAN DataStore JSON',
      categories: ['Educación superior', 'Seguridad vial', 'Bancos'],
      geographicCoverage: 'Provincia de Buenos Aires',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Actualización periódica provincial',
      license: 'Licencia Abierta PBA (CC-BY)',
      datasetUpdatedAt: '2026-11-18',
      status: pbaRes ? pbaRes.organismosStatus : 'reference_only',
      lastCheckedAt: pbaPlaceholderChecked,
      lastSuccessAt:
        pbaRes?.organismosStatus === 'ok' || pbaRes?.organismosStatus === 'degraded'
          ? pbaRes.lastCheckedAt
          : null,
      applicableToCurrentLocation: jurisdiction.isBuenosAiresProvince,
      note:
        pbaRes?.organismosNote ??
        'Datasets exclusivos de la Provincia de Buenos Aires.',
    },
    {
      id: 'ideba-wms-wfs',
      name: 'IDEBA · Geoservicios WMS y WFS',
      agency: 'Infraestructura de Datos Espaciales PBA',
      jurisdictionGroup: 'pba',
      url: OFFICIAL_URLS.idebaHome,
      serviceType: 'OGC WMS / WFS GeoJSON',
      categories: ['Cartografía', 'Salud', 'Seguridad', 'Bomberos', 'Ferrocarriles'],
      geographicCoverage: 'Provincia de Buenos Aires',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Cartografía provincial continua',
      license: 'IDERA / IDEBA Abierta',
      status: geoLayersRes.idebaStatus,
      lastCheckedAt: geoLayersRes.idebaLastCheckedAt,
      lastSuccessAt: geoLayersRes.idebaLastSuccessAt,
      applicableToCurrentLocation: jurisdiction.isBuenosAiresProvince,
      note: geoLayersRes.idebaNote,
    },
    {
      id: 'geoarba-wms',
      name: 'GeoARBA · Capas Catastrales WMS',
      agency: 'Agencia de Recaudación de la Provincia de Buenos Aires',
      jurisdictionGroup: 'pba',
      url: OFFICIAL_URLS.geoArbaHome,
      serviceType: 'OGC WMS (imagen raster transparente)',
      categories: ['Catastro', 'Partidos', 'Centros ARBA'],
      geographicCoverage: 'Provincia de Buenos Aires',
      accessRequirements: 'Pública sin credenciales (solo WMS)',
      updateFrequency: 'Cartografía catastral provincial',
      license: 'ARBA GeoServicios Públicos',
      status: geoLayersRes.geoArbaStatus,
      lastCheckedAt: geoLayersRes.geoArbaLastCheckedAt,
      lastSuccessAt: geoLayersRes.geoArbaLastSuccessAt,
      applicableToCurrentLocation: jurisdiction.isBuenosAiresProvince,
      note: geoLayersRes.geoArbaNote,
    },

    // CABA
    {
      id: 'ba-data-gcba',
      name: 'BA Data · Portal de Datos Abiertos GCBA',
      agency: 'Gobierno de la Ciudad Autónoma de Buenos Aires',
      jurisdictionGroup: 'caba',
      url: OFFICIAL_URLS.baDataPortal,
      serviceType: 'API CKAN + GeoJSON CDN',
      categories: ['Hospitales', 'CeSAC', 'Escuelas', 'Comisarías', 'Cultura', 'Farmacias'],
      geographicCoverage: 'Ciudad Autónoma de Buenos Aires (15 Comunas)',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Actualización periódica de padrones GCBA',
      license: 'CC-BY 4.0 / Datos Abiertos GCBA',
      status: cabaRes ? cabaRes.baDataStatus : 'reference_only',
      lastCheckedAt: cabaPlaceholderChecked,
      lastSuccessAt: cabaRes?.baDataLastSuccessAt ?? null,
      applicableToCurrentLocation: jurisdiction.isCaba,
      note:
        cabaRes?.baDataNote ??
        'Aplica exclusivamente a barrios y comunas de la Ciudad Autónoma de Buenos Aires.',
    },
    {
      id: 'usig-gcba',
      name: 'USIG · Datos Útiles GCBA',
      agency: 'Unidad de Sistemas de Información Geográfica (GCBA)',
      jurisdictionGroup: 'caba',
      url: OFFICIAL_URLS.usigPortal,
      serviceType: 'API REST JSON',
      categories: ['Comuna', 'Barrio', 'Área Hospitalaria', 'Distrito Escolar'],
      geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'API geográfica continua',
      license: 'Datos Abiertos GCBA',
      status: cabaRes ? cabaRes.usigStatus : 'reference_only',
      lastCheckedAt: cabaRes?.usigLastCheckedAt ?? generatedAt,
      lastSuccessAt: cabaRes?.usigLastSuccessAt ?? null,
      applicableToCurrentLocation: jurisdiction.isCaba,
      note:
        cabaRes?.usigNote ??
        'Aplica exclusivamente a coordenadas dentro de la Ciudad Autónoma de Buenos Aires.',
    },
    {
      id: 'epok-gcba',
      name: 'EPOK · Objetos Geográficos Públicos GCBA',
      agency: 'Gobierno de la Ciudad Autónoma de Buenos Aires',
      jurisdictionGroup: 'caba',
      url: OFFICIAL_URLS.epokPortal,
      serviceType: 'API REST JSON',
      categories: ['Categorías geográficas urbanas'],
      geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'API continua',
      license: 'Datos Abiertos GCBA',
      status: cabaRes ? cabaRes.epokStatus : 'reference_only',
      lastCheckedAt: cabaRes?.epokLastCheckedAt ?? generatedAt,
      lastSuccessAt: cabaRes?.epokLastSuccessAt ?? null,
      applicableToCurrentLocation: jurisdiction.isCaba,
      note:
        cabaRes?.epokNote ??
        'Aplica exclusivamente a la Ciudad Autónoma de Buenos Aires.',
    },
    {
      id: 'emova-subte',
      name: 'EMOVA · Estado del Subte y Premetro',
      agency: 'EMOVA / Subterráneos de Buenos Aires',
      jurisdictionGroup: 'caba',
      url: OFFICIAL_URLS.emovaHome,
      serviceType: 'Portal oficial',
      categories: ['Subte', 'Premetro'],
      geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Novedades operativas (sin credenciales GCBA)',
      license: 'Información pública operativa',
      status: emovaRes ? emovaRes.status : 'reference_only',
      lastCheckedAt: emovaRes?.lastCheckedAt ?? generatedAt,
      lastSuccessAt: emovaRes?.lastSuccessAt ?? null,
      applicableToCurrentLocation: jurisdiction.isCaba,
      note:
        emovaRes?.note ??
        'Aplica exclusivamente a la Ciudad Autónoma de Buenos Aires.',
    },
    {
      id: 'gcba-transito-cortes',
      name: 'GCBA · API de Tránsito y Cortes de Calzada',
      agency: 'Secretaría de Transporte y Obras Públicas (GCBA)',
      jurisdictionGroup: 'caba',
      url: 'https://buenosaires.gob.ar/desarrollourbano/transporte/apitransporte',
      serviceType: 'API REST JSON',
      categories: ['Cortes de calles', 'Tránsito', 'Obras'],
      geographicCoverage: 'Ciudad Autónoma de Buenos Aires',
      accessRequirements: 'Credenciales gratuitas API Transporte GCBA',
      updateFrequency: 'Actualización continua en horario operativo',
      license: 'Datos Abiertos GCBA',
      status: jurisdiction.isCaba ? worksRes.gcbaCortesStatus : 'reference_only',
      lastCheckedAt: worksRes.gcbaCortesLastCheckedAt,
      lastSuccessAt: worksRes.gcbaCortesLastSuccessAt,
      applicableToCurrentLocation: jurisdiction.isCaba,
      note: worksRes.gcbaCortesNote,
    },

    // Municipal
    {
      id: 'san-fernando-noticias',
      name: 'Municipalidad de San Fernando · Prensa y Ficha Territorial',
      agency: 'Municipalidad de San Fernando',
      jurisdictionGroup: 'municipal',
      url: OFFICIAL_URLS.sanFernandoNoticias,
      serviceType: 'Portal institucional municipal',
      categories: ['Noticias', 'Obras', 'Seguridad', 'Servicios'],
      geographicCoverage: 'Partido de San Fernando, Buenos Aires',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Publicación diaria municipal',
      license: 'Portal oficial municipal',
      status:
        sourceById.get('san-fernando-noticias')?.status ?? 'reference_only',
      lastCheckedAt:
        sourceById.get('san-fernando-noticias')?.lastCheckedAt ?? generatedAt,
      lastSuccessAt:
        sourceById.get('san-fernando-noticias')?.lastSuccessAt ?? null,
      applicableToCurrentLocation: jurisdiction.hasMunicipalLiveScraper,
      note:
        sourceById.get('san-fernando-noticias')?.note ??
        'Conector municipal piloto para el Partido de San Fernando.',
    },
    {
      id: 'pharmacy-chains-vtex',
      name: 'Localizadores oficiales de cadenas (Farmacity, Farmaonline, FarmaPlus, Simplicity)',
      agency: 'Farmacity / Farmaonline / FarmaPlus / Simplicity',
      jurisdictionGroup: 'nacion',
      url: 'https://www.farmacity.com/sucursales',
      serviceType: 'API JSON pública por coordenada',
      categories: ['Farmacias', 'Comercios', 'Puntos de retiro'],
      geographicCoverage: 'Sucursales y puntos de retiro verificados en Argentina',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Consulta directa por coordenada',
      license: 'Información pública comercial oficial',
      status: pharmacyChainsRes.status,
      lastCheckedAt: pharmacyChainsRes.lastCheckedAt,
      lastSuccessAt: pharmacyChainsRes.lastSuccessAt,
      applicableToCurrentLocation: true,
      note: pharmacyChainsRes.note,
    },
    {
      id: 'openstreetmap',
      name: 'OpenStreetMap (Nominatim & Photon)',
      agency: 'Fundación OpenStreetMap / Komoot Photon',
      jurisdictionGroup: 'nacion',
      url: 'https://www.openstreetmap.org/',
      serviceType: 'API pública de geocodificación y POIs',
      categories: ['Farmacias', 'Espacios verdes', 'Comercios'],
      geographicCoverage: 'Toda la República Argentina',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Actualización comunitaria continua',
      license: 'ODbL (Open Database License)',
      status: osmPlacesRes.status,
      lastCheckedAt: osmPlacesRes.lastCheckedAt,
      lastSuccessAt: osmPlacesRes.lastSuccessAt,
      applicableToCurrentLocation: true,
      note: osmPlacesRes.note,
    },
    ...newsMediaRes.outlets.map((outlet) => ({
      id: outlet.id,
      name: outlet.name,
      agency: outlet.agency,
      jurisdictionGroup: 'medios' as const,
      url: outlet.homeUrl,
      serviceType: 'Feed RSS XML público',
      categories: ['Noticias'],
      geographicCoverage: 'Argentina (clasificado dinámicamente por localidad/municipio/general)',
      accessRequirements: 'Pública sin credenciales',
      updateFrequency: 'Actualización continua (caché 20 min)',
      license: 'RSS público editorial (titular, extracto breve y enlace original)',
      status: outlet.status,
      lastCheckedAt: outlet.lastCheckedAt,
      lastSuccessAt: outlet.lastSuccessAt,
      applicableToCurrentLocation: true,
      note: outlet.note,
    })),
  ];

  const institutionalProfile =
    virreyesProfileRes?.data ??
    buildGenericInstitutionalProfile(
      location,
      jurisdiction.hasMunicipalLiveScraper,
      generatedAt,
      cabaRes?.usigInfo ?? null
    );

  return {
    location,
    jurisdiction,
    publications: normalizedPublications,
    places: normalizedPlaces,
    institutionalProfile,
    sources,
    sourceRegistry,
    mapLayers: geoLayersRes.mapLayers,
    generatedAt,
  };
}
