import type {
  CivicPublication,
  ElectricDistributor,
  ResolvedLocation,
} from '../../src/types.ts';

interface EnreOutageRow {
  partido?: string;
  localidad?: string;
  subestacion_alimentador?: string;
  usuarios?: string | number;
  normalizacion?: string;
}

interface EnreParsedPayload {
  empresa?: string;
  totalUsuariosSinSuministro?: string;
  totalUsuariosConSuministro?: string;
  ultimaActualizacion?: string;
  totalUsuariosAyer?: string;
  cortesPreventivos?: EnreOutageRow[];
  cortesProgramados?: EnreOutageRow[];
  cortesServicioMedia?: EnreOutageRow[];
  cortesComunicados?: EnreOutageRow[];
  cortesServicioBaja?: EnreOutageRow[];
}

export interface EnreCheckResult {
  distributor: ElectricDistributor;
  status: 'ok' | 'unavailable';
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  publications: CivicPublication[];
  note: string;
  sourceUrl: string;
}

const ENRE_URLS: Record<ElectricDistributor, { dataJs: string; page: string; label: string }> = {
  edenor: {
    dataJs: 'https://www.enre.gov.ar/paginacorte/js/data_EDN.js',
    page: 'https://www.enre.gov.ar/paginacorte/tabla_cortes_edenor.html',
    label: 'Edenor',
  },
  edesur: {
    dataJs: 'https://www.enre.gov.ar/paginacorte/js/data_EDS.js',
    page: 'https://www.enre.gov.ar/paginacorte/tabla_cortes_edesur.html',
    label: 'Edesur',
  },
};

const CACHE_TTL_MS = 5 * 60 * 1000;
const enreCache = new Map<
  ElectricDistributor,
  {
    payload: EnreParsedPayload;
    fetchedAtMs: number;
    lastCheckedAt: string;
    lastSuccessAt: string;
  }
>();

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const CABA_PARTIDO_EXACT_TOKENS = new Set([
  'capital federal',
  'capital',
  'caba',
  'cap fed',
  'ciudad autonoma de buenos aires',
  'ciudad autonoma bs as',
  'ciudad autonoma',
]);

const PARTIDO_CANONICAL_ALIASES: Record<string, string> = {
  'san martin': 'general san martin',
  'gral san martin': 'general san martin',
  'general san martin': 'general san martin',
  'gral rodriguez': 'general rodriguez',
  'general rodriguez': 'general rodriguez',
  'gral las heras': 'general las heras',
  'general las heras': 'general las heras',
  'pte peron': 'presidente peron',
  'presidente peron': 'presidente peron',
  'alte brown': 'almirante brown',
  'almirante brown': 'almirante brown',
  'vte lopez': 'vicente lopez',
  'vicente lopez': 'vicente lopez',
  'jose c paz': 'jose c paz',
  'j c paz': 'jose c paz',
  'jose clemente paz': 'jose c paz',
  'e echeverria': 'esteban echeverria',
  'esteban echeverria': 'esteban echeverria',
  'f varela': 'florencio varela',
  'florencio varela': 'florencio varela',
  'malv argentinas': 'malvinas argentinas',
  'malvinas argentinas': 'malvinas argentinas',
  '3 de febrero': 'tres de febrero',
  'tres de febrero': 'tres de febrero',
  'matanza': 'la matanza',
  'la matanza': 'la matanza',
};

const LOCALIDAD_CANONICAL_ALIASES: Record<string, string> = {
  montserrat: 'monserrat',
  boca: 'la boca',
  paternal: 'la paternal',
  lavallol: 'llavallol',
  'nueva pompeya': 'nueva pompeya',
  pompeya: 'nueva pompeya',
  'jose c paz': 'jose c paz',
  'j c paz': 'jose c paz',
  'jose clemente paz': 'jose c paz',
  '3 de febrero': 'tres de febrero',
  'villa ballester': 'villa ballester',
  'v ballester': 'villa ballester',
  'villa urquiza': 'villa urquiza',
  'v urquiza': 'villa urquiza',
  'villa pueyrredon': 'villa pueyrredon',
  'v pueyrredon': 'villa pueyrredon',
  'villa devoto': 'villa devoto',
  'v devoto': 'villa devoto',
  'villa crespo': 'villa crespo',
  'v crespo': 'villa crespo',
  'villa lugano': 'villa lugano',
  'v lugano': 'villa lugano',
};

function expandSpanishAdminAbbr(text: string): string {
  return text
    .replace(/\bgral\b/g, 'general')
    .replace(/\bpte\b/g, 'presidente')
    .replace(/\balte\b/g, 'almirante')
    .replace(/\bvte\b/g, 'vicente')
    .replace(/\bcnel\b/g, 'coronel')
    .replace(/\bgdor\b/g, 'gobernador')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeEnrePartido(raw: string): string {
  const base = normalizeKey(raw)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[.,/_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return '';

  const withoutPrefix = base
    .replace(
      /^(partido de|partido|municipio de|municipio|pdo de|pdo|dpto de|departamento de)\s+/i,
      ''
    )
    .replace(/\s+(norte|sur|este|oeste|centro)$/i, '')
    .trim();

  const expanded = expandSpanishAdminAbbr(withoutPrefix);
  return PARTIDO_CANONICAL_ALIASES[expanded] ?? expanded;
}

export function normalizeEnreLocalidad(raw: string): string {
  const base = normalizeKey(raw)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[.,/_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return '';

  const withoutTechSuffix = base
    .replace(/\s+(?:rp|bt|mt)$/i, '')
    .replace(/\s+(?:rp|bt|mt)$/i, '')
    .trim();

  const expanded = expandSpanishAdminAbbr(withoutTechSuffix);
  return LOCALIDAD_CANONICAL_ALIASES[expanded] ?? expanded;
}

export function isCabaEnrePartido(normalizedPartido: string): boolean {
  if (!normalizedPartido) return false;
  if (CABA_PARTIDO_EXACT_TOKENS.has(normalizedPartido)) return true;
  return /^comuna\s+\d{1,2}$/.test(normalizedPartido);
}

function stripLeadingArticle(value: string): string {
  return value.replace(/^(la|el|los|las)\s+/, '').trim();
}

function matchesWholeTokenPrefix(longer: string, shorter: string): boolean {
  if (!longer || !shorter) return false;
  if (longer === shorter) return true;
  const shorterTokens = shorter.split(' ').filter(Boolean);
  // Require at least 6 chars or 2+ words before accepting a whole-token prefix
  // (e.g. "palermo" -> "palermo hollywood", "boulogne" -> "boulogne sur mer"),
  // and never allow partial word matches like "flores" vs "floresta".
  if (shorter.length < 6 && shorterTokens.length < 2) {
    return false;
  }
  return longer.startsWith(`${shorter} `);
}

/**
 * Safely converts `var data = { key: 'value', ... }` to strict JSON without executing any JS.
 */
export function parseEnreJsSafely(rawText: string): EnreParsedPayload {
  const startIdx = rawText.indexOf('{');
  const endIdx = rawText.lastIndexOf('}');
  if (startIdx === -1 || endIdx <= startIdx) {
    throw new Error('Formato inesperado en datos oficiales del ENRE');
  }

  const objSrc = rawText.slice(startIdx, endIdx + 1);
  let out = '';
  let i = 0;
  const len = objSrc.length;

  while (i < len) {
    const ch = objSrc[i];

    // Convert single-quoted or double-quoted strings into valid JSON strings
    if (ch === "'" || ch === '"') {
      const quote = ch;
      out += '"';
      i += 1;
      while (i < len) {
        const c = objSrc[i];
        if (c === '\\' && i + 1 < len) {
          const next = objSrc[i + 1];
          if (next === "'") {
            out += "'";
          } else if (next === '"') {
            out += '\\"';
          } else {
            out += c + next;
          }
          i += 2;
          continue;
        }
        if (c === quote) {
          i += 1;
          break;
        }
        if (c === '"') {
          out += '\\"';
        } else if (c === '\n') {
          out += '\\n';
        } else if (c === '\r') {
          // skip
        } else if (c === '\t') {
          out += '\\t';
        } else {
          out += c;
        }
        i += 1;
      }
      out += '"';
      continue;
    }

    // Quote unquoted object keys: identifier followed by ':'
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i;
      while (j < len && /[A-Za-z0-9_$]/.test(objSrc[j])) {
        j += 1;
      }
      const ident = objSrc.slice(i, j);
      let k = j;
      while (k < len && /\s/.test(objSrc[k])) {
        k += 1;
      }
      if (objSrc[k] === ':') {
        out += `"${ident}"`;
        i = j;
        continue;
      }
      out += ident;
      i = j;
      continue;
    }

    // Strip trailing commas before '}' or ']'
    if (ch === ',') {
      let k = i + 1;
      while (k < len && /\s/.test(objSrc[k])) k += 1;
      if (objSrc[k] === '}' || objSrc[k] === ']') {
        i += 1;
        continue;
      }
    }

    out += ch;
    i += 1;
  }

  return JSON.parse(out) as EnreParsedPayload;
}

function validateEnrePayload(
  payload: EnreParsedPayload,
  distributor: ElectricDistributor
): void {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('Estructura inválida en el parte del ENRE');
  }

  const hasArrayField =
    Array.isArray(payload.cortesServicioMedia) ||
    Array.isArray(payload.cortesServicioBaja) ||
    Array.isArray(payload.cortesPreventivos) ||
    Array.isArray(payload.cortesProgramados) ||
    Array.isArray(payload.cortesComunicados);

  const hasSummaryMetadata =
    typeof payload.empresa === 'string' ||
    typeof payload.ultimaActualizacion === 'string' ||
    typeof payload.totalUsuariosConSuministro === 'string';

  if (!hasArrayField || !hasSummaryMetadata) {
    throw new Error(
      `Esquema incompleto en datos oficiales ENRE ${distributor.toUpperCase()}`
    );
  }

  if (typeof payload.empresa === 'string' && payload.empresa.trim()) {
    const emp = normalizeKey(payload.empresa);
    if (
      (distributor === 'edenor' && !emp.includes('edenor')) ||
      (distributor === 'edesur' && !emp.includes('edesur'))
    ) {
      throw new Error(
        `Distribuidora inesperada en parte ENRE (${payload.empresa})`
      );
    }
  }
}

async function fetchEnrePayload(
  distributor: ElectricDistributor,
  force = false
): Promise<{
  payload: EnreParsedPayload;
  lastCheckedAt: string;
  lastSuccessAt: string;
}> {
  const now = Date.now();
  const cached = enreCache.get(distributor);
  if (!force && cached && now - cached.fetchedAtMs < CACHE_TTL_MS) {
    return {
      payload: cached.payload,
      lastCheckedAt: cached.lastCheckedAt,
      lastSuccessAt: cached.lastSuccessAt,
    };
  }

  const cfg = ENRE_URLS[distributor];
  const checkedAt = new Date().toISOString();
  const res = await fetch(cfg.dataJs, {
    signal: AbortSignal.timeout(8000),
    headers: {
      'User-Agent': 'AlertaEnTuBarrio/2.0',
      Accept: '*/*',
    },
  });

  if (!res.ok) {
    throw new Error(`ENRE ${cfg.label} devolvió HTTP ${res.status}`);
  }

  const text = await res.text();
  const payload = parseEnreJsSafely(text);
  validateEnrePayload(payload, distributor);
  enreCache.set(distributor, {
    payload,
    fetchedAtMs: now,
    lastCheckedAt: checkedAt,
    lastSuccessAt: checkedAt,
  });

  return { payload, lastCheckedAt: checkedAt, lastSuccessAt: checkedAt };
}

export function isExactEnreLocalidad(
  candidateLocalidad: string,
  targetLocalidad: string
): boolean {
  const rowLoc = normalizeEnreLocalidad(candidateLocalidad);
  const targetLoc = normalizeEnreLocalidad(targetLocalidad);
  if (!rowLoc || !targetLoc) return false;

  // Priority 1: Exact normalized match (including canonical aliases & stripped RP/MT/BT suffixes)
  if (rowLoc === targetLoc) return true;

  // Priority 2: Exact match ignoring leading Spanish article ("la boca" === "boca")
  const rowNoArt = stripLeadingArticle(rowLoc);
  const targetNoArt = stripLeadingArticle(targetLoc);
  if (rowNoArt.length >= 4 && rowNoArt === targetNoArt) return true;

  // Priority 3: Whole-token prefix only (e.g. "palermo" matches "palermo hollywood",
  // "boulogne" matches "boulogne sur mer", but "flores" never matches "floresta")
  if (matchesWholeTokenPrefix(rowLoc, targetLoc)) return true;
  if (matchesWholeTokenPrefix(targetLoc, rowLoc)) return true;

  return false;
}

export function rowMatchesEnreLocation(
  row: EnreOutageRow,
  location: ResolvedLocation,
  isCaba: boolean
): boolean {
  const rowPartido = normalizeEnrePartido(row.partido ?? '');
  const rowLocRaw = row.localidad ?? '';
  const rowLoc = normalizeEnreLocalidad(rowLocRaw);
  const targetPartido = normalizeEnrePartido(location.partidoName);
  const targetLoc = normalizeEnreLocalidad(location.localidadName);

  // Never match rows lacking partido against any jurisdiction
  if (!rowPartido) return false;

  const rowIsCaba = isCabaEnrePartido(rowPartido);

  if (isCaba) {
    if (!rowIsCaba) return false;
    // In CABA, reject rows with empty localidad when a specific barrio is selected
    if (!rowLoc) return !targetLoc;
    if (!targetLoc) return true;
    return isExactEnreLocalidad(rowLocRaw, location.localidadName);
  }

  // PBA / GBA partidos: strictly exclude CABA rows and require exact/whole-token partido match
  if (rowIsCaba || !targetPartido) return false;

  if (rowPartido === targetPartido) return true;

  // Allow composite partido label only when targetPartido is an exact leading multi-token
  // or long whole-word prefix (e.g., "lomas de zamora ..." never colliding with "jose c paz" vs "marcos paz")
  if (matchesWholeTokenPrefix(rowPartido, targetPartido)) {
    // Additional validation when partido isn't strictly identical: confirm localidad isn't empty
    // or verify localidad matches if provided
    return !targetLoc || !rowLoc || isExactEnreLocalidad(rowLocRaw, location.localidadName);
  }

  return false;
}

type EnreGroupKind = 'media' | 'baja' | 'preventivo' | 'programado' | 'comunicado';

const ENRE_PARTIAL_OR_VOLTAGE_RE =
  /\b(baja\s+tension|alta\s+tension|fluctuaci|oscilaci|variacion\s+de\s+tension|problema\s+de\s+tension|sin\s+fase|una\s+fase|parcial|tension\s+reducida)\b/;

/**
 * Estimates hours remaining until ENRE `normalizacion` / scheduled timestamp (UTC-3 Argentina).
 * Returns `<= 24` when active/overdue or within 24 hours, `> 24` when scheduled beyond 24h,
 * or `null` when no parseable timestamp is present.
 */
export function parseEnreHoursUntilWindow(
  rawText: string | undefined,
  nowMs = Date.now()
): number | null {
  if (!rawText) return null;
  const clean = normalizeKey(rawText);
  if (!clean) return null;

  // Relative phrases e.g. "en 48 horas", "2 dias", "pasado manana"
  const hoursMatch = clean.match(/\b(\d{1,3})\s*(?:h|hs|hora|horas)\b/);
  if (hoursMatch && !/\d{1,2}:\d{2}/.test(clean)) {
    const hrs = Number(hoursMatch[1]);
    if (Number.isFinite(hrs)) return hrs;
  }

  const daysMatch = clean.match(/\b(\d{1,2})\s*(?:dia|dias)\b/);
  if (daysMatch) {
    const days = Number(daysMatch[1]);
    if (Number.isFinite(days)) return days * 24;
  }

  if (clean.includes('pasado manana')) return 48;
  if (clean.includes('en el dia') || clean.includes('hoy')) return 6;

  // Explicit DD/MM(/YYYY) [HH:MM] or YYYY-MM-DD [HH:MM] (Argentina UTC-3)
  const isoMatch = clean.match(
    /\b(20\d{2})-(\d{1,2})-(\d{1,2})(?:[t\s]+(\d{1,2})[:h](\d{2}))?/
  );
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const hour = isoMatch[4] !== undefined ? Number(isoMatch[4]) : 12;
    const min = isoMatch[5] !== undefined ? Number(isoMatch[5]) : 0;
    const targetMs = Date.UTC(year, month - 1, day, hour + 3, min);
    return (targetMs - nowMs) / (60 * 60 * 1000);
  }

  const arDateMatch = clean.match(
    /\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?:\s*(?:a\s+las\s+)?(\d{1,2})[:h](\d{2}))?/
  );
  if (arDateMatch) {
    const day = Number(arDateMatch[1]);
    const month = Number(arDateMatch[2]);
    const rawYear = arDateMatch[3];
    const nowArt = new Date(nowMs - 3 * 60 * 60 * 1000);
    const year = rawYear
      ? rawYear.length === 2
        ? 2000 + Number(rawYear)
        : Number(rawYear)
      : nowArt.getUTCFullYear();
    const hour = arDateMatch[4] !== undefined ? Number(arDateMatch[4]) : 12;
    const min = arDateMatch[5] !== undefined ? Number(arDateMatch[5]) : 0;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const targetMs = Date.UTC(year, month - 1, day, hour + 3, min);
      return (targetMs - nowMs) / (60 * 60 * 1000);
    }
  }

  // Time-only e.g. "18:30" or "18:30 hs" refers to current 24h cycle
  if (/\b\d{1,2}:\d{2}\b/.test(clean)) {
    return 12;
  }

  if (clean.includes('manana')) return 26;

  return null;
}

