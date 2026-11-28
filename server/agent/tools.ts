import type {
  AgentSourceCitation,
  AgentToolTrace,
  CivicFeedResponse,
  CivicPublication,
  DirectoryCategory,
  DirectoryPlace,
} from '../../src/types.ts';

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function distanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function runAuditSourceCoverageTool(feed: CivicFeedResponse): {
  applicableSources: CivicFeedResponse['sourceRegistry'];
  okCount: number;
  degradedOrUnavailable: CivicFeedResponse['sourceRegistry'];
  referenceOnly: CivicFeedResponse['sourceRegistry'];
  trace: AgentToolTrace;
} {
  const applicable = feed.sourceRegistry.filter(
    (s) => s.applicableToCurrentLocation
  );
  const okSources = applicable.filter((s) => s.status === 'ok');
  const degradedOrUnavailable = applicable.filter(
    (s) => s.status === 'degraded' || s.status === 'unavailable'
  );
  const referenceOnly = applicable.filter((s) => s.status === 'reference_only');

  return {
    applicableSources: applicable,
    okCount: okSources.length,
    degradedOrUnavailable,
    referenceOnly,
    trace: {
      tool: 'audit_source_coverage',
      label: 'Auditoría de fuentes oficiales aplicables a la jurisdicción',
      itemsEvaluated: applicable.length,
      sourcesConsulted: applicable.slice(0, 6).map((s) => s.name),
    },
  };
}

export function runQueryOperationalAlertsTool(
  feed: CivicFeedResponse,
  topic: 'electricidad' | 'clima' | 'transporte' | 'cortes' | 'todas'
): {
  alerts: CivicPublication[];
  citations: AgentSourceCitation[];
  trace: AgentToolTrace;
} {
  const alerts = feed.publications.filter((pub) => {
    if (topic === 'electricidad') {
      return (
        pub.sourceId.startsWith('enre-') ||
        normalizeText(`${pub.title} ${pub.description}`).includes('edenor') ||
        normalizeText(`${pub.title} ${pub.description}`).includes('edesur') ||
        normalizeText(`${pub.title} ${pub.description}`).includes('electric')
      );
    }
    if (topic === 'clima') {
      return pub.category === 'clima' || Boolean(pub.weatherAlert);
    }
    if (topic === 'transporte') {
      return pub.category === 'transporte';
    }
    if (topic === 'cortes') {
      return pub.category === 'cortes' || pub.category === 'servicios';
    }
    return (
      pub.severity === 'urgente' ||
      pub.severity === 'precaucion' ||
      pub.category === 'cortes' ||
      pub.category === 'clima' ||
      pub.category === 'transporte'
    );
  });

  const relevantSourceIds = new Set(alerts.map((a) => a.sourceId));
  if (topic === 'electricidad') {
    for (const s of feed.sources) {
      if (s.id.startsWith('enre-') || s.id === 'oceba-pba') {
        relevantSourceIds.add(s.id);
      }
    }
  } else if (topic === 'clima') {
    relevantSourceIds.add('smn-wmo-alertas');
  } else if (topic === 'transporte') {
    for (const s of feed.sources) {
      if (s.id === 'trenes-argentinos' || s.id === 'emova-subte') {
        relevantSourceIds.add(s.id);
      }
    }
  }

  const citations: AgentSourceCitation[] = feed.sources
    .filter((s) => relevantSourceIds.has(s.id))
    .map((s) => ({
      sourceId: s.id,
      sourceName: s.name,
      status: s.status,
      url: s.url,
    }));

  return {
    alerts: alerts.slice(0, 5),
    citations,
    trace: {
      tool: 'query_operational_alerts',
      label: `Consulta de alertas operativas (${topic})`,
      itemsEvaluated: alerts.length,
      sourcesConsulted: citations.map((c) => c.sourceName),
    },
  };
}

export function runSearchNearbyPlacesTool(
  feed: CivicFeedResponse,
  categories?: DirectoryCategory[]
): {
  places: Array<DirectoryPlace & { distanceKm: number | null }>;
  citations: AgentSourceCitation[];
  trace: AgentToolTrace;
} {
  const filtered =
    categories && categories.length > 0
      ? feed.places.filter((p) => categories.includes(p.category))
      : feed.places;

  const withDistance = filtered
    .map((p) => ({
      ...p,
      distanceKm: p.coordinates
        ? Number(distanceKm(feed.location.coordinates, p.coordinates).toFixed(2))
        : null,
    }))
    .sort((a, b) => (a.distanceKm ?? 9999) - (b.distanceKm ?? 9999))
    .slice(0, 5);

  const sourceIds = new Set(
    withDistance.map((p) => p.sourceId).filter((id): id is string => Boolean(id))
  );

  const citations: AgentSourceCitation[] = feed.sources
    .filter((s) => sourceIds.has(s.id))
    .map((s) => ({
      sourceId: s.id,
      sourceName: s.name,
      status: s.status,
      url: s.url,
    }));

  return {
    places: withDistance,
    citations,
    trace: {
      tool: 'search_nearby_places',
      label: 'Búsqueda georreferenciada de lugares públicos y servicios',
      itemsEvaluated: filtered.length,
      sourcesConsulted:
        citations.length > 0
          ? citations.map((c) => c.sourceName)
          : ['Directorios oficiales y OpenStreetMap'],
    },
  };
}

export function runQueryLocalNewsTool(feed: CivicFeedResponse): {
  news: CivicPublication[];
  citations: AgentSourceCitation[];
  trace: AgentToolTrace;
} {
  const news = feed.publications
    .filter((p) => p.category === 'noticias' || p.category === 'eventos')
    .slice(0, 5);

  const sourceIds = new Set(news.map((n) => n.sourceId));
  const citations: AgentSourceCitation[] = feed.sources
    .filter(
      (s) =>
        sourceIds.has(s.id) ||
        s.jurisdictionGroup === 'municipal' ||
        s.jurisdictionGroup === 'medios'
    )
    .slice(0, 4)
    .map((s) => ({
      sourceId: s.id,
      sourceName: s.name,
      status: s.status,
      url: s.url,
    }));

  return {
    news,
    citations,
    trace: {
      tool: 'query_local_news',
      label: 'Consulta de comunicados municipales y medios locales',
      itemsEvaluated: news.length,
      sourcesConsulted: citations.map((c) => c.sourceName),
    },
  };
}