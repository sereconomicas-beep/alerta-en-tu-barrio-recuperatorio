import { load } from 'cheerio';
import type {
  CivicPublication,
  FreshnessStatus,
  GeographicScope,
  ResolvedLocation,
  SourceHealthStatus,
} from '../../src/types.ts';

interface FeedEndpoint {
  url: string;
  section: string;
}

interface MediaOutletConfig {
  id: string;
  name: string;
  agency: string;
  homeUrl: string;
  feeds: FeedEndpoint[];
}

const MEDIA_OUTLETS: MediaOutletConfig[] = [
  {
    id: 'infobae',
    name: 'Infobae',
    agency: 'Infobae Argentina',
    homeUrl: 'https://www.infobae.com/argentina/',
    feeds: [
      {
        url: 'https://www.infobae.com/arc/outboundfeeds/rss/category/sociedad/',
        section: 'Sociedad',
      },
      {
        url: 'https://www.infobae.com/arc/outboundfeeds/rss/category/politica/',
        section: 'Política',
      },
    ],
  },
  {
    id: 'tn',
    name: 'TN',
    agency: 'Todo Noticias (Artear)',
    homeUrl: 'https://tn.com.ar/',
    feeds: [{ url: 'https://tn.com.ar/rss.xml', section: 'General' }],
  },
  {
    id: 'c5n',
    name: 'C5N',
    agency: 'C5N',
    homeUrl: 'https://www.c5n.com/',
    feeds: [
      {
        url: 'https://www.c5n.com/rss/pages/sociedad.xml',
        section: 'Sociedad',
      },
      {
        url: 'https://www.c5n.com/rss/pages/politica.xml',
        section: 'Política',
      },
      {
        url: 'https://www.c5n.com/rss/pages/economia.xml',
        section: 'Economía',
      },
    ],
  },
  {
    id: 'lanacion',
    name: 'La Nación',
    agency: 'LA NACION',
    homeUrl: 'https://www.lanacion.com.ar/',
    feeds: [
      {
        url: 'https://www.lanacion.com.ar/arc/outboundfeeds/rss/category/sociedad/',
        section: 'Sociedad',
      },
      {
        url: 'https://www.lanacion.com.ar/arc/outboundfeeds/rss/category/politica/',
        section: 'Política',
      },
    ],
  },
  {
    id: 'clarin',
    name: 'Clarín',
    agency: 'Clarín',
    homeUrl: 'https://www.clarin.com/',
    feeds: [
      { url: 'https://www.clarin.com/rss/ciudades/', section: 'Ciudades' },
      { url: 'https://www.clarin.com/rss/sociedad/', section: 'Sociedad' },
      { url: 'https://www.clarin.com/rss/policiales/', section: 'Policiales' },
    ],
  },
];

interface RawMediaArticle {
  outletId: string;
  outletName: string;
  outletAgency: string;
  outletHomeUrl: string;
  section: string;
  title: string;
  description: string;
  url: string;
  publishedAt: string | null;
  publishedLabel: string;
  freshness: FreshnessStatus;
  imageUrl?: string;
}

export interface OutletHealthSnapshot {
  id: string;
  name: string;
  agency: string;
  homeUrl: string;
  status: SourceHealthStatus;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  rawCount: number;
  note: string;
}

export interface NewsMediaResult {
  publications: CivicPublication[];
  outlets: OutletHealthSnapshot[];
}

const CACHE_TTL_MS = 20 * 60 * 1000;
let mediaCache: {
  articles: RawMediaArticle[];
  outlets: OutletHealthSnapshot[];
  fetchedAtMs: number;
} | null = null;

const NON_CIVIC_OR_FOREIGN_PATH_RE =
  /\/(mexico|colombia|peru|espana|estados-unidos|venezuela|chile|uruguay|mundo|internacionales|deportes|futbol|tenis|basquet|automovilismo|espectaculos|teleshow|show|fama|astrologia|horoscopo|tecno|gaming|recetas|gastronomia|estilo|tendencias|entretenimiento|autos|turismo)\//i;

const AMBIGUOUS_LOC_TERMS = new Set([
  'victoria',
  'tigre',
  'pilar',
  'moreno',
  'flores',
  'belgrano',
  'san martin',
  'santa fe',
  'salta',
  'mendoza',
  'cordoba',
  'tucuman',
  'neuquen',
  'jujuy',
  'catamarca',
  'la rioja',
  'centro',
  'capital',
  'general',
  'san miguel',
  'merlo',
  'esperanza',
  'concepcion',
  'banda',
  'union',
  'progreso',
  'libertad',
  'maipu',
  'san lorenzo',
  'san juan',
  'san luis',
  'corrientes',
  'misiones',
  'formosa',
  'federal',
  'palma',
]);

const KNOWN_ARG_PLACES: Array<{
  key: string;
  provinceMatch?: string;
  isCabaBarrio?: boolean;
}> = [
  { key: 'tucuman', provinceMatch: 'tucuman' },
  { key: 'san juan', provinceMatch: 'san juan' },
  { key: 'formosa', provinceMatch: 'formosa' },
  { key: 'mendoza', provinceMatch: 'mendoza' },
  { key: 'cordoba', provinceMatch: 'cordoba' },
  { key: 'rosario', provinceMatch: 'santa fe' },
  { key: 'santa fe', provinceMatch: 'santa fe' },
  { key: 'salta', provinceMatch: 'salta' },
  { key: 'jujuy', provinceMatch: 'jujuy' },
  { key: 'neuquen', provinceMatch: 'neuquen' },
  { key: 'bariloche', provinceMatch: 'rio negro' },
  { key: 'rio negro', provinceMatch: 'rio negro' },
  { key: 'chubut', provinceMatch: 'chubut' },
  { key: 'comodoro rivadavia', provinceMatch: 'chubut' },
  { key: 'puerto madryn', provinceMatch: 'chubut' },
  { key: 'ushuaia', provinceMatch: 'tierra del fuego' },
  { key: 'tierra del fuego', provinceMatch: 'tierra del fuego' },
  { key: 'santa cruz', provinceMatch: 'santa cruz' },
  { key: 'entre rios', provinceMatch: 'entre rios' },
  { key: 'parana', provinceMatch: 'entre rios' },
  { key: 'corrientes', provinceMatch: 'corrientes' },
  { key: 'misiones', provinceMatch: 'misiones' },
  { key: 'posadas', provinceMatch: 'misiones' },
  { key: 'chaco', provinceMatch: 'chaco' },
  { key: 'resistencia', provinceMatch: 'chaco' },
  { key: 'santiago del estero', provinceMatch: 'santiago del estero' },
  { key: 'catamarca', provinceMatch: 'catamarca' },
  { key: 'la rioja', provinceMatch: 'la rioja' },
  { key: 'san luis', provinceMatch: 'san luis' },
  { key: 'la pampa', provinceMatch: 'la pampa' },
  { key: 'mar del plata', provinceMatch: 'buenos aires' },
  { key: 'pinamar', provinceMatch: 'buenos aires' },
  { key: 'villa gesell', provinceMatch: 'buenos aires' },
  { key: 'bahia blanca', provinceMatch: 'buenos aires' },
  { key: 'tandil', provinceMatch: 'buenos aires' },
  { key: 'la plata', provinceMatch: 'buenos aires' },
  { key: 'melchor romero', provinceMatch: 'buenos aires' },
  { key: 'san fernando', provinceMatch: 'buenos aires' },
  { key: 'virreyes', provinceMatch: 'buenos aires' },
  { key: 'victoria', provinceMatch: 'buenos aires' },
  { key: 'san isidro', provinceMatch: 'buenos aires' },
  { key: 'vicente lopez', provinceMatch: 'buenos aires' },
  { key: 'tigre', provinceMatch: 'buenos aires' },
  { key: 'avellaneda', provinceMatch: 'buenos aires' },
  { key: 'quilmes', provinceMatch: 'buenos aires' },
  { key: 'lanus', provinceMatch: 'buenos aires' },
  { key: 'lomas de zamora', provinceMatch: 'buenos aires' },
  { key: 'berazategui', provinceMatch: 'buenos aires' },
  { key: 'florencio varela', provinceMatch: 'buenos aires' },
  { key: 'la matanza', provinceMatch: 'buenos aires' },
  { key: 'moron', provinceMatch: 'buenos aires' },
  { key: 'ituzaingo', provinceMatch: 'buenos aires' },
  { key: 'moreno', provinceMatch: 'buenos aires' },
  { key: 'merlo', provinceMatch: 'buenos aires' },
  { key: 'pilar', provinceMatch: 'buenos aires' },
  { key: 'escobar', provinceMatch: 'buenos aires' },
  { key: 'olavarria', provinceMatch: 'buenos aires' },
  { key: 'junin', provinceMatch: 'buenos aires' },
  { key: 'pergamino', provinceMatch: 'buenos aires' },
  { key: 'parque chacabuco', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'palermo', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'recoleta', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'caballito', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'belgrano', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'villa urquiza', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'almagro', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'boedo', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'barracas', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'san telmo', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'puerto madero', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'retiro', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'constitucion', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'villa devoto', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'liniers', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'mataderos', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'flores', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'saavedra', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'colegiales', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
  { key: 'nunez', provinceMatch: 'ciudad autonoma de buenos aires', isCabaBarrio: true },
];

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripHtmlAndTruncate(raw: string, maxLen = 220): string {
  if (!raw) return '';
  const $ = load(`<div>${raw}</div>`);
  $('script, style').remove();
  const text = $('div')
    .text()
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= maxLen) return text;
  const cut = text.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 120 ? cut.slice(0, lastSpace) : cut).trim()}…`;
}

function parseFeedDate(raw: string): {
  iso: string | null;
  label: string;
  freshness: FreshnessStatus;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { iso: null, label: 'Fecha reciente', freshness: 'reciente' };
  }
  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) {
    return { iso: null, label: 'Fecha reciente', freshness: 'reciente' };
  }
  const iso = new Date(ms).toISOString();
  const ageDays = (Date.now() - ms) / (1000 * 60 * 60 * 24);
  const freshness: FreshnessStatus =
    ageDays <= 3 ? 'vigente' : ageDays <= 14 ? 'reciente' : 'anterior';

  const label = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));

  return { iso, label, freshness };
}

function extractImageUrl($item: ReturnType<ReturnType<typeof load>>, rawXmlFragment: string): string | undefined {
  const enclosureUrl =
    $item.find('enclosure').attr('url') ||
    $item.find('media\\:content, content').attr('url') ||
    $item.find('media\\:thumbnail, thumbnail').attr('url');

  const candidate =
    enclosureUrl ||
    rawXmlFragment.match(/<(?:media:content|enclosure)[^>]+url=["']([^"']+)["']/i)?.[1] ||
    rawXmlFragment.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1];

  if (!candidate) return undefined;
  try {
    const u = new URL(candidate.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
    if (/1x1|pixel|spacer|logo_rss/i.test(u.pathname)) return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

async function fetchOutletArticles(
  outlet: MediaOutletConfig
): Promise<{ articles: RawMediaArticle[]; health: OutletHealthSnapshot }> {
  const checkedAt = new Date().toISOString();
  const collected: RawMediaArticle[] = [];
  const seenUrls = new Set<string>();
  let anyFeedOk = false;

  const responses = await Promise.allSettled(
    outlet.feeds.map(async (f) => {
      const res = await fetch(f.url, {
        signal: AbortSignal.timeout(7000),
        headers: {
          'User-Agent': 'AlertaEnTuBarrio/2.0 (Plataforma-Civica-AR)',
          Accept: 'application/rss+xml, application/xml, text/xml, */*',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { section: f.section, xml: await res.text() };
    })
  );

  for (const res of responses) {
    if (res.status !== 'fulfilled') continue;
    anyFeedOk = true;
    const { section, xml } = res.value;
    const $ = load(xml, { xmlMode: true });

    $('item').each((_, el) => {
      const $item = $(el);
      const title = $item.find('title').first().text().replace(/\s+/g, ' ').trim();
      const rawLink = $item.find('link').first().text().trim() || $item.find('guid').first().text().trim();
      if (!title || !rawLink) return;

      let url: string;
      try {
        const parsed = new URL(rawLink);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
        if (NON_CIVIC_OR_FOREIGN_PATH_RE.test(parsed.pathname)) return;
        url = parsed.toString();
      } catch {
        return;
      }

      if (seenUrls.has(url)) return;
      seenUrls.add(url);

      const rawDesc = $item.find('description').first().text();
      const description =
        stripHtmlAndTruncate(rawDesc, 220) ||
        `Nota publicada en ${outlet.name} (${section}). Leé el artículo completo en el medio original.`;

      const pubRaw = $item.find('pubDate').first().text();
      const parsedDate = parseFeedDate(pubRaw);
      const rawItemHtml = $.html(el) ?? '';
      const imageUrl = extractImageUrl($item, rawItemHtml);

      collected.push({
        outletId: outlet.id,
        outletName: outlet.name,
        outletAgency: outlet.agency,
        outletHomeUrl: outlet.homeUrl,
        section,
        title,
        description,
        url,
        publishedAt: parsedDate.iso,
        publishedLabel: parsedDate.label,
        freshness: parsedDate.freshness,
        imageUrl,
      });
    });
  }

  const okCount = responses.filter((r) => r.status === 'fulfilled').length;
  const outletStatus: SourceHealthStatus = !anyFeedOk
    ? 'unavailable'
    : okCount === responses.length
    ? 'ok'
    : 'degraded';

  return {
    articles: collected,
    health: {
      id: `media-${outlet.id}`,
      name: `${outlet.name} · RSS Oficial`,
      agency: outlet.agency,
      homeUrl: outlet.homeUrl,
      status: outletStatus,
      lastCheckedAt: checkedAt,
      lastSuccessAt: anyFeedOk ? checkedAt : null,
      rawCount: collected.length,
      note:
        outletStatus === 'ok'
          ? `${outlet.name} consultado mediante RSS público (${collected.length} titulares evaluados según alcance geográfico).`
          : outletStatus === 'degraded'
          ? `${outlet.name} consultado parcialmente (${okCount}/${responses.length} feeds RSS respondieron; ${collected.length} titulares evaluados).`
          : `No se pudo consultar el feed RSS público de ${outlet.name}.`,
    },
  };
}

function hasGeoMention(
  textNorm: string,
  term: string,
  requireGeoContext: boolean
): boolean {
  if (!term || term.length < 3) return false;
  const escaped = escapeRegex(term);
  if (requireGeoContext) {
    const contextRe = new RegExp(
      `\\b(?:en|de|desde|hacia|municipio de|partido de|barrio|localidad|ciudad de|estacion|zona de|plaza|hospital|comisaria)\\s+${escaped}\\b`
    );
    return contextRe.test(textNorm);
  }
  return new RegExp(`\\b${escaped}\\b`).test(textNorm);
}

function classifyArticleForLocation(
  article: RawMediaArticle,
  location: ResolvedLocation
): { scope: GeographicScope; locationLabel: string } | null {
  const titleNorm = normalizeKey(article.title);
  const fullNorm = normalizeKey(`${article.title} ${article.description}`);

  const locKey = normalizeKey(location.localidadName);
  const partidoKey = normalizeKey(location.partidoName)
    .replace(/^partido de\s+/, '')
    .replace(/^departamento\s+/, '')
    .trim();
  const muniKey = normalizeKey(location.municipioName ?? '')
    .replace(/^partido de\s+/, '')
    .trim();
  const provKey = normalizeKey(location.provinceName);
  const isCaba = location.provinceId === '02';

  // 1. Check strict match with user's Localidad ("Mi localidad")
  if (locKey && locKey !== 'capital') {
    const isProvinceHomonym = locKey === provKey;
    const ambiguous = AMBIGUOUS_LOC_TERMS.has(locKey);

    if (isProvinceHomonym) {
      const escaped = escapeRegex(locKey);
      const citySpecificRe = new RegExp(
        `(?:(?<!\\buna\\s+)\\bciudad de ${escaped}|\\b${escaped} capital|\\bmunicipalidad de ${escaped}|\\bintendente de ${escaped})\\b`
      );
      if (citySpecificRe.test(fullNorm)) {
        return {
          scope: 'local_specific',
          locationLabel: `${location.localidadName} (mención local en noticia)`,
        };
      }
    } else {
      const inTitle = hasGeoMention(titleNorm, locKey, ambiguous);
      const inBodyWithContext = hasGeoMention(fullNorm, locKey, true);
      if (inTitle || inBodyWithContext) {
        return {
          scope: 'local_specific',
          locationLabel: `${location.localidadName} (mención local en noticia)`,
        };
      }
    }
  }

  // 2. Check match with user's Municipio / Partido / Comuna ("Mi municipio")
  const muniTerms = [partidoKey, muniKey].filter(
    (t) => t.length >= 4 && t !== locKey && t !== 'capital'
  );
  for (const mt of muniTerms) {
    const ambiguous = AMBIGUOUS_LOC_TERMS.has(mt);
    if (hasGeoMention(fullNorm, mt, ambiguous)) {
      return {
        scope: 'jurisdiction_general',
        locationLabel: `${location.partidoName}, ${location.provinceName}`,
      };
    }
  }

  if (
    isCaba &&
    /\b(ciudad de buenos aires|caba|porten[oa]s?|gobierno porteno|gcba|subte|legislatura portena)\b/.test(
      fullNorm
    )
  ) {
    // Only tag as CABA Mi municipio if it doesn't single out a different CABA barrio in the headline
    const otherCabaBarrio = KNOWN_ARG_PLACES.find(
      (p) =>
        p.isCabaBarrio &&
        p.key !== locKey &&
        hasGeoMention(titleNorm, p.key, AMBIGUOUS_LOC_TERMS.has(p.key))
    );
    if (!otherCabaBarrio) {
      return {
        scope: 'jurisdiction_general',
        locationLabel: 'Ciudad Autónoma de Buenos Aires',
      };
    }
  }

  // 3. Reject if headline/lead is specifically localized in ANOTHER Argentine city/province
  for (const place of KNOWN_ARG_PLACES) {
    if (place.key === locKey || place.key === partidoKey || place.key === muniKey) {
      continue;
    }
    if (place.key === provKey) continue;

    const mentionedInTitle = hasGeoMention(
      titleNorm,
      place.key,
      AMBIGUOUS_LOC_TERMS.has(place.key)
    );
    const mentionedInLeadWithPrep = hasGeoMention(fullNorm, place.key, true);

    if (mentionedInTitle || mentionedInLeadWithPrep) {
      return null;
    }
  }

  // 4. Province-wide or National General relevance ("General")
  const mentionsProvince =
    (provKey.includes('buenos aires') &&
      !isCaba &&
      /\b(provincia de buenos aires|bonaerense|pba|conurbano)\b/.test(fullNorm)) ||
    (!provKey.includes('buenos aires') &&
      provKey.length >= 4 &&
      hasGeoMention(fullNorm, provKey, AMBIGUOUS_LOC_TERMS.has(provKey)));

  return {
    scope: 'general_national',
    locationLabel: mentionsProvince
      ? `${location.provinceName} (alcance provincial)`
      : 'Argentina (alcance general)',
  };
}

const DEDUPE_STOPWORDS = new Set([
  'sobre',
  'entre',
  'desde',
  'hasta',
  'contra',
  'tras',
  'para',
  'como',
  'quien',
  'donde',
  'cuando',
  'despues',
  'antes',
  'segui',
  'sigue',
  'hablo',
  'nuevo',
  'nueva',
  'todos',
  'todas',
  'buenos',
  'aires',
  'argentina',
]);

function headlineTokens(title: string): Set<string> {
  return new Set(
    normalizeKey(title)
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !DEDUPE_STOPWORDS.has(w))
  );
}

function isNearDuplicateTitle(a: Set<string>, b: Set<string>): boolean {
  if (a.size === 0 || b.size === 0) return false;
  let common = 0;
  let longCommon = 0;
  for (const t of a) {
    if (b.has(t)) {
      common++;
      if (t.length >= 5) longCommon++;
    }
  }
  const minSize = Math.min(a.size, b.size);
  const union = a.size + b.size - common;
  return (
    (union > 0 && common / union >= 0.45) ||
    (minSize >= 4 && common / minSize >= 0.55) ||
    longCommon >= 4
  );
}

export async function queryNewsMediaForLocation(
  location: ResolvedLocation,
  force = false
): Promise<NewsMediaResult> {
  const now = Date.now();
  let rawArticles: RawMediaArticle[];
  let outlets: OutletHealthSnapshot[];

  if (!force && mediaCache && now - mediaCache.fetchedAtMs < CACHE_TTL_MS) {
    rawArticles = mediaCache.articles;
    outlets = mediaCache.outlets;
  } else {
    const settled = await Promise.allSettled(
      MEDIA_OUTLETS.map((outlet) => fetchOutletArticles(outlet))
    );
    const checkedAt = new Date().toISOString();
    rawArticles = [];
    outlets = settled.map((res, idx) => {
      if (res.status === 'fulfilled') {
        rawArticles.push(...res.value.articles);
        return res.value.health;
      }
      const outlet = MEDIA_OUTLETS[idx];
      return {
        id: outlet.id,
        name: outlet.name,
        agency: outlet.agency,
        homeUrl: outlet.homeUrl,
        status: 'unavailable' as const,
        lastCheckedAt: checkedAt,
        lastSuccessAt: null,
        rawCount: 0,
        note: `No se pudo consultar el feed RSS de ${outlet.name}.`,
      };
    });

    // Preserve previous cache on total network outage
    if (rawArticles.length === 0 && mediaCache && mediaCache.articles.length > 0) {
      rawArticles = mediaCache.articles;
    } else {
      mediaCache = {
        articles: rawArticles,
        outlets,
        fetchedAtMs: now,
      };
    }
  }

  // Classify articles dynamically for the active location
  const classified: Array<{
    article: RawMediaArticle;
    scope: GeographicScope;
    locationLabel: string;
    tokens: Set<string>;
  }> = [];

  for (const article of rawArticles) {
    if (article.freshness === 'anterior') continue;
    const match = classifyArticleForLocation(article, location);
    if (!match) continue;
    classified.push({
      article,
      scope: match.scope,
      locationLabel: match.locationLabel,
      tokens: headlineTokens(article.title),
    });
  }

  // Sort: local_specific -> jurisdiction_general -> general_national, then newest timestamp
  const scopePriority: Record<GeographicScope, number> = {
    local_specific: 0,
    jurisdiction_general: 1,
    corridor_regional: 2,
    general_national: 3,
  };

  classified.sort((a, b) => {
    const sp = scopePriority[a.scope] - scopePriority[b.scope];
    if (sp !== 0) return sp;
    const ta = a.article.publishedAt ? Date.parse(a.article.publishedAt) : 0;
    const tb = b.article.publishedAt ? Date.parse(b.article.publishedAt) : 0;
    return tb - ta;
  });

  // Deduplicate across outlets & balance representation
  const deduped: Array<(typeof classified)[number]> = [];
  const countPerOutlet = new Map<string, number>();

  for (const item of classified) {
    const duplicate = deduped.find(
      (ex) =>
        ex.article.url === item.article.url ||
        isNearDuplicateTitle(ex.tokens, item.tokens)
    );
    if (duplicate) {
      if (!duplicate.article.imageUrl && item.article.imageUrl) {
        duplicate.article.imageUrl = item.article.imageUrl;
      }
      continue;
    }

    const perOutlet = countPerOutlet.get(item.article.outletId) ?? 0;
    if (item.scope === 'general_national' && perOutlet >= 4) {
      continue;
    }

    countPerOutlet.set(item.article.outletId, perOutlet + 1);
    deduped.push(item);
    if (deduped.length >= 20) break;
  }

  const publications: CivicPublication[] = deduped.map(({ article, scope, locationLabel }) => ({
    id: `media-${article.outletId}-${Buffer.from(article.url)
      .toString('base64url')
      .slice(0, 16)}`,
    title: article.title,
    description: article.description,
    category: 'noticias',
    severity: 'informativo',
    verificationTier: 'official',
    geographicScope: scope,
    locationLabel,
    publishedAt: article.publishedAt,
    publishedLabel: article.publishedLabel,
    lastCheckedAt:
      outlets.find((o) => o.id === `media-${article.outletId}`)?.lastCheckedAt ??
      new Date().toISOString(),
    freshness: article.freshness,
    sourceId: `media-${article.outletId}`,
    sourceName: `${article.outletName} · ${article.section}`,
    sourceAgency: article.outletAgency,
    sourceUrl: article.url,
    imageUrl: article.imageUrl,
    geographicCoverage:
      scope === 'general_national'
        ? 'Cobertura nacional / Argentina'
        : `${location.localidadName}, ${location.partidoName}`,
  }));

  return { publications, outlets };
}