export function classifyEnreOutageSeverity(
  groupKind: EnreGroupKind,
  row: EnreOutageRow,
  usersCount: number,
  nowMs = Date.now()
): 'urgente' | 'precaucion' | 'informativo' {
  const detailsNorm = normalizeKey(
    `${row.subestacion_alimentador ?? ''} ${row.normalizacion ?? ''} ${row.localidad ?? ''}`
  );
  const hasPartialVoltageSignal = ENRE_PARTIAL_OR_VOLTAGE_RE.test(detailsNorm);
  const hoursUntilNorm = parseEnreHoursUntilWindow(row.normalizacion, nowMs);
  const isBeyond24h = hoursUntilNorm !== null && hoursUntilNorm > 24;
  const isWithin24h = hoursUntilNorm !== null && hoursUntilNorm <= 24;

  // 1. Media Tensión: active feeder interruption affecting total service
  if (groupKind === 'media') {
    if (isBeyond24h) return 'precaucion';
    return 'urgente';
  }

  // 2. Baja Tensión: localized low-tension / partial distribution issues stay in Precaución
  // unless impacting a broad/massive block of users (>= 500) within 24h
  if (groupKind === 'baja') {
    if (!hasPartialVoltageSignal && !isBeyond24h && usersCount >= 500) {
      return 'urgente';
    }
    return 'precaucion';
  }

  // 3. Cortes preventivos y programados:
  //    <= 24h cutting service (and not partial/voltage-only) -> Urgente
  //    > 24h or partial/voltage-only -> Precaución
  if (groupKind === 'preventivo' || groupKind === 'programado') {
    if (hasPartialVoltageSignal || isBeyond24h) {
      return 'precaucion';
    }
    if (isWithin24h) {
      return 'urgente';
    }
    return 'precaucion';
  }

  // 4. Cortes comunicados:
  if (isWithin24h && !hasPartialVoltageSignal && usersCount > 0) {
    return 'urgente';
  }
  if (isBeyond24h || hasPartialVoltageSignal) {
    return 'precaucion';
  }
  return 'informativo';
}

