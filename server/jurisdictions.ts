import type {
  ElectricDistributor,
  JurisdictionContext,
  ResolvedLocation,
  SubZonePreset,
} from '../src/types.ts';

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const EDENOR_PARTIDOS = new Set([
  'san fernando',
  'tigre',
  'san isidro',
  'vicente lopez',
  'general san martin',
  'tres de febrero',
  'moron',
  'ituzaingo',
  'hurlingham',
  'la matanza',
  'pilar',
  'escobar',
  'jose c. paz',
  'malvinas argentinas',
  'san miguel',
  'moreno',
  'merlo',
  'marcos paz',
  'general rodriguez',
  'general las heras',
]);

const EDESUR_PARTIDOS = new Set([
  'avellaneda',
  'lanus',
  'lomas de zamora',
  'quilmes',
  'berazategui',
  'florencio varela',
  'almirante brown',
  'esteban echeverria',
  'ezeiza',
  'canuelas',
  'san vicente',
  'presidente peron',
]);

const CABA_EDENOR_COMUNAS = new Set([
  'comuna 2',
  'comuna 12',
  'comuna 13',
  'comuna 14',
  'comuna 15',
]);

const CABA_EDESUR_COMUNAS = new Set([
  'comuna 1',
  'comuna 3',
  'comuna 4',
  'comuna 5',
  'comuna 6',
  'comuna 7',
  'comuna 8',
  'comuna 9',
  'comuna 10',
  'comuna 11',
]);

const AMBA_PARTIDOS = new Set([
  ...EDENOR_PARTIDOS,
  ...EDESUR_PARTIDOS,
  'la plata',
  'berisso',
  'ensenada',
  'campana',
  'zarate',
  'lujan',
]);

const RAIL_CORRIDORS: { line: string; partidos: Set<string> }[] = [
  {
    line: 'Mitre',
    partidos: new Set([
      'san fernando',
      'tigre',
      'san isidro',
      'vicente lopez',
      'general san martin',
      'escobar',
      'exaltacion de la cruz',
      'campana',
      'zarate',
    ]),
  },
  {
    line: 'Roca',
    partidos: new Set([
      'avellaneda',
      'lanus',
      'lomas de zamora',
      'quilmes',
      'berazategui',
      'florencio varela',
      'almirante brown',
      'esteban echeverria',
      'ezeiza',
      'la plata',
      'ensenada',
      'berisso',
      'canuelas',
      'san vicente',
      'presidente peron',
      'brandsen',
      'chascomus',
      'monte',
      'san miguel del monte',
      'lobos',
    ]),
  },
  {
    line: 'Sarmiento',
    partidos: new Set([
      'tres de febrero',
      'la matanza',
      'moron',
      'ituzaingo',
      'merlo',
      'moreno',
      'general rodriguez',
      'lujan',
      'mercedes',
      'marcos paz',
      'general las heras',
      'lobos',
    ]),
  },
  {
    line: 'San Martín',
    partidos: new Set([
      'tres de febrero',
      'moron',
      'hurlingham',
      'san miguel',
      'jose c. paz',
      'pilar',
      'lujan',
    ]),
  },
  {
    line: 'Belgrano Norte',
    partidos: new Set([
      'vicente lopez',
      'san isidro',
      'tigre',
      'malvinas argentinas',
      'pilar',
    ]),
  },
  {
    line: 'Belgrano Sur',
    partidos: new Set([
      'lanus',
      'lomas de zamora',
      'la matanza',
      'merlo',
      'moron',
      'marcos paz',
      'general las heras',
      'mercedes',
      'lujan',
    ]),
  },
];

const CABA_RAIL_BY_COMUNA: Record<string, string[]> = {
  'comuna 1': ['Mitre', 'Roca', 'Sarmiento', 'San Martín', 'Belgrano Norte'],
  'comuna 2': [],
  'comuna 3': ['Sarmiento'],
  'comuna 4': ['Roca', 'Belgrano Sur'],
  'comuna 5': ['Sarmiento'],
  'comuna 6': ['Sarmiento'],
  'comuna 7': ['Sarmiento'],
  'comuna 8': ['Belgrano Sur'],
  'comuna 9': ['Sarmiento'],
  'comuna 10': ['Sarmiento'],
  'comuna 11': ['San Martín'],
  'comuna 12': ['Mitre'],
  'comuna 13': ['Mitre', 'Belgrano Norte'],
  'comuna 14': ['Mitre', 'San Martín'],
  'comuna 15': ['San Martín', 'Mitre'],
};

const SUBTE_CORRIDORS_BY_COMUNA: Record<string, string[]> = {
  'comuna 1': ['A', 'B', 'C', 'D', 'E'],
  'comuna 2': ['D', 'H'],
  'comuna 3': ['A', 'B', 'E', 'H'],
  'comuna 4': ['H'],
  'comuna 5': ['A', 'B', 'E'],
  'comuna 6': ['A', 'E'],
  'comuna 7': ['A', 'E', 'Premetro'],
  'comuna 8': ['Premetro'],
  'comuna 9': [],
  'comuna 10': [],
  'comuna 11': [],
  'comuna 12': ['B'],
  'comuna 13': ['D'],
  'comuna 14': ['D'],
  'comuna 15': ['B'],
};

