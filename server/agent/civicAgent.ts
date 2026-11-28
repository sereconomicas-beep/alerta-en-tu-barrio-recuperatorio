import {
  GoogleGenAI,
  Type,
  type Content,
  type FunctionCall,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import type {
  AgentNavigationAction,
  AgentQueryResponse,
  AgentSourceCitation,
  AgentToolTrace,
  AlertSeverity,
  CivicFeedResponse,
  DirectoryCategory,
  MapFocusTarget,
  NavSection,
} from '../../src/types.ts';
import {
  runAuditSourceCoverageTool,
  runQueryLocalNewsTool,
  runQueryOperationalAlertsTool,
  runSearchNearbyPlacesTool,
} from './tools.ts';

const AGENT_GEMINI_TIMEOUT_MS = 25000;
const MAX_TOOL_ROUNDS = 3;
const DEFAULT_AGENT_MODELS = ['gemini-4-hydrogen', 'gemini-3.8-flash'] as const;

const VALID_NAV_SECTIONS: ReadonlySet<NavSection> = new Set([
  'inicio',
  'alertas',
  'mapa',
  'comercios',
  'noticias',
  'tu-barrio',
]);

const VALID_SEVERITIES: ReadonlySet<AlertSeverity> = new Set([
  'urgente',
  'precaucion',
  'resuelto',
  'informativo',
]);

const VALID_DIRECTORY_CATEGORIES: ReadonlySet<DirectoryCategory> = new Set([
  'hospital',
  'centro_salud',
  'farmacia',
  'educacion',
  'cultura',
  'seguridad',
  'transporte',
  'organismo',
  'espacio_verde',
  'comercio',
]);

const VALID_ALERT_TOPICS = new Set([
  'electricidad',
  'clima',
  'transporte',
  'cortes',
  'todas',
]);

const AGENT_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'audit_source_coverage',
    description:
      'Audita las fuentes oficiales aplicables a la ubicación actual, cuántas respondieron en vivo, cuáles están degradadas o no disponibles y cuáles son de referencia institucional.',
  },
  {
    name: 'query_operational_alerts',
    description:
      'Consulta alertas operativas vigentes en la ubicación actual filtradas por tema (electricidad, clima, transporte, cortes o todas).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: {
          type: Type.STRING,
          description:
            'Tema a consultar: electricidad, clima, transporte, cortes o todas.',
          enum: ['electricidad', 'clima', 'transporte', 'cortes', 'todas'],
        },
      },
      required: ['topic'],
    },
  },
  {
    name: 'search_nearby_places',
    description:
      'Busca establecimientos públicos y servicios georreferenciados cercanos (hospital, centro_salud, farmacia, educacion, cultura, seguridad, transporte, organismo, espacio_verde, comercio).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        categories: {
          type: Type.ARRAY,
          description: 'Categorías opcionales del directorio para filtrar.',
          items: {
            type: Type.STRING,
            enum: [
              'hospital',
              'centro_salud',
              'farmacia',
              'educacion',
              'cultura',
              'seguridad',
              'transporte',
              'organismo',
              'espacio_verde',
              'comercio',
            ],
          },
        },
      },
    },
  },
  {
    name: 'query_local_news',
    description:
      'Consulta noticias recientes y comunicados municipales aplicables a la jurisdicción seleccionada.',
  },
];