export async function queryEnreStatusForLocation(
  distributor: ElectricDistributor,
  location: ResolvedLocation,
  isCaba: boolean,
  force = false
): Promise<EnreCheckResult> {
  const cfg = ENRE_URLS[distributor];
  const checkedAt = new Date().toISOString();

  try {
    const { payload, lastCheckedAt, lastSuccessAt } = await fetchEnrePayload(
      distributor,
      force
    );

    const groups: {
      kind: EnreGroupKind;
      label: string;
      rows: EnreOutageRow[];
    }[] = [
      {
        kind: 'media',
        label: 'Interrupción en Media Tensión',
        rows: payload.cortesServicioMedia ?? [],
      },
      {
        kind: 'baja',
        label: 'Afectación en Baja Tensión',
        rows: payload.cortesServicioBaja ?? [],
      },
      {
        kind: 'preventivo',
        label: 'Corte preventivo',
        rows: payload.cortesPreventivos ?? [],
      },
      {
        kind: 'programado',
        label: 'Mantenimiento / Corte programado',
        rows: payload.cortesProgramados ?? [],
      },
      {
        kind: 'comunicado',
        label: 'Corte comunicado',
        rows: payload.cortesComunicados ?? [],
      },
    ];

    const matchingPublications: CivicPublication[] = [];
    const nowMs = Date.now();
    const sevRank: Record<'urgente' | 'precaucion' | 'informativo', number> = {
      urgente: 0,
      precaucion: 1,
      informativo: 2,
    };

    for (const group of groups) {
      const matched = group.rows.filter((r) =>
        rowMatchesEnreLocation(r, location, isCaba)
      );
      if (matched.length === 0) continue;

      // Aggregate by normalized localidad + classified severity so <=24h total cuts
      // remain distinct from >24h scheduled or partial/voltage rows
      const byLoc = new Map<
        string,
        {
          locKey: string;
          severity: 'urgente' | 'precaucion' | 'informativo';
          localidad: string;
          hasExplicitLocalidad: boolean;
          users: number;
          norm: string;
          sub: string;
        }
      >();
      for (const row of matched) {
        const rawLoc = (row.localidad ?? '').trim();
        const hasExplicitLocalidad = rawLoc.length > 0;
        const locLabel = rawLoc || location.partidoName;
        const locKey =
          normalizeEnreLocalidad(locLabel) || normalizeKey(locLabel) || 'general';
        const u = Number(String(row.usuarios ?? '0').replace(/\D/g, '')) || 0;
        const rowSeverity = classifyEnreOutageSeverity(group.kind, row, u, nowMs);
        const mapKey = `${locKey}::${rowSeverity}`;

        const existing = byLoc.get(mapKey) ?? {
          locKey,
          severity: rowSeverity,
          localidad: locLabel,
          hasExplicitLocalidad,
          users: 0,
          norm: row.normalizacion || 'Sin dato de normalización',
          sub: row.subestacion_alimentador || '',
        };
        existing.users += u;
        if (hasExplicitLocalidad && !existing.hasExplicitLocalidad) {
          existing.hasExplicitLocalidad = true;
          existing.localidad = rawLoc;
        }
        if (
          existing.norm === 'Sin dato de normalización' &&
          row.normalizacion
        ) {
          existing.norm = row.normalizacion;
        }
        byLoc.set(mapKey, existing);
      }

      const groupPubs: CivicPublication[] = [];
      for (const info of byLoc.values()) {
        const isExactLoc =
          info.hasExplicitLocalidad &&
          isExactEnreLocalidad(info.localidad, location.localidadName);

        const scopeDetail =
          info.severity === 'urgente'
            ? 'Afectación activa o prevista dentro de las próximas 24 horas.'
            : group.kind === 'baja'
            ? 'Incidencia localizada de baja tensión (afectación parcial).'
            : info.severity === 'precaucion'
            ? 'Trabajo programado a más de 24 horas o afectación parcial.'
            : 'Aviso oficial comunicado por la distribuidora.';

        groupPubs.push({
          id: `enre-${distributor}-${normalizeKey(group.label).replace(/\s+/g, '-')}-${info.locKey.replace(/\s+/g, '-')}-${info.severity}`,
          title: `${cfg.label}: ${group.label} en ${info.localidad}`,
          description: `${
            info.users > 0
              ? `${info.users.toLocaleString('es-AR')} usuarios afectados reportados por el ENRE.`
              : 'Corte informado por el ENRE en el sector.'
          } ${scopeDetail} Estimación oficial de normalización: ${info.norm}.`,
          category: 'servicios',
          severity: info.severity,
          verificationTier: 'official',
          geographicScope: isExactLoc ? 'local_specific' : 'jurisdiction_general',
          locationLabel: `${info.localidad}, ${location.partidoName}`,
          publishedAt: null,
          publishedLabel: payload.ultimaActualizacion
            ? `Parte ENRE ${payload.ultimaActualizacion} hs`
            : 'Parte oficial ENRE',
          lastCheckedAt,
          freshness: 'vigente',
          validityLabel: `Actualizado ${payload.ultimaActualizacion ?? 'recientemente'}`,
          sourceId: `enre-${distributor}`,
          sourceName: `ENRE · Estado del servicio ${cfg.label}`,
          sourceUrl: cfg.page,
        });
      }

      groupPubs.sort((a, b) => {
        const sr =
          sevRank[a.severity as 'urgente' | 'precaucion' | 'informativo'] -
          sevRank[b.severity as 'urgente' | 'precaucion' | 'informativo'];
        if (sr !== 0) return sr;
        if (a.geographicScope === b.geographicScope) return 0;
        return a.geographicScope === 'local_specific' ? -1 : 1;
      });
      matchingPublications.push(...groupPubs);
    }

    // Always include one concise official summary card when there are 0 outages in the partido
    if (matchingPublications.length === 0) {
      matchingPublications.push({
        id: `enre-${distributor}-normal-${normalizeKey(location.partidoName).replace(/\s+/g, '-')}`,
        title: `Servicio eléctrico ${cfg.label} sin cortes reportados en ${location.partidoName}`,
        description: `El parte oficial del ENRE (${
          payload.ultimaActualizacion ?? 'última actualización'
        } hs) no registra interrupciones activas ni cortes programados para ${
          location.partidoName
        }. Total área ${cfg.label}: ${
          payload.totalUsuariosSinSuministro ?? '0'
        } usuarios sin suministro sobre ${
          payload.totalUsuariosConSuministro ?? '—'
        }.`,
        category: 'servicios',
        severity: 'resuelto',
        verificationTier: 'official',
        geographicScope: 'jurisdiction_general',
        locationLabel: `${location.partidoName} · Área de concesión ${cfg.label}`,
        publishedAt: null,
        publishedLabel: payload.ultimaActualizacion
          ? `Parte ENRE ${payload.ultimaActualizacion} hs`
          : 'Parte oficial ENRE',
        lastCheckedAt,
        freshness: 'vigente',
        validityLabel: 'Sin cortes activos informados en el partido',
        sourceId: `enre-${distributor}`,
        sourceName: `ENRE · Estado del servicio ${cfg.label}`,
        sourceUrl: cfg.page,
      });
    }

    return {
      distributor,
      status: 'ok',
      lastCheckedAt,
      lastSuccessAt,
      publications: matchingPublications,
      note: `Estado eléctrico oficial ${cfg.label} consultado en ENRE (corte ${payload.ultimaActualizacion ?? 'vigente'}, caché 5 min).`,
      sourceUrl: cfg.page,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error de conexión';
    const prev = enreCache.get(distributor);
    return {
      distributor,
      status: 'unavailable',
      lastCheckedAt: checkedAt,
      lastSuccessAt: prev?.lastSuccessAt ?? null,
      publications: [],
      note: `No se pudo consultar el parte oficial ENRE ${cfg.label} (${msg}).`,
      sourceUrl: cfg.page,
    };
  }
}