export const SUBTE_TRANSFER_GRAPH: Record<string, string[]> = {
  A: ['C', 'D', 'E', 'H'],
  B: ['C', 'D', 'H'],
  C: ['A', 'B', 'D', 'E'],
  D: ['A', 'B', 'C', 'E', 'H'],
  E: ['A', 'C', 'D', 'H', 'Premetro'],
  H: ['A', 'B', 'D', 'E'],
  Premetro: ['E'],
};

const SUBTE_LINE_ORDER = ['A', 'B', 'C', 'D', 'E', 'H', 'Premetro'];

export function getConnectingSubteLines(directLines: string[]): string[] {
  const directSet = new Set(directLines);
  const connecting = new Set<string>();
  for (const line of directLines) {
    for (const neighbor of SUBTE_TRANSFER_GRAPH[line] ?? []) {
      if (!directSet.has(neighbor)) {
        connecting.add(neighbor);
      }
    }
  }
  return Array.from(connecting).sort(
    (a, b) => SUBTE_LINE_ORDER.indexOf(a) - SUBTE_LINE_ORDER.indexOf(b)
  );
}

const VIRREYES_SUBZONES: SubZonePreset[] = [
  {
    id: 'estacion',
    name: 'Estación Virreyes',
    shortName: 'Estación',
    referenceLabel: 'Línea Mitre (Ramal Tigre) · García Mansilla aprox.',
    description: 'Entorno ferroviario y paradas de colectivos sobre el corredor central.',
    center: { lat: -34.4506, lng: -58.5507 },
  },
  {
    id: 'avellaneda',
    name: 'Av. Avellaneda',
    shortName: 'Avellaneda',
    referenceLabel: 'Corredor Av. Nicolás Avellaneda',
    description: 'Eje comercial y de circulación central de Virreyes.',
    center: { lat: -34.4636, lng: -58.5762 },
  },
  {
    id: 'ruta202',
    name: 'Ruta 202 (Av. H. Yrigoyen)',
    shortName: 'Ruta 202',
    referenceLabel: 'Cruce Av. Avellaneda y Ruta Provincial 202',
    description: 'Eje transversal y límite oeste de la localidad.',
    center: { lat: -34.4678, lng: -58.5873 },
  },
  {
    id: 'acceso-tigre',
    name: 'Acceso Norte (Ramal Tigre)',
    shortName: 'Acceso Tigre',
    referenceLabel: 'Límite Virreyes Centro / Virreyes Oeste',
    description: 'Conexión vial directa con la Autopista Acceso Norte Ramal Tigre.',
    center: { lat: -34.4658, lng: -58.5855 },
  },
];

export function resolveJurisdictionContext(
  location: ResolvedLocation
): JurisdictionContext {
  const isCaba =
    location.provinceId === '02' ||
    normalizeKey(location.provinceName).includes('ciudad autonoma');
  const isBuenosAiresProvince =
    location.provinceId === '06' ||
    (!isCaba && normalizeKey(location.provinceName) === 'buenos aires');

  const partidoKey = normalizeKey(
    location.partidoName || location.municipioName || location.localidadName
  );
  const localidadKey = normalizeKey(location.localidadName);

  let electricDistributor: ElectricDistributor | null = null;
  if (isCaba) {
    if (CABA_EDENOR_COMUNAS.has(partidoKey)) {
      electricDistributor = 'edenor';
    } else if (CABA_EDESUR_COMUNAS.has(partidoKey)) {
      electricDistributor = 'edesur';
    } else {
      electricDistributor = 'edenor';
    }
  } else if (isBuenosAiresProvince) {
    if (EDENOR_PARTIDOS.has(partidoKey)) {
      electricDistributor = 'edenor';
    } else if (EDESUR_PARTIDOS.has(partidoKey)) {
      electricDistributor = 'edesur';
    }
  }

  const isAmba = isCaba || (isBuenosAiresProvince && AMBA_PARTIDOS.has(partidoKey));

  const applicableRailLines = isCaba
    ? CABA_RAIL_BY_COMUNA[partidoKey] ?? []
    : isBuenosAiresProvince
    ? RAIL_CORRIDORS.filter((c) => c.partidos.has(partidoKey)).map((c) => c.line)
    : [];

  const applicableSubteLines = isCaba
    ? SUBTE_CORRIDORS_BY_COMUNA[partidoKey] ?? []
    : [];

  const connectingSubteLines = isCaba
    ? getConnectingSubteLines(applicableSubteLines)
    : [];

  const hasMunicipalLiveScraper =
    isBuenosAiresProvince && partidoKey === 'san fernando';

  const availableSubZones =
    isBuenosAiresProvince &&
    partidoKey === 'san fernando' &&
    localidadKey === 'virreyes'
      ? VIRREYES_SUBZONES
      : [];

  return {
    isBuenosAiresProvince,
    isCaba,
    isAmba,
    electricDistributor,
    hasSubteCoverage: isCaba,
    hasTrenesAmbaCoverage: applicableRailLines.length > 0,
    hasMunicipalLiveScraper,
    applicableRailLines,
    applicableSubteLines,
    connectingSubteLines,
    availableSubZones,
  };
}