function normalizeQuestion(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

type DetectedIntent =
  | 'claim_or_emergency'
  | 'sources_and_coverage'
  | 'electricity'
  | 'weather'
  | 'transport'
  | 'street_closures'
  | 'health'
  | 'pharmacies'
  | 'education_security'
  | 'map_exploration'
  | 'news'
  | 'general_briefing';

function classifyIntent(q: string): DetectedIntent {
  if (
    /\b(reclamo|reclamar|denuncia|denunciar|queja|bache|semaforo roto|emergencia|ambulancia|911|107|bomberos)\b/.test(
      q
    )
  ) {
    return 'claim_or_emergency';
  }
  if (
    /\b(fuente|fuentes|de donde|datos|confiable|cobertura|verificad|organismo|api|actualiz)\b/.test(
      q
    )
  ) {
    return 'sources_and_coverage';
  }
  if (/\b(luz|electric|edenor|edesur|apagon|tension|enre)\b/.test(q)) {
    return 'electricity';
  }
  if (/\b(clima|lluvia|tormenta|viento|alerta meteorologica|smn|granizo|temperatura)\b/.test(q)) {
    return 'weather';
  }
  if (/\b(tren|mitre|subte|emova|colectivo|sube|transporte|estacion|ramal)\b/.test(q)) {
    return 'transport';
  }
  if (/\b(corte|cortes|calle|transito|obra|obras|desvio|calzada|agua|aysa)\b/.test(q)) {
    return 'street_closures';
  }
  if (/\b(hospital|guardia|salud|caps|centro de salud|medico|salita|cesac)\b/.test(q)) {
    return 'health';
  }
  if (/\b(farmacia|farmacias|farmacity|remedio|medicamento)\b/.test(q)) {
    return 'pharmacies';
  }
  if (/\b(escuela|colegio|jardin|universidad|comisaria|policia|seguridad|plaza|parque)\b/.test(q)) {
    return 'education_security';
  }
  if (/\b(mapa|donde queda|cerca|ubicacion|coordenada|capa|wms)\b/.test(q)) {
    return 'map_exploration';
  }
  if (/\b(noticia|noticias|comunicado|municipio|evento|cultura|novedad)\b/.test(q)) {
    return 'news';
  }
  return 'general_briefing';
}

function dedupeCitations(list: AgentSourceCitation[]): AgentSourceCitation[] {
  const seen = new Set<string>();
  const out: AgentSourceCitation[] = [];
  for (const item of list) {
    if (!seen.has(item.sourceId)) {
      seen.add(item.sourceId);
      out.push(item);
    }
  }
  return out;
}

function dedupeTraces(list: AgentToolTrace[]): AgentToolTrace[] {
  const seen = new Set<string>();
  const out: AgentToolTrace[] = [];
  for (const item of list) {
    if (!seen.has(item.tool)) {
      seen.add(item.tool);
      out.push(item);
    }
  }
  return out;
}

function buildDegradedCoverageNote(feed: CivicFeedResponse): string | null {
  const coverageAudit = runAuditSourceCoverageTool(feed);
  if (coverageAudit.degradedOrUnavailable.length === 0) return null;
  const names = coverageAudit.degradedOrUnavailable
    .slice(0, 3)
    .map((s) => s.name)
    .join(', ');
  return `Transparencia operativa: ${coverageAudit.degradedOrUnavailable.length} fuente(s) de ${feed.location.partidoName} tuvieron respuesta parcial o no estuvieron disponibles al momento de la consulta (${names}).`;
}

/**
 * Ejecuta el motor determinista basado en reglas y herramientas locales sobre el feed.
 * Sirve tanto como motor principal sin clave API como fallback resiliente ante fallos de red/LLM.
 */
export function runDeterministicCivicAgent(
  question: string,
  feed: CivicFeedResponse
): AgentQueryResponse {
  const normalized = normalizeQuestion(question);
  const intent = classifyIntent(normalized);
  const locName = feed.location.barrioLabel || feed.location.localidadName;
  const partidoName = feed.location.partidoName;

  const traces: AgentToolTrace[] = [];
  let citations: AgentSourceCitation[] = [];
  let answer = '';
  let limitationsNote: string | null = null;
  let navigation: AgentNavigationAction = {
    targetSection: 'inicio',
    label: 'Volver al resumen de Inicio',
  };
  let secondaryNavigation: AgentNavigationAction | undefined;

  const coverageAudit = runAuditSourceCoverageTool(feed);
  traces.push(coverageAudit.trace);

  if (
    coverageAudit.degradedOrUnavailable.length > 0 &&
    intent !== 'claim_or_emergency'
  ) {
    limitationsNote = buildDegradedCoverageNote(feed);
  }

  switch (intent) {
    case 'claim_or_emergency': {
      const contacts = feed.institutionalProfile?.contacts ?? [];
      const contactText =
        contacts.length > 0
          ? ` Contacto oficial registrado: ${contacts[0].agency}${
              contacts[0].phone ? ` (${contacts[0].phone})` : ''
            }.`
          : '';
      answer = `ALERTA es un agregador informativo de consulta pública: no recibe reclamos vecinales, denuncias ni despacha emergencias.${contactText} Ante una emergencia médica, policial o de bomberos comunicáte directamente al 911 / 107, y para reclamos urbanos usá los canales institucionales de ${partidoName}.`;
      limitationsNote =
        'Límite explícito del sistema: la aplicación no tramita expedientes ni sustituye canales oficiales de emergencia.';
      navigation = {
        targetSection: 'tu-barrio',
        label: 'Ver contactos y fuentes oficiales en Tu Barrio',
      };
      break;
    }

    case 'sources_and_coverage': {
      const liveNames = coverageAudit.applicableSources
        .filter((s) => s.status === 'ok')
        .slice(0, 4)
        .map((s) => s.name)
        .join(', ');
      answer = `Para ${locName} (${partidoName}) aplican ${coverageAudit.applicableSources.length} fuentes oficiales registradas: ${coverageAudit.okCount} respondieron en vivo (${liveNames || 'ninguna en este instante'}) y ${coverageAudit.referenceOnly.length} figuran como referencia institucional directa.`;
      citations = coverageAudit.applicableSources.slice(0, 4).map((s) => ({
        sourceId: s.id,
        sourceName: s.name,
        status: s.status,
        url: s.url,
      }));
      navigation = {
        targetSection: 'tu-barrio',
        label: 'Abrir auditoría completa de fuentes en Tu Barrio',
      };
      break;
    }

    case 'electricity': {
      const res = runQueryOperationalAlertsTool(feed, 'electricidad');
      traces.push(res.trace);
      citations = res.citations;

      if (!feed.jurisdiction.electricDistributor) {
        answer = `${partidoName} está fuera del área de concesión AMBA de Edenor y Edesur regulada en tiempo real por el ENRE. El control eléctrico provincial corresponde a OCEBA y a la distribuidora o cooperativa local.`;
      } else if (res.alerts.length > 0) {
        answer = `Se registran ${res.alerts.length} aviso(s) en el parte oficial del ENRE (${feed.jurisdiction.electricDistributor.toUpperCase()}) para ${partidoName}: "${res.alerts[0].title}".`;
      } else {
        const enreSource = feed.sources.find((s) => s.id.startsWith('enre-'));
        answer =
          enreSource?.status === 'ok'
            ? `El parte oficial del ENRE (${feed.jurisdiction.electricDistributor.toUpperCase()}) se consultó correctamente y no registra cortes activos informados para ${partidoName}.`
            : `No se pudo verificar el estado eléctrico del ENRE para ${partidoName} en este momento.`;
      }
      navigation = {
        targetSection: 'alertas',
        label: 'Ir a Alertas (Estado eléctrico y servicios)',
      };
      break;
    }

    case 'weather': {
      const res = runQueryOperationalAlertsTool(feed, 'clima');
      traces.push(res.trace);
      citations = res.citations;
      const smnSource = feed.sources.find((s) => s.id === 'smn-wmo-alertas');

      if (res.alerts.length > 0) {
        answer = `El Servicio Meteorológico Nacional registra ${res.alerts.length} alerta(s) meteorológica(s) aplicable(s) a ${locName}: "${res.alerts[0].title}".`;
        navigation = {
          targetSection: 'alertas',
          label: 'Ver alertas meteorológicas en Alertas',
          severityFilter: res.alerts[0].severity,
        };
      } else {
        answer =
          smnSource?.status === 'ok'
            ? `El boletín oficial CAP del Servicio Meteorológico Nacional no registra alertas meteorológicas vigentes para ${locName}.`
            : `No se pudo verificar el feed oficial del Servicio Meteorológico Nacional para ${locName}.`;
        navigation = {
          targetSection: 'alertas',
          label: 'Ir a la sección Alertas',
        };
      }
      break;
    }

    case 'transport': {
      const res = runQueryOperationalAlertsTool(feed, 'transporte');
      const subePlaces = runSearchNearbyPlacesTool(feed, ['transporte']);
      traces.push(res.trace, subePlaces.trace);
      citations = [...res.citations, ...subePlaces.citations];

      if (res.alerts.length > 0) {
        answer = `Novedades de transporte para ${locName}: "${res.alerts[0].title}" (${res.alerts[0].sourceName}). Además hay ${subePlaces.places.length} punto(s) SUBE o estaciones geolocalizadas cerca.`;
      } else {
        answer = `No hay interrupciones reportadas en los conectores ferroviarios/subte aplicables a ${locName}. Encontramos ${subePlaces.places.length} estación(es) o terminal(es) SUBE cercanas.`;
      }
      navigation = {
        targetSection: 'alertas',
        label: 'Ver novedades de transporte en Alertas',
      };
      if (subePlaces.places[0]?.coordinates) {
        secondaryNavigation = {
          targetSection: 'mapa',
          label: `Ver ${subePlaces.places[0].name} en el Mapa`,
          focusTarget: { kind: 'place', id: subePlaces.places[0].id },
        };
      }
      break;
    }

    case 'street_closures': {
      const res = runQueryOperationalAlertsTool(feed, 'cortes');
      traces.push(res.trace);
      citations = res.citations;

      if (res.alerts.length > 0) {
        answer = `Se encontraron ${res.alerts.length} aviso(s) de obras, cortes o servicios en ${partidoName}, encabezados por: "${res.alerts[0].title}".`;
      } else {
        answer = `No hay cortes de calzada u obras activas informadas en los conectores automáticos disponibles para ${locName}. Recordá que AySA y Vialidad Nacional requieren consulta directa en sus portales oficiales.`;
      }
      navigation = {
        targetSection: 'alertas',
        label: 'Revisar cortes y obras en Alertas',
      };
      break;
    }

    case 'health':
    case 'pharmacies':
    case 'education_security': {
      const targetCategories: DirectoryCategory[] =
        intent === 'health'
          ? ['hospital', 'centro_salud']
          : intent === 'pharmacies'
          ? ['farmacia']
          : ['educacion', 'seguridad', 'espacio_verde'];

      const res = runSearchNearbyPlacesTool(feed, targetCategories);
      traces.push(res.trace);
      citations = res.citations;

      if (res.places.length > 0) {
        const top = res.places[0];
        const distLabel =
          top.distanceKm !== null ? ` (a ~${top.distanceKm} km)` : '';
        answer = `Encontramos ${res.trace.itemsEvaluated} establecimiento(s) verificados cerca de ${locName}. El más cercano es "${top.name}" en ${top.addressLabel}${distLabel} (fuente: ${top.sourceName}).`;
        navigation = {
          targetSection: 'comercios',
          label: 'Ver listado completo en Lugares',
        };
        if (top.coordinates) {
          secondaryNavigation = {
            targetSection: 'mapa',
            label: `Ubicar ${top.name} en el Mapa`,
            focusTarget: { kind: 'place', id: top.id },
          };
        }
      } else {
        answer = `No encontramos establecimientos de esa categoría cargados en los padrones abiertos disponibles para ${locName}.`;
        navigation = {
          targetSection: 'comercios',
          label: 'Explorar todos los Lugares disponibles',
        };
      }
      break;
    }

    case 'map_exploration': {
      const placesRes = runSearchNearbyPlacesTool(feed);
      traces.push(placesRes.trace);
      citations = placesRes.citations;
      const geolocatedPlaces = feed.places.filter((p) => Boolean(p.coordinates)).length;
      const geolocatedPubs = feed.publications.filter((p) => Boolean(p.coordinates)).length;

      answer = `El mapa interactivo de ${locName} reúne ${geolocatedPlaces} lugares públicos geolocalizados, ${geolocatedPubs} avisos con coordenadas y ${feed.mapLayers.length} capa(s) cartográfica(s) oficial(es) WMS.`;
      navigation = {
        targetSection: 'mapa',
        label: `Abrir Mapa interactivo de ${locName}`,
      };
      break;
    }

    case 'news': {
      const newsRes = runQueryLocalNewsTool(feed);
      traces.push(newsRes.trace);
      citations = newsRes.citations;

      if (newsRes.news.length > 0) {
        answer = `Hay ${newsRes.news.length} publicación(es) reciente(s) entre comunicados oficiales y medios locales para ${partidoName}. La más reciente es: "${newsRes.news[0].title}" (${newsRes.news[0].sourceName}).`;
      } else {
        answer = `No se registraron noticias locales recientes para ${locName} en las fuentes consultadas.`;
      }
      navigation = {
        targetSection: 'noticias',
        label: 'Ir a la sección Noticias',
      };
      break;
    }

    case 'general_briefing':
    default: {
      const alertsRes = runQueryOperationalAlertsTool(feed, 'todas');
      const placesRes = runSearchNearbyPlacesTool(feed);
      traces.push(alertsRes.trace, placesRes.trace);
      citations = [...alertsRes.citations, ...placesRes.citations];

      const urgentCount = feed.publications.filter(
        (p) => p.severity === 'urgente'
      ).length;
      answer = `Resumen verificado para ${locName} (${partidoName}): ${urgentCount} alerta(s) urgente(s), ${feed.publications.length} aviso(s)/noticia(s) en total y ${feed.places.length} lugares públicos indexados a partir de ${coverageAudit.okCount} fuente(s) oficial(es) activa(s).`;
      navigation =
        urgentCount > 0
          ? {
              targetSection: 'alertas',
              label: 'Revisar alertas urgentes',
              severityFilter: 'urgente',
            }
          : {
              targetSection: 'tu-barrio',
              label: 'Ver detalle de cobertura en Tu Barrio',
            };
      secondaryNavigation = {
        targetSection: 'mapa',
        label: 'Explorar en el Mapa',
      };
      break;
    }
  }

  return {
    answer,
    limitationsNote,
    navigation,
    secondaryNavigation,
    citations: dedupeCitations(citations).slice(0, 4),
    toolTraces: dedupeTraces(traces),
    executionMode: 'deterministic_rules',
    generatedAt: new Date().toISOString(),
  };
}

interface ExecutedToolPayload {
  trace: AgentToolTrace;
  citations: AgentSourceCitation[];
  output: Record<string, unknown>;
}

function executeAgentToolCall(
  call: FunctionCall,
  feed: CivicFeedResponse
): ExecutedToolPayload {
  const args = call.args ?? {};

  switch (call.name) {
    case 'audit_source_coverage': {
      const res = runAuditSourceCoverageTool(feed);
      return {
        trace: res.trace,
        citations: res.applicableSources.slice(0, 4).map((s) => ({
          sourceId: s.id,
          sourceName: s.name,
          status: s.status,
          url: s.url,
        })),
        output: {
          applicableCount: res.applicableSources.length,
          okCount: res.okCount,
          degradedOrUnavailable: res.degradedOrUnavailable.map((s) => ({
            id: s.id,
            name: s.name,
            status: s.status,
          })),
          referenceOnlyCount: res.referenceOnly.length,
          liveSources: res.applicableSources
            .filter((s) => s.status === 'ok')
            .slice(0, 6)
            .map((s) => s.name),
          institutionalContacts: feed.institutionalProfile?.contacts ?? [],
        },
      };
    }

    case 'query_operational_alerts': {
      const rawTopic = typeof args.topic === 'string' ? args.topic : 'todas';
      const topic = VALID_ALERT_TOPICS.has(rawTopic)
        ? (rawTopic as 'electricidad' | 'clima' | 'transporte' | 'cortes' | 'todas')
        : 'todas';
      const res = runQueryOperationalAlertsTool(feed, topic);
      return {
        trace: res.trace,
        citations: res.citations,
        output: {
          topic,
          electricDistributor: feed.jurisdiction.electricDistributor,
          count: res.alerts.length,
          alerts: res.alerts.map((a) => ({
            id: a.id,
            title: a.title,
            category: a.category,
            severity: a.severity,
            sourceName: a.sourceName,
            publishedLabel: a.publishedLabel,
            hasCoordinates: Boolean(a.coordinates),
          })),
        },
      };
    }

    case 'search_nearby_places': {
      const rawCats = Array.isArray(args.categories) ? args.categories : [];
      const validCats = rawCats.filter(
        (c): c is DirectoryCategory =>
          typeof c === 'string' && VALID_DIRECTORY_CATEGORIES.has(c as DirectoryCategory)
      );
      const res = runSearchNearbyPlacesTool(
        feed,
        validCats.length > 0 ? validCats : undefined
      );
      return {
        trace: res.trace,
        citations: res.citations,
        output: {
          totalMatched: res.trace.itemsEvaluated,
          nearestPlaces: res.places.map((p) => ({
            id: p.id,
            name: p.name,
            category: p.category,
            addressLabel: p.addressLabel,
            distanceKm: p.distanceKm,
            sourceName: p.sourceName,
            hasCoordinates: Boolean(p.coordinates),
          })),
        },
      };
    }

    case 'query_local_news': {
      const res = runQueryLocalNewsTool(feed);
      return {
        trace: res.trace,
        citations: res.citations,
        output: {
          count: res.news.length,
          news: res.news.map((n) => ({
            id: n.id,
            title: n.title,
            sourceName: n.sourceName,
            publishedLabel: n.publishedLabel,
          })),
        },
      };
    }

    default: {
      const audit = runAuditSourceCoverageTool(feed);
      return {
        trace: audit.trace,
        citations: [],
        output: {
          error: `Herramienta desconocida: ${call.name ?? 'sin nombre'}`,
        },
      };
    }
  }
}

interface ParsedModelSynthesis {
  answer: string;
  limitationsNote?: string | null;
  targetSection?: NavSection;
  navigationLabel?: string;
  severityFilter?: AlertSeverity;
  focusPlaceId?: string;
  focusPublicationId?: string;
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

function parseModelSynthesis(rawText: string): ParsedModelSynthesis | null {
  const cleaned = stripJsonCodeFence(rawText);
  if (!cleaned) return null;

  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    if (typeof parsed.answer === 'string' && parsed.answer.trim().length > 0) {
      const targetSection =
        typeof parsed.targetSection === 'string' &&
        VALID_NAV_SECTIONS.has(parsed.targetSection as NavSection)
          ? (parsed.targetSection as NavSection)
          : undefined;
      const severityFilter =
        typeof parsed.severityFilter === 'string' &&
        VALID_SEVERITIES.has(parsed.severityFilter as AlertSeverity)
          ? (parsed.severityFilter as AlertSeverity)
          : undefined;
      return {
        answer: parsed.answer.trim(),
        limitationsNote:
          typeof parsed.limitationsNote === 'string' &&
          parsed.limitationsNote.trim().length > 0
            ? parsed.limitationsNote.trim()
            : null,
        targetSection,
        navigationLabel:
          typeof parsed.navigationLabel === 'string' &&
          parsed.navigationLabel.trim().length > 0
            ? parsed.navigationLabel.trim()
            : undefined,
        severityFilter,
        focusPlaceId:
          typeof parsed.focusPlaceId === 'string' ? parsed.focusPlaceId : undefined,
        focusPublicationId:
          typeof parsed.focusPublicationId === 'string'
            ? parsed.focusPublicationId
            : undefined,
      };
    }
  } catch {
    // Si el modelo respondió texto plano válido, lo encapsulamos sin descartar la respuesta.
  }

  return { answer: cleaned };
}

function defaultNavigationForTraces(
  traces: AgentToolTrace[],
  locName: string
): AgentNavigationAction {
  const lastTool = traces[traces.length - 1]?.tool;
  if (lastTool === 'query_operational_alerts') {
    return { targetSection: 'alertas', label: 'Ver detalle en Alertas' };
  }
  if (lastTool === 'search_nearby_places') {
    return { targetSection: 'comercios', label: 'Explorar Lugares cercanos' };
  }
  if (lastTool === 'query_local_news') {
    return { targetSection: 'noticias', label: 'Ir a Noticias locales' };
  }
  if (lastTool === 'audit_source_coverage') {
    return {
      targetSection: 'tu-barrio',
      label: `Ver auditoría de fuentes de ${locName}`,
    };
  }
  return { targetSection: 'inicio', label: 'Volver al resumen de Inicio' };
}

function buildValidatedFocusTarget(
  synthesis: ParsedModelSynthesis,
  feed: CivicFeedResponse
): MapFocusTarget | undefined {
  if (synthesis.focusPlaceId) {
    const place = feed.places.find(
      (p) => p.id === synthesis.focusPlaceId && Boolean(p.coordinates)
    );
    if (place) return { kind: 'place', id: place.id };
  }
  if (synthesis.focusPublicationId) {
    const pub = feed.publications.find(
      (p) => p.id === synthesis.focusPublicationId && Boolean(p.coordinates)
    );
    if (pub) return { kind: 'publication', id: pub.id };
  }
  return undefined;
}

async function generateWithTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number
): Promise<T> {
  const controller = new AbortController();
  let timerId: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timerId = setTimeout(() => {
      controller.abort();
      reject(new Error(`Gemini agent timeout after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([operation(controller.signal), timeoutPromise]);
  } finally {
    if (timerId !== undefined) clearTimeout(timerId);
  }
}

function isTransientModelUnavailableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.toLowerCase().includes('high demand')
  );
}

async function runGeminiGroundedAgentWithModel(
  question: string,
  feed: CivicFeedResponse,
  apiKey: string,
  model: string
): Promise<AgentQueryResponse> {
  const locName = feed.location.barrioLabel || feed.location.localidadName;
  const partidoName = feed.location.partidoName;

  const ai = new GoogleGenAI({ apiKey });
  const systemInstruction = [
    `Sos el Asistente Cívico de Alerta en tu Barrio para ${locName} (${partidoName}, ${feed.location.provinceName}).`,
    'Reglas estrictas:',
    '1. Usá obligatoriamente las herramientas declaradas para consultar el feed real antes de responder.',
    '2. Nunca inventes cortes, alertas, direcciones ni fuentes que no figuren en los resultados de las herramientas.',
    '3. La aplicación NO recibe denuncias ni reclamos ni despacha emergencias (ante emergencias indicar 911 / 107).',
    '4. Respondé en español rioplatense claro, breve y en formato JSON con las claves:',
    '   {"answer": string, "limitationsNote": string|null, "targetSection": "inicio"|"alertas"|"mapa"|"comercios"|"noticias"|"tu-barrio", "navigationLabel": string, "severityFilter": "urgente"|"precaucion"|"resuelto"|"informativo"|null, "focusPlaceId": string|null, "focusPublicationId": string|null}.',
  ].join('\n');

  const contents: Content[] = [
    {
      role: 'user',
      parts: [
        {
          text: `Ubicación actual: ${locName}, ${partidoName}, ${feed.location.provinceName}. Consulta del vecino: ${question}`,
        },
      ],
    },
  ];

  const traces: AgentToolTrace[] = [];
  const citations: AgentSourceCitation[] = [];

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
    const response = await generateWithTimeout(
      (signal) =>
        ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            temperature: 0.2,
            tools: [{ functionDeclarations: AGENT_FUNCTION_DECLARATIONS }],
            abortSignal: signal,
          },
        }),
      AGENT_GEMINI_TIMEOUT_MS
    );

    const calls = response.functionCalls ?? [];
    if (calls.length > 0 && round < MAX_TOOL_ROUNDS) {
      // Preservar los parts originales del candidato (incluyendo thoughtSignature)
      // para evitar HTTP 400 INVALID_ARGUMENT en modelos con pensamiento.
      const candidateContent = response.candidates?.[0]?.content;
      if (candidateContent?.parts && candidateContent.parts.length > 0) {
        contents.push({
          role: candidateContent.role || 'model',
          parts: candidateContent.parts,
        });
      } else {
        const modelParts: Part[] = calls.map((call) => ({ functionCall: call }));
        contents.push({ role: 'model', parts: modelParts });
      }

      const responseParts: Part[] = calls.map((call) => {
        const executed = executeAgentToolCall(call, feed);
        traces.push(executed.trace);
        citations.push(...executed.citations);
        return {
          functionResponse: {
            id: call.id,
            name: call.name ?? 'unknown_tool',
            response: { output: executed.output },
          },
        };
      });
      contents.push({ role: 'user', parts: responseParts });
      continue;
    }

    const parsed = parseModelSynthesis(response.text ?? '');
    if (!parsed) {
      throw new Error('Gemini returned empty agent response');
    }

    // Garantizar al menos la auditoría de cobertura si el modelo omitió llamarla
    if (!traces.some((t) => t.tool === 'audit_source_coverage')) {
      const audit = runAuditSourceCoverageTool(feed);
      traces.unshift(audit.trace);
    }

    const fallbackNav = defaultNavigationForTraces(traces, locName);
    const targetSection = parsed.targetSection ?? fallbackNav.targetSection;
    const navigation: AgentNavigationAction = {
      targetSection,
      label: parsed.navigationLabel ?? fallbackNav.label,
      ...(parsed.severityFilter ? { severityFilter: parsed.severityFilter } : {}),
    };

    const focusTarget = buildValidatedFocusTarget(parsed, feed);
    const secondaryNavigation: AgentNavigationAction | undefined = focusTarget
      ? {
          targetSection: 'mapa',
          label: 'Ver ubicación en el Mapa',
          focusTarget,
        }
      : undefined;

    const coverageNote = buildDegradedCoverageNote(feed);
    const limitationsNote = parsed.limitationsNote ?? coverageNote;

    return {
      answer: parsed.answer,
      limitationsNote,
      navigation,
      secondaryNavigation,
      citations: dedupeCitations(citations).slice(0, 4),
      toolTraces: dedupeTraces(traces),
      executionMode: 'gemini_grounded',
      generatedAt: new Date().toISOString(),
    };
  }

  throw new Error('Gemini agent exceeded maximum tool-calling rounds');
}

async function runGeminiGroundedAgent(
  question: string,
  feed: CivicFeedResponse,
  apiKey: string
): Promise<AgentQueryResponse> {
  const customModel = process.env.GEMINI_AGENT_MODEL?.trim();
  const candidates = customModel ? [customModel] : [...DEFAULT_AGENT_MODELS];

  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    try {
      return await runGeminiGroundedAgentWithModel(
        question,
        feed,
        apiKey,
        candidates[i]
      );
    } catch (err) {
      lastError = err;
      const hasNext = i + 1 < candidates.length;
      if (hasNext && isTransientModelUnavailableError(err)) {
        continue;
      }
      throw err;
    }
  }

  throw lastError;
}

function getConfiguredGeminiApiKey(): string | null {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey === 'TU_CLAVE_ACA') {
    return null;
  }
  return apiKey;
}

export async function runCivicAgent(
  question: string,
  feed: CivicFeedResponse
): Promise<AgentQueryResponse> {
  const apiKey = getConfiguredGeminiApiKey();
  if (!apiKey) {
    return runDeterministicCivicAgent(question, feed);
  }

  try {
    return await runGeminiGroundedAgent(question, feed, apiKey);
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'unknown error';
    console.warn(
      `[civicAgent] Fallback a deterministic_rules por fallo en gemini_grounded: ${reason}`
    );
    return runDeterministicCivicAgent(question, feed);
  }
}
