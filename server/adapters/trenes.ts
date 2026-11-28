import { load } from 'cheerio';
import type {
  AlertSeverity,
  CivicPublication,
  Coordinates,
  DirectoryPlace,
  FreshnessStatus,
  ResolvedLocation,
  SourceHealthStatus,
  SourceIntegrationMethod,
} from '../../src/types.ts';

const TRENES_URLS = {
  home: 'https://www.argentina.gob.ar/transporte/trenes-argentinos',
  mods: 'https://www.argentina.gob.ar/transporte/trenes-argentinos/modificaciones-en-el-servicio-y-novedades',
  ambaStationsGeoJson:
    'https://cdn.buenosaires.gob.ar/datosabiertos/datasets/estaciones-de-ferrocarril/estaciones-de-ferrocarril.geojson',
  pbaStationsCsv:
    'https://catalogo.datos.gba.gob.ar/dataset/007e56d4-9123-485c-83e0-4556b6c75784/resource/dc2d7c3e-96ba-4fe6-b18c-9becd9643e87/download/estaciones-ferrocarril-082026.csv',
} as const;

const ALLOWED_TRENES_HOSTS = new Set([
  'www.argentina.gob.ar',
  'argentina.gob.ar',
  'cdn.buenosaires.gob.ar',
  'catalogo.datos.gba.gob.ar',
]);

const REQUEST_HEADERS = {
  'User-Agent': 'AlertaEnTuBarrio/2.0 (Plataforma-Civica-Local)',
  Accept: 'text/html,application/json,text/csv;q=0.9,*/*;q=0.8',
  'Accept-Language': 'es-AR,es;q=0.9',
};

const CACHE_TTL = {
  stationsMs: 12 * 60 * 60 * 1000,
  modsMs: 10 * 60 * 1000,
  branchPageMs: 10 * 60 * 1000,
};

export interface RailStation {
  id: string;
  name: string;
  line: string | null;
  ramalHint: string | null;
  localidad: string | null;
  partido: string | null;
  coordinates: Coordinates;
  sourceName: string;
}

export interface RailBranchDefinition {
  id: string;
  lineKey: string;
  lineLabel: string;
  branchName: string;
  officialUrl: string;
  stations: string[];
  /** Keywords in modificaciones-en-el-servicio titles/descriptions that positively map to this branch */
  modKeywords: string[];
  /** Direct extension branches (end-to-end continuation without lateral transfer) */
  directExtensions: string[];
}

export const RAIL_BRANCHES: RailBranchDefinition[] = [
  // ================= LÍNEA ROCA =================
  {
    id: 'roca-constitucion-korn',
    lineKey: 'roca',
    lineLabel: 'Línea Roca',
    branchName: 'Plaza Constitución – Glew – Alejandro Korn',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos-de-trenes/plaza-constitucion-glew',
    stations: [
      'Plaza Constitución',
      'Hipólito Yrigoyen',
      'Darío Santillán y Maximiliano Kosteki',
      'Avellaneda',
      'Gerli',
      'Lanús',
      'Remedios de Escalada',
      'Banfield',
      'Lomas de Zamora',
      'Temperley',
      'Adrogué',
      'Burzaco',
      'Longchamps',
      'Glew',
      'Guernica',
      'Alejandro Korn',
    ],
    modKeywords: [
      'a. korn',
      'alejandro korn',
      'glew',
      'burzaco',
      'longchamps',
      'adrogue',
      'guernica',
    ],
    directExtensions: ['roca-korn-chascomus'],
  },
  {
    id: 'roca-korn-chascomus',
    lineKey: 'roca',
    lineLabel: 'Línea Roca',
    branchName: 'Alejandro Korn – Chascomús',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos-de-trenes/alejandro-korn-chascomus',
    stations: [
      'Alejandro Korn',
      'Domselaar',
      'Cnel. Brandsen',
      'Brandsen',
      'Jeppener',
      'Altamirano',
      'Gándara',
      'Chascomús',
    ],
    modKeywords: ['chascomus', 'brandsen', 'domselaar', 'jeppener', 'altamirano'],
    directExtensions: ['roca-constitucion-korn'],
  },
  {
    id: 'roca-constitucion-ezeiza',
    lineKey: 'roca',
    lineLabel: 'Línea Roca',
    branchName: 'Plaza Constitución – Ezeiza – Cañuelas',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos-de-trenes/plaza-constitucion-ezeiza',
    stations: [
      'Plaza Constitución',
      'Hipólito Yrigoyen',
      'Darío Santillán y Maximiliano Kosteki',
      'Avellaneda',
      'Gerli',
      'Lanús',
      'Remedios de Escalada',
      'Banfield',
      'Lomas de Zamora',
      'Temperley',
      'Turdera',
      'Llavallol',
      'Luis Guillón',
      'Monte Grande',
      'El Jagüel',
      'Ezeiza',
      'Unión Ferroviaria',
      'Tristán Suárez',
      'Spegazzini',
      'Máximo Paz',
      'Vicente Casares',
      'Alejandro Petión',
      'Kloosterman',
      'Levene',
      'Cañuelas',
    ],
    modKeywords: [
      'ezeiza',
      'ezeiza - canuelas',
      'monte grande',
      'llavallol',
      'luis guillon',
      'tristan suarez',
      'spegazzini',
    ],
    directExtensions: ['roca-canuelas-monte-lobos'],
  },
  {
    id: 'roca-canuelas-monte-lobos',
    lineKey: 'roca',
    lineLabel: 'Línea Roca',
    branchName: 'Cañuelas – Monte / Cañuelas – Lobos',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos-de-trenes/canuelas-monte-canuelas-lobos',
    stations: [
      'Cañuelas',
      'Uribelarrea',
      'Empalme Lobos',
      'Lobos',
      'La Noria',
      'Abbott',
      'San Miguel del Monte',
      'Monte',
    ],
    modKeywords: [
      'canuelas - lobos',
      'canuelas - monte',
      'empalme lobos',
      'uribelarrea',
      'abbott',
      'ramal canuelas',
    ],
    directExtensions: ['roca-constitucion-ezeiza'],
  },
  {
    id: 'roca-constitucion-bosques-temperley',
    lineKey: 'roca',
    lineLabel: 'Línea Roca',
    branchName: 'Plaza Constitución – Bosques – Gutiérrez (vía Temperley)',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos-de-trenes/plaza-constitucion-bosques',
    stations: [
      'Plaza Constitución',
      'Hipólito Yrigoyen',
      'Darío Santillán y Maximiliano Kosteki',
      'Avellaneda',
      'Gerli',
      'Lanús',
      'Remedios de Escalada',
      'Banfield',
      'Lomas de Zamora',
      'Temperley',
      'José Mármol',
      'Rafael Calzada',
      'Claypole',
      'Ardigó',
      'Florencio Varela',
      'Zeballos',
      'Bosques',
      'Santa Sofía',
      'Gutiérrez',
    ],
    modKeywords: [
      'bosques via temperley',
      'bosques - gutierrez',
      'jose marmol',
      'rafael calzada',
      'claypole',
      'florencio varela',
      'ardigo',
      'gutierrez',
    ],
    directExtensions: [],
  },
  {
    id: 'roca-constitucion-bosques-quilmes',
    lineKey: 'roca',
    lineLabel: 'Línea Roca',
    branchName: 'Plaza Constitución – Bosques (vía Quilmes)',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos-de-trenes/plaza-constitucion-bosques-quilmes',
    stations: [
      'Plaza Constitución',
      'Darío Santillán y Maximiliano Kosteki',
      'Avellaneda',
      'Sarandí',
      'Villa Domínico',
      'Wilde',
      'Don Bosco',
      'Bernal',
      'Quilmes',
      'Ezpeleta',
      'Berazategui',
      'Villa España',
      'Ranelagh',
      'Sourigues',
      'Bosques',
    ],
    modKeywords: [
      'bosques (via quilmes)',
      'bosques via quilmes',
      'villa espana',
      'ranelagh',
      'sourigues',
    ],
    directExtensions: [],
  },
  {
    id: 'roca-constitucion-laplata',
    lineKey: 'roca',
    lineLabel: 'Línea Roca',
    branchName: 'Plaza Constitución – La Plata',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos-de-trenes/plaza-constitucion-la-plata',
    stations: [
      'Plaza Constitución',
      'Darío Santillán y Maximiliano Kosteki',
      'Avellaneda',
      'Sarandí',
      'Villa Domínico',
      'Wilde',
      'Don Bosco',
      'Bernal',
      'Quilmes',
      'Ezpeleta',
      'Berazategui',
      'Plátanos',
      'Hudson',
      'Pereyra',
      'Villa Elisa',
      'City Bell',
      'Gonnet',
      'Ringuelet',
      'Tolosa',
      'La Plata',
    ],
    modKeywords: [
      'la plata',
      'city bell',
      'villa elisa',
      'hudson',
      'platanos',
      'gonnet',
      'tolosa',
      'ringuelet',
      'quilmes',
      'berazategui',
    ],
    directExtensions: [],
  },
  {
    id: 'roca-temperley-haedo',
    lineKey: 'roca',
    lineLabel: 'Línea Roca',
    branchName: 'Temperley – Haedo',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos-de-trenes/temperley-haedo',
    stations: [
      'Temperley',
      'Hospital Español',
      'Santa Catalina',
      'Juan XXIII',
      'Kilómetro 34',
      'Intendente Turner',
      'De Elía',
      'Ingeniero Castello',
      'La Tablada',
      'Tablada',
      'San Justo',
      'Ingeniero Brian',
      'Haedo',
    ],
    modKeywords: [
      'temperley - haedo',
      'hospital espanol',
      'la tablada',
      'san justo',
      'santa catalina',
      'juan xxiii',
    ],
    directExtensions: [],
  },

  // ================= LÍNEA MITRE =================
  {
    id: 'mitre-retiro-tigre',
    lineKey: 'mitre',
    lineLabel: 'Línea Mitre',
    branchName: 'Retiro – Tigre',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/areametropolitana/retiro-tigre',
    stations: [
      'Retiro',
      'Lisandro de la Torre',
      'Belgrano C',
      'Núñez',
      'Rivadavia',
      'Vicente López',
      'Olivos',
      'La Lucila',
      'Martínez',
      'Acassuso',
      'San Isidro',
      'Beccar',
      'Victoria',
      'Virreyes',
      'San Fernando',
      'Carupá',
      'Tigre',
    ],
    modKeywords: ['retiro - tigre', 'ramal tigre', 'maldonado y tigre', 'virreyes'],
    directExtensions: ['mitre-victoria-capilla'],
  },
  {
    id: 'mitre-victoria-capilla',
    lineKey: 'mitre',
    lineLabel: 'Línea Mitre',
    branchName: 'Victoria – Capilla del Señor',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos/areametropolitana/lineamitre/victoria-capilla-del-senor',
    stations: [
      'Victoria',
      'Schweitzer',
      'El Talar',
      'López Camelo',
      'Garín',
      'Maquinista Savio',
      'Matheu',
      'Los Cardales',
      'Capilla del Señor',
    ],
    modKeywords: ['capilla del senor', 'victoria - capilla', 'garin', 'matheu', 'los cardales'],
    directExtensions: ['mitre-retiro-tigre'],
  },
  {
    id: 'mitre-retiro-suarez-mitre',
    lineKey: 'mitre',
    lineLabel: 'Línea Mitre',
    branchName: 'Retiro – José León Suárez / Bartolomé Mitre',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos/areametropolitana/lineamitre',
    stations: [
      'Retiro',
      '3 de Febrero',
      'Ministro Carranza',
      'Colegiales',
      'Belgrano R',
      'Coghlan',
      'Saavedra',
      'Juan B. Justo',
      'Florida',
      'Cetrángolo',
      'Bartolomé Mitre',
      'Drago',
      'Urquiza',
      'Pueyrredón',
      'Miguelete',
      'San Martín',
      'San Andrés',
      'Malaver',
      'Villa Ballester',
      'Chilavert',
      'José León Suárez',
    ],
    modKeywords: [
      'j.l.r suarez',
      'j. l. suarez',
      'jose leon suarez',
      'bme. mitre',
      'bartolome mitre',
      'belgrano r',
    ],
    directExtensions: ['mitre-ballester-zarate'],
  },
  {
    id: 'mitre-ballester-zarate',
    lineKey: 'mitre',
    lineLabel: 'Línea Mitre',
    branchName: 'Villa Ballester – Zárate',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos/areametropolitana/lineamitre/villa-ballester-zarate',
    stations: [
      'Villa Ballester',
      'Bancalari',
      'General Pacheco',
      'Benavídez',
      'Ingeniero Maschwitz',
      'Escobar',
      'Río Luján',
      'Otamendi',
      'Campana',
      'Zárate',
    ],
    modKeywords: ['ballester - zarate', 'zarate', 'campana', 'escobar', 'benavidez'],
    directExtensions: ['mitre-retiro-suarez-mitre'],
  },

  // ================= TREN DE LA COSTA =================
  {
    id: 'tren-de-la-costa',
    lineKey: 'mitre',
    lineLabel: 'Tren de la Costa',
    branchName: 'Maipú – Delta (Tren de la Costa)',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos/areametropolitana/tren-de-la-costa',
    stations: [
      'Maipú',
      'Borges',
      'Libertador',
      'Anchorena',
      'Barrancas',
      'San Isidro R',
      'Punta Chica',
      'Marina Nueva',
      'San Fernando R',
      'Canal',
      'Delta',
    ],
    modKeywords: ['tren de la costa', 'maipu', 'delta'],
    directExtensions: [],
  },

  // ================= LÍNEA SARMIENTO =================
  {
    id: 'sarmiento-once-moreno',
    lineKey: 'sarmiento',
    lineLabel: 'Línea Sarmiento',
    branchName: 'Once – Moreno',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos/areametropolitana/lineasarmiento/once-moreno',
    stations: [
      'Once',
      'Caballito',
      'Flores',
      'Floresta',
      'Villa Luro',
      'Liniers',
      'Ciudadela',
      'Ramos Mejía',
      'Haedo',
      'Morón',
      'Castelar',
      'Ituzaingó',
      'San Antonio de Padua',
      'Merlo',
      'Paso del Rey',
      'Moreno',
    ],
    modKeywords: [
      'once - moreno',
      'once y castelar',
      'ramos mejia',
      'ciudadela',
      'moron',
      'castelar',
      'ituzaingo',
      'padua',
    ],
    directExtensions: ['sarmiento-moreno-mercedes', 'sarmiento-merlo-lobos'],
  },
  {
    id: 'sarmiento-moreno-mercedes',
    lineKey: 'sarmiento',
    lineLabel: 'Línea Sarmiento',
    branchName: 'Moreno – Mercedes',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos/areametropolitana/lineasarmiento/moreno-mercedes',
    stations: [
      'Moreno',
      'La Reja',
      'Francisco Álvarez',
      'Ingeniero Pablo Marín',
      'Las Malvinas',
      'General Rodríguez',
      'La Fraternidad',
      'Lezica y Torrezuri',
      'Universidad de Luján',
      'Luján',
      'Jáuregui',
      'Olivera',
      'Gowland',
      'Mercedes',
    ],
    modKeywords: ['moreno - mercedes', 'general rodriguez', 'lujan', 'jauregui', 'mercedes'],
    directExtensions: ['sarmiento-once-moreno'],
  },
  {
    id: 'sarmiento-merlo-lobos',
    lineKey: 'sarmiento',
    lineLabel: 'Línea Sarmiento',
    branchName: 'Merlo – Lobos',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos/areametropolitana/lineasarmiento/merlo-lobos',
    stations: [
      'Merlo',
      'Km 34,5',
      'Ferrari',
      'Mariano Acosta',
      'Marcos Paz',
      'Zamudio',
      'Hornos',
      'General Las Heras',
      'Las Heras',
      'Speratti',
      'Zapiola',
      'Empalme Lobos',
      'Lobos',
    ],
    modKeywords: ['merlo - lobos', 'las heras', 'marcos paz', 'mariano acosta', 'zapiola'],
    directExtensions: ['sarmiento-once-moreno'],
  },

  // ================= LÍNEA SAN MARTÍN =================
  {
    id: 'sanmartin-retiro-cabred',
    lineKey: 'san martin',
    lineLabel: 'Línea San Martín',
    branchName: 'Retiro – Pilar / Dr. Cabred',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos/areametropolitana/lineasanmartin/retiro-pilar-dr-cabred',
    stations: [
      'Retiro',
      'Palermo',
      'Villa Crespo',
      'La Paternal',
      'Villa del Parque',
      'Devoto',
      'Sáenz Peña',
      'Santos Lugares',
      'Caseros',
      'El Palomar',
      'Hurlingham',
      'William Morris',
      'Bella Vista',
      'Muñiz',
      'San Miguel',
      'José C. Paz',
      'Sol y Verde',
      'Presidente Derqui',
      'Villa Astolfi',
      'Pilar',
      'Manzanares',
      'Dr. Cabred',
    ],
    modKeywords: ['san martin', 'retiro - pilar', 'cabred', 'palomar', 'hurlingham', 'caseros', 'pilar'],
    directExtensions: [],
  },

  // ================= LÍNEA BELGRANO SUR =================
  {
    id: 'belgranosur-catan-marinos',
    lineKey: 'belgrano sur',
    lineLabel: 'Línea Belgrano Sur',
    branchName: 'Dr. A. Sáenz – González Catán / Marinos del Crucero Gral. Belgrano',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos/areametropolitana/lineabelgranosur/buenos-aires-gonzalez-catan-buenos-aires-marinos-del-crucero-02',
    stations: [
      'Dr. A. Sáenz',
      'Sáenz',
      'Buenos Aires',
      'Villa Soldati',
      'Presidente Illia',
      'Villa Lugano',
      'Villa Madero',
      'Marinos del Fournier',
      'Tapiales',
      'Aldo Bonzi',
      'Mendeville',
      'José Ingenieros',
      'Justo Villegas',
      'Isidro Casanova',
      'Rafael Castillo',
      'Merlo Gómez',
      'Libertad',
      'Marinos del Crucero Gral. Belgrano',
      'Querandí',
      'Gregorio de Laferrere',
      'Laferrere',
      'Eva Duarte',
      'Independencia',
      'González Catán',
    ],
    modKeywords: [
      'tapiales',
      'm.c.g. belgrano',
      'marinos del crucero',
      'gonzalez catan',
      'dr. saenz',
      'laferrere',
      'isidro casanova',
    ],
    directExtensions: ['belgranosur-catan-lozano'],
  },
  {
    id: 'belgranosur-catan-lozano',
    lineKey: 'belgrano sur',
    lineLabel: 'Línea Belgrano Sur',
    branchName: 'González Catán – Lozano',
    officialUrl:
      'https://www.argentina.gob.ar/transporte/trenes-argentinos/horarios-tarifas-y-recorridos-de-trenes/gonzalez-catan-lozano',
    stations: ['González Catán', '20 de Junio', 'Marcos Paz', 'Villars', 'Lozano'],
    modKeywords: ['gonzalez catan - lozano', '20 de junio', 'villars', 'lozano'],
    directExtensions: ['belgranosur-catan-marinos'],
  },
];

interface RawModAlert {
  lineKey: string;
  lineLabel: string;
  title: string;
  description: string;
  severity: AlertSeverity;
  publishedAt: string | null;
  publishedLabel: string;
  freshness: FreshnessStatus;
  sourceUrl: string;
  isHomeNews: boolean;
}

interface BranchPageData {
  alerts: Array<{
    title: string;
    description: string;
    severity: AlertSeverity;
    sourceUrl: string;
  }>;
  horariosUrl: string | null;
  tarifasUrl: string | null;
  scheduleSummary: string | null;
  lastCheckedAt: string;
  ok: boolean;
  error?: string;
}

export interface TrenesQueryResult {
  status: SourceHealthStatus;
  method: SourceIntegrationMethod;
  cacheTtlMinutes: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  publications: CivicPublication[];
  places: DirectoryPlace[];
  matchedBranches: string[];
  note: string;
  sourceUrl: string;
}

let railStationsCache: { data: RailStation[]; fetchedAtMs: number } | null = null;
let modsCache: {
  items: RawModAlert[];
  fetchedAtMs: number;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  status: 'ok' | 'degraded' | 'unavailable';
  modsPageOk: boolean;
  homePageOk: boolean;
  note: string;
} | null = null;
const branchPageCache = new Map<
  string,
  { data: BranchPageData; fetchedAtMs: number }
>();

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanText(input: string): string {
  return input.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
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

function safeTrenesUrl(rawUrl: string | undefined, fallback: string): string {
  if (!rawUrl) return fallback;
  try {
    const cleaned = rawUrl.replace(/^blank:#/i, '').trim();
    const resolved = cleaned.startsWith('/')
      ? new URL(cleaned, fallback)
      : new URL(cleaned);
    if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') {
      return fallback;
    }
    return resolved.toString();
  } catch {
    return fallback;
  }
}

async function fetchAllowed(url: string, timeoutMs = 8000): Promise<Response> {
  const parsed = new URL(url);
  if (
    parsed.protocol !== 'https:' ||
    !ALLOWED_TRENES_HOSTS.has(parsed.hostname)
  ) {
    throw new Error(`Host no autorizado: ${parsed.hostname}`);
  }
  const res = await fetch(parsed.toString(), {
    signal: AbortSignal.timeout(timeoutMs),
    headers: REQUEST_HEADERS,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res;
}

const SPANISH_MONTHS: Record<string, string> = {
  enero: '01',
  febrero: '02',
  marzo: '03',
  abril: '04',
  mayo: '05',
  junio: '06',
  julio: '07',
  agosto: '08',
  septiembre: '09',
  setiembre: '09',
  octubre: '10',
  noviembre: '11',
  diciembre: '12',
};

function parseSpanishLongDate(raw: string): string | null {
  const match = normalizeKey(raw).match(
    /(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{4})/
  );
  if (!match) return null;
  const month = SPANISH_MONTHS[match[2]];
  if (!month) return null;
  const day = match[1].padStart(2, '0');
  return `${match[3]}-${month}-${day}T12:00:00-03:00`;
}

function computeFreshness(isoDate: string | null): FreshnessStatus {
  if (!isoDate) return 'vigente';
  const ms = Date.parse(isoDate);
  if (Number.isNaN(ms)) return 'vigente';
  const ageDays = (Date.now() - ms) / (1000 * 60 * 60 * 24);
  if (ageDays <= 3) return 'vigente';
  if (ageDays <= 14) return 'reciente';
  return 'anterior';
}

function normalizeRailLineKey(summary: string): string {
  const s = normalizeKey(summary);
  if (s.includes('mitre')) return 'mitre';
  if (s.includes('roca')) return 'roca';
  if (s.includes('sarmiento')) return 'sarmiento';
  if (s.includes('san martin')) return 'san martin';
  if (s.includes('belgrano norte')) return 'belgrano norte';
  if (s.includes('belgrano sur')) return 'belgrano sur';
  if (s.includes('tren de la costa')) return 'mitre';
  return s;
}

function parseCsvLine(line: string): string[] {
  const cols: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

async function loadOfficialRailStations(force = false): Promise<RailStation[]> {
  const now = Date.now();
  if (
    !force &&
    railStationsCache &&
    now - railStationsCache.fetchedAtMs < CACHE_TTL.stationsMs
  ) {
    return railStationsCache.data;
  }

  const stations: RailStation[] = [];

  const [ambaRes, pbaRes] = await Promise.allSettled([
    fetchAllowed(TRENES_URLS.ambaStationsGeoJson, 9000).then((r) => r.json()),
    fetchAllowed(TRENES_URLS.pbaStationsCsv, 9000).then((r) => r.text()),
  ]);

  if (ambaRes.status === 'fulfilled') {
    try {
      const geo = ambaRes.value as {
        features?: Array<{
          properties?: {
            id?: number;
            nombre?: string;
            linea?: string;
            ramal?: string | null;
            localidad?: string | null;
            partido?: string | null;
            lat?: number;
            long?: number;
          };
          geometry?: { coordinates?: [number, number] };
        }>;
      };

      for (const f of geo.features ?? []) {
        const p = f.properties;
        const name = cleanText(p?.nombre ?? '');
        const lat = p?.lat ?? f.geometry?.coordinates?.[1];
        const lng = p?.long ?? f.geometry?.coordinates?.[0];
        if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

        stations.push({
          id: `rail-amba-${p?.id ?? stations.length}`,
          name,
          line: p?.linea ? cleanText(p.linea) : null,
          ramalHint: p?.ramal ? cleanText(p.ramal) : null,
          localidad: p?.localidad ? cleanText(p.localidad) : null,
          partido: p?.partido ? cleanText(p.partido) : null,
          coordinates: { lat: lat as number, lng: lng as number },
          sourceName: 'Datos Abiertos CABA / AMBA · Red Ferroviaria',
        });
      }
    } catch (err) {
      console.warn('[trenes] Error procesando GeoJSON AMBA:', err);
    }
  }

  if (pbaRes.status === 'fulfilled') {
    try {
      const lines = pbaRes.value.split(/\r?\n/).filter(Boolean);
      if (lines.length > 1) {
        const headers = parseCsvLine(lines[0]).map((h) => normalizeKey(h));
        const idxNam = headers.indexOf('nam');
        const idxFdc = headers.indexOf('fdc');
        const idxLat = headers.indexOf('latitud');
        const idxLng = headers.indexOf('longitud');

        for (let i = 1; i < lines.length; i++) {
          const cols = parseCsvLine(lines[i]);
          const name = cleanText(cols[idxNam] ?? '');
          const lat = Number(cols[idxLat]);
          const lng = Number(cols[idxLng]);
          if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;

          // Deduplicate against AMBA GeoJSON stations within 0.45 km
          const normName = normalizeKey(name);
          const alreadyPresent = stations.some(
            (st) =>
              haversineKm(st.coordinates, { lat, lng }) <= 0.45 &&
              (normalizeKey(st.name) === normName ||
                normalizeKey(st.name).includes(normName) ||
                normName.includes(normalizeKey(st.name)))
          );
          if (alreadyPresent) continue;

          stations.push({
            id: `rail-pba-${i}`,
            name,
            line: null,
            ramalHint: null,
            localidad: null,
            partido: null,
            coordinates: { lat, lng },
            sourceName:
              cleanText(cols[idxFdc] ?? '') ||
              'Datos Abiertos PBA · IGN / Trenes Argentinos',
          });
        }
      }
    } catch (err) {
      console.warn('[trenes] Error procesando CSV PBA:', err);
    }
  }

  if (stations.length > 0) {
    railStationsCache = { data: stations, fetchedAtMs: now };
  }
  return stations.length > 0 ? stations : railStationsCache?.data ?? [];
}

function stationMatchesBranchName(
  stationName: string,
  branchStation: string
): boolean {
  const a = normalizeKey(stationName).replace(/^estacion\s+/, '');
  const b = normalizeKey(branchStation).replace(/^estacion\s+/, '');
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 6 && b.length >= 6 && (a.includes(b) || b.includes(a))) {
    return true;
  }
  return false;
}

function inferLineMatchesStation(
  station: RailStation,
  branch: RailBranchDefinition
): boolean {
  if (!station.line) return true;
  const stLine = normalizeRailLineKey(station.line);
  if (branch.id === 'tren-de-la-costa') {
    return (
      stLine.includes('costa') ||
      stLine === 'mitre' ||
      normalizeKey(station.ramalHint ?? '').includes('maipu')
    );
  }
  return stLine === branch.lineKey;
}

function resolveBranchesForLocation(
  location: ResolvedLocation,
  applicableLineKeys: Set<string>,
  allStations: RailStation[]
): {
  primaryBranches: RailBranchDefinition[];
  extensionBranches: RailBranchDefinition[];
  nearbyStations: Array<{ station: RailStation; distKm: number }>;
} {
  const stationsWithDist = allStations
    .map((station) => ({
      station,
      distKm: haversineKm(location.coordinates, station.coordinates),
    }))
    .filter((s) => s.distKm <= 8)
    .sort((a, b) => a.distKm - b.distKm);

  const locKey = normalizeKey(location.localidadName);

  // 1. Prefer exact locality station match or stations within 1.4 km
  const exactOrImmediate = stationsWithDist.filter(
    ({ station, distKm }) =>
      distKm <= 1.4 ||
      (distKm <= 4.0 && normalizeKey(station.name) === locKey) ||
      (distKm <= 3.0 && normalizeKey(station.localidad ?? '') === locKey)
  );

  // 2. Fallback to stations within 2.4 km, or closest station within 4.5 km
  const anchorStations =
    exactOrImmediate.length > 0
      ? exactOrImmediate
      : stationsWithDist.filter((s) => s.distKm <= 2.4).length > 0
      ? stationsWithDist.filter((s) => s.distKm <= 2.4)
      : stationsWithDist.filter((s) => s.distKm <= 4.5).slice(0, 2);

  const primarySet = new Set<RailBranchDefinition>();

  for (const { station } of anchorStations) {
    for (const branch of RAIL_BRANCHES) {
      if (!applicableLineKeys.has(branch.lineKey)) continue;
      if (!inferLineMatchesStation(station, branch)) continue;
      const stopsHere = branch.stations.some((bSt) =>
        stationMatchesBranchName(station.name, bSt)
      );
      if (stopsHere) {
        primarySet.add(branch);
      }
    }
  }

  // Fallback if Georef centroid is in a large rural partido (> 4.5 km from station)
  if (primarySet.size === 0) {
    const partidoKey = normalizeKey(location.partidoName);
    const samePartidoStations = stationsWithDist.filter(
      ({ station }) =>
        normalizeKey(station.partido ?? '') === partidoKey ||
        normalizeKey(station.localidad ?? '') === locKey
    );
    for (const { station } of samePartidoStations.slice(0, 3)) {
      for (const branch of RAIL_BRANCHES) {
        if (!applicableLineKeys.has(branch.lineKey)) continue;
        if (!inferLineMatchesStation(station, branch)) continue;
        if (
          branch.stations.some((bSt) =>
            stationMatchesBranchName(station.name, bSt)
          )
        ) {
          primarySet.add(branch);
        }
      }
    }
  }

  const branchById = new Map(RAIL_BRANCHES.map((b) => [b.id, b]));
  const extensionSet = new Set<RailBranchDefinition>();
  for (const pb of primarySet) {
    for (const extId of pb.directExtensions) {
      const ext = branchById.get(extId);
      if (ext && !primarySet.has(ext)) {
        extensionSet.add(ext);
      }
    }
  }

  return {
    primaryBranches: Array.from(primarySet),
    extensionBranches: Array.from(extensionSet),
    nearbyStations: stationsWithDist.filter((s) => s.distKm <= 4.5).slice(0, 8),
  };
}

const SOFT_ERROR_HTML_PATTERNS = [
  /\b(404|403|500|502|503|504)\b.*\b(error|not found|no encontrada|unavailable|no disponible|forbidden)\b/i,
  /\bp[aá]gina no encontrada\b/i,
  /\bno se pudo encontrar la p[aá]gina\b/i,
  /\bsitio en mantenimiento\b/i,
  /\bservicio temporalmente no disponible\b/i,
  /\bjust a moment\b/i,
  /\bchecking your browser\b/i,
  /\benable javascript and cookies\b/i,
  /\baccess denied\b/i,
  /\battention required!\s*\|\s*cloudflare\b/i,
];

function looksLikeSoftErrorHtml(html: string): boolean {
  const trimmed = html.trim();
  if (trimmed.length < 180) return true;
  if (!/<(html|body|main|article|div|section|details|table|h1|h2)\b/i.test(trimmed)) {
    return true;
  }
  const $ = load(trimmed);
  const titleAndHeading = cleanText(
    `${$('title').first().text()} ${$('h1').first().text()}`
  );
  if (SOFT_ERROR_HTML_PATTERNS.some((re) => re.test(titleAndHeading))) {
    return true;
  }
  const bodyText = cleanText($('body').text() || $.text());
  if (bodyText.length < 60) return true;
  if (
    bodyText.length < 900 &&
    SOFT_ERROR_HTML_PATTERNS.some((re) => re.test(bodyText))
  ) {
    return true;
  }
  return false;
}

function isKnownRailLineKey(lineKey: string): boolean {
  return (
    lineKey === 'mitre' ||
    lineKey === 'roca' ||
    lineKey === 'sarmiento' ||
    lineKey === 'san martin' ||
    lineKey === 'belgrano norte' ||
    lineKey === 'belgrano sur'
  );
}

const MOD_NOTICE_KEYWORDS =
  /\b(demora|interrump|limitad|cancel|suspend|normal|obra|cronograma|especial|recorrido|detiene|cabecera|frecuencia|servicio)\b/i;

const TRENES_PARTIAL_SERVICE_RE =
  /\b(servicio\s+limitado|recorrido\s+limitado|limitad[oa]s?|no\s+se\s+detienen?|sin\s+detencion|estacion(?:es)?\s+cerrad[ao]s?|demora|demoras|frecuencia\s+reducida|parcial|un\s+sentido|circula\s+(?:hasta|desde|entre)|solo\s+(?:hasta|desde|entre)|interrumpid[oa]\s+(?:el\s+tramo\s+)?entre|suspendid[oa]\s+(?:el\s+tramo\s+)?entre|desvios?|alternativas?)\b/;

const TRENES_TOTAL_INTERRUPTION_RE =
  /\b(interrupcion\s+total|servicio\s+totalmente\s+interrumpido|suspension\s+total|sin\s+servicio\s+en\s+toda|no\s+circula\s+(?:ningun|toda)|paro\s+(?:de\s+)?trenes|paro\s+total)\b/;

const TRENES_NORMAL_RE =
  /\b(servicio\s+normal|circula\s+con\s+normalidad|reanuda(?:do|da)?|restablecid[oa]|normalizad[oa])\b/;

export function classifyTrenesSeverity(
  text: string,
  cssClass = ''
): AlertSeverity {
  const norm = normalizeKey(text);
  const cls = normalizeKey(cssClass);

  if (
    TRENES_NORMAL_RE.test(norm) &&
    !/\b(interrump|suspend|demora|limitad|cerrad)\b/.test(norm)
  ) {
    return 'resuelto';
  }

  // Total interruption of the entire line/branch
  if (TRENES_TOTAL_INTERRUPTION_RE.test(norm)) {
    return 'urgente';
  }

  // Partial disruptions (limited route, skipped/closed stations, delays, partial interruptions)
  if (TRENES_PARTIAL_SERVICE_RE.test(norm)) {
    return 'precaucion';
  }

  // Whole-branch interruption/suspension without partial qualifiers
  if (cls.includes('danger') || /\b(interrump|suspend|cancel)\w*\b/.test(norm)) {
    return 'urgente';
  }

  if (cls.includes('warning') || /\bmodific|alterad|obra\b/.test(norm)) {
    return 'precaucion';
  }

  return 'informativo';
}

export function parseTrenesModsHtml(html: string): {
  ok: boolean;
  items: RawModAlert[];
  matchedLineSections: number;
  error?: string;
} {
  if (looksLikeSoftErrorHtml(html)) {
    return {
      ok: false,
      items: [],
      matchedLineSections: 0,
      error: 'Página inválida o de error HTTP 200 en modificaciones',
    };
  }

  const $ = load(html);
  const items: RawModAlert[] = [];
  const seenKeys = new Set<string>();
  const matchedLines = new Set<string>();

  const pushNotice = (
    lineKey: string,
    lineLabel: string,
    title: string,
    body: string,
    severity: AlertSeverity,
    sourceUrl: string
  ) => {
    const cleanTitle = cleanText(title);
    const cleanBody = cleanText(body);
    if (!cleanTitle && !cleanBody) return;
    const dedup = `${lineKey}|${normalizeKey(cleanTitle)}|${normalizeKey(cleanBody).slice(0, 60)}`;
    if (seenKeys.has(dedup)) return;
    seenKeys.add(dedup);
    items.push({
      lineKey,
      lineLabel,
      title: cleanTitle || `Modificación de servicio en ${lineLabel}`,
      description: cleanBody || cleanTitle,
      severity,
      publishedAt: null,
      publishedLabel: 'Estado operativo publicado en portada',
      freshness: 'vigente',
      sourceUrl,
      isHomeNews: false,
    });
  };

  const extractAlertsFromContainer = (
    container: ReturnType<typeof $>,
    lineKey: string,
    lineLabel: string
  ) => {
    const alertEls = container.find(
      '.alert, [role="alert"], .callout, .aviso, .mensaje-servicio, .modificacion-item, .novedad-item'
    );

    if (alertEls.length > 0) {
      alertEls.each((_idx, alertEl) => {
        const $alert = $(alertEl);
        const cls = normalizeKey($alert.attr('class') || '');
        const title = cleanText(
          $alert.find('h5, h4, h3, .h5, .alert-heading, strong').first().text()
        );
        const paras = cleanText($alert.find('p').text());
        const full = cleanText($alert.text());
        const body =
          paras ||
          (title && full.startsWith(title)
            ? cleanText(full.slice(title.length))
            : full);
        const rawHref = $alert.find('a').first().attr('href');
        const sourceUrl = safeTrenesUrl(rawHref, TRENES_URLS.mods);
        const severity = classifyTrenesSeverity(`${title} ${body}`, cls);

        pushNotice(lineKey, lineLabel, title, body, severity, sourceUrl);
      });
      return;
    }

    // Fallback when alerts are rendered as structured list items/cards without Bootstrap .alert
    container
      .find('.card, .panel-body li, .accordion-body li, .collapse li, .views-row, article, p')
      .each((_, node) => {
        const text = cleanText($(node).text());
        if (text.length < 20 || text === lineLabel) return;
        if (!MOD_NOTICE_KEYWORDS.test(text)) return;
        const title = cleanText(
          $(node).find('h4, h5, strong, .title').first().text()
        );
        const rawHref = $(node).find('a').first().attr('href');
        const severity = classifyTrenesSeverity(text);
        pushNotice(
          lineKey,
          lineLabel,
          title || text.slice(0, 95),
          title && text.startsWith(title) ? cleanText(text.slice(title.length)) : text,
          severity,
          safeTrenesUrl(rawHref, TRENES_URLS.mods)
        );
      });
  };

  // Primary + alternative section containers for rail line modifications
  $(
    'details, .accordion-item, .panel, section[data-linea], .linea-modificaciones, .card'
  ).each((_, el) => {
    const $el = $(el);
    // Skip nested .card already inside a matched details/accordion container
    if ($el.parents('details, .accordion-item, .panel').length > 0) return;

    const summary = cleanText(
      $el
        .find('summary, .accordion-header, .accordion-button, .panel-heading, .panel-title, .card-header, h2, h3, h4')
        .first()
        .text()
    );
    const lineKey = normalizeRailLineKey(summary);
    if (!isKnownRailLineKey(lineKey)) return;

    matchedLines.add(lineKey);
    extractAlertsFromContainer($el, lineKey, summary);
  });

  // Fallback for heading + sibling panel layouts (e.g. <h3>Línea Mitre</h3><div class="..."><div class="alert">...)
  if (matchedLines.size < 2) {
    $('h2, h3, h4, button.accordion-button').each((_, headingEl) => {
      const headingText = cleanText($(headingEl).text());
      const lineKey = normalizeRailLineKey(headingText);
      if (!isKnownRailLineKey(lineKey) || matchedLines.has(lineKey)) return;
      const siblingBlock = $(headingEl).nextUntil('h2, h3, h4');
      if (siblingBlock.length === 0) return;
      matchedLines.add(lineKey);
      const wrapper = $('<div></div>').append(siblingBlock.clone());
      extractAlertsFromContainer(wrapper, lineKey, headingText);
    });
  }

  const normDocText = normalizeKey(cleanText($('body').text()));
  const hasServicePageSignals =
    matchedLines.size >= 2 ||
    (normDocText.includes('trenes argentinos') &&
      (normDocText.includes('modificaciones en el servicio') ||
        $('details').length > 0 ||
        $('.alert').length > 0));

  if (!hasServicePageSignals) {
    return {
      ok: false,
      items: [],
      matchedLineSections: matchedLines.size,
      error:
        'Estructura HTML inesperada en modificaciones de Trenes Argentinos (sin bloques de líneas ferroviarias)',
    };
  }

  return {
    ok: true,
    items,
    matchedLineSections: matchedLines.size,
  };
}

export function parseTrenesHomeHtml(html: string): {
  ok: boolean;
  items: RawModAlert[];
  error?: string;
} {
  if (looksLikeSoftErrorHtml(html)) {
    return {
      ok: false,
      items: [],
      error: 'Página inválida o de error HTTP 200 en novedades de Trenes',
    };
  }

  const $ = load(html);
  const items: RawModAlert[] = [];

  const candidateSelectors = [
    'a[href*="/noticias/"]',
    'article a[href]',
    '.views-row a[href]',
    '.card a[href]',
    '.novedad a[href]',
  ];

  const seenHrefs = new Set<string>();
  for (const selector of candidateSelectors) {
    $(selector).each((_, el) => {
      const rawHref = $(el).attr('href');
      if (!rawHref || rawHref.startsWith('#')) return;
      const href = safeTrenesUrl(rawHref, TRENES_URLS.home);
      if (!href.includes('/noticias/') && selector !== 'a[href*="/noticias/"]') {
        return;
      }
      if (seenHrefs.has(href)) return;

      const $container = $(el).closest('article, .card, .views-row, .novedad');
      const linkText = cleanText($(el).text());
      const containerText =
        $container.length > 0 ? cleanText($container.text()) : linkText;
      const combinedText = containerText.length > linkText.length ? containerText : linkText;

      const lineMatch = combinedText.match(
        /l[ií]nea\s+(mitre|roca|sarmiento|san\s+mart[ií]n|belgrano\s+norte|belgrano\s+sur)/i
      );
      if (!lineMatch) return;

      seenHrefs.add(href);
      const lineKey = normalizeKey(lineMatch[1]);
      const dateMatch = combinedText.match(
        /\d{1,2}\s+de\s+[a-záéíóú]+\s+de\s+\d{4}/i
      );
      const timeAttr = $container.find('time').first().attr('datetime') || '';
      const isoFromAttr =
        timeAttr && !Number.isNaN(Date.parse(timeAttr))
          ? new Date(Date.parse(timeAttr)).toISOString()
          : null;
      const publishedLabel = dateMatch
        ? dateMatch[0]
        : cleanText($container.find('time, .date, .fecha').first().text()) ||
          'Publicado en Trenes Argentinos';
      const isoDate = dateMatch ? parseSpanishLongDate(dateMatch[0]) : isoFromAttr;

      const heading = cleanText(
        $(el).find('h3, h4, h5, strong').first().text() ||
          $container.find('h2, h3, h4, h5, .card-title').first().text()
      );
      const withoutDate = dateMatch
        ? cleanText(combinedText.replace(dateMatch[0], ''))
        : combinedText;
      const title =
        heading && heading.length > 10
          ? heading
          : (linkText.length > 10 ? linkText : withoutDate).slice(0, 120);
      const description =
        withoutDate.length > title.length + 10
          ? cleanText(withoutDate.replace(title, '')).slice(0, 260)
          : withoutDate;

      if (!items.some((i) => i.sourceUrl === href && i.title === title)) {
        items.push({
          lineKey,
          lineLabel: `Línea ${lineMatch[1]}`,
          title,
          description,
          severity: classifyTrenesSeverity(`${title} ${description}`),
          publishedAt: isoDate,
          publishedLabel,
          freshness: computeFreshness(isoDate),
          sourceUrl: href,
          isHomeNews: true,
        });
      }
    });
  }

  const normBody = normalizeKey(cleanText($('body').text()));
  const hasPortalStructure =
    normBody.includes('trenes argentinos') ||
    $('a[href*="/transporte/trenes-argentinos"]').length > 0 ||
    $('a[href*="/noticias/"]').length > 0;

  if (!hasPortalStructure) {
    return {
      ok: false,
      items: [],
      error: 'Estructura HTML inesperada en portada de Trenes Argentinos',
    };
  }

  return { ok: true, items };
}

export function parseTrenesBranchHtml(
  html: string,
  branch: RailBranchDefinition,
  checkedAt = new Date().toISOString()
): BranchPageData {
  if (looksLikeSoftErrorHtml(html)) {
    return {
      alerts: [],
      horariosUrl: null,
      tarifasUrl: null,
      scheduleSummary: null,
      lastCheckedAt: checkedAt,
      ok: false,
      error: `Página inválida o error HTTP 200 en ramal ${branch.branchName}`,
    };
  }

  const $ = load(html);
  const alerts: BranchPageData['alerts'] = [];
  const seenAlerts = new Set<string>();

  $('.alert, [role="alert"], .callout, .aviso, .mensaje-servicio').each(
    (_, el) => {
      const cls = normalizeKey($(el).attr('class') || '');
      const title = cleanText(
        $(el).find('h5, h4, h3, .h5, .alert-heading, strong').first().text()
      );
      const fullText = cleanText($(el).text());
      const desc =
        title && fullText.startsWith(title)
          ? cleanText(fullText.slice(title.length))
          : cleanText($(el).find('p').text()) || fullText;
      if (!title && !desc) return;

      const dedupKey = normalizeKey(`${title} ${desc}`).slice(0, 120);
      if (seenAlerts.has(dedupKey)) return;
      seenAlerts.add(dedupKey);

      const rawHref = $(el).find('a').first().attr('href');
      const severity = classifyTrenesSeverity(`${title} ${desc}`, cls);

      alerts.push({
        title: title || `Aviso en ${branch.branchName}`,
        description: desc || title,
        severity,
        sourceUrl: safeTrenesUrl(rawHref, branch.officialUrl),
      });
    }
  );

  let horariosUrl: string | null = null;
  let tarifasUrl: string | null = null;
  $('a[href*=".pdf"], a[href*="horario"], a[href*="tarifa"], a').each((_, el) => {
    const txt = normalizeKey($(el).text());
    const href = $(el).attr('href') || '';
    if (
      href.includes('.pdf') ||
      href.startsWith('blank:#') ||
      href.includes('horario') ||
      href.includes('tarifa')
    ) {
      const cleanUrl = safeTrenesUrl(href, branch.officialUrl);
      if (!horariosUrl && txt.includes('horario') && !txt.includes('especial')) {
        horariosUrl = cleanUrl;
      } else if (!tarifasUrl && txt.includes('tarifa')) {
        tarifasUrl = cleanUrl;
      }
    }
  });

  // Extract first/last train table summary when the official page publishes HTML tables
  const tableSummaries: string[] = [];
  $('table')
    .slice(0, 2)
    .each((_, tbl) => {
      const heading = cleanText(
        $(tbl).prevAll('h2, h3, h4, p').first().text()
      );
      const rows: string[] = [];
      const rowEls = $(tbl).find('tbody tr').length > 0 ? $(tbl).find('tbody tr') : $(tbl).find('tr').slice(1);
      rowEls.each((rIdx, tr) => {
        if (rIdx >= 4) return;
        const cells = $(tr)
          .find('td, th')
          .map((__, c) => cleanText($(c).text()))
          .get()
          .filter(Boolean);
        if (cells.length >= 2) {
          rows.push(cells.join(' · '));
        }
      });
      if (rows.length > 0) {
        tableSummaries.push(
          `${heading ? `${heading}: ` : ''}${rows.join(' / ')}`
        );
      }
    });

  const normBody = normalizeKey(cleanText(`${$('title').text()} ${$('main, article, body').first().text()}`));
  const mentionsStationOrLine =
    normBody.includes(branch.lineKey) ||
    normBody.includes('trenes argentinos') ||
    branch.stations.slice(0, 5).some((st) => normBody.includes(normalizeKey(st)));
  const hasOperationalStructure =
    alerts.length > 0 ||
    tableSummaries.length > 0 ||
    horariosUrl !== null ||
    tarifasUrl !== null ||
    (mentionsStationOrLine && (normBody.includes('horario') || normBody.includes('estacion') || normBody.includes('recorrido')));

  if (!hasOperationalStructure) {
    return {
      alerts: [],
      horariosUrl: null,
      tarifasUrl: null,
      scheduleSummary: null,
      lastCheckedAt: checkedAt,
      ok: false,
      error: `Estructura HTML inesperada en página del ramal ${branch.branchName}`,
    };
  }

  return {
    alerts,
    horariosUrl,
    tarifasUrl,
    scheduleSummary:
      tableSummaries.length > 0 ? tableSummaries.join(' | ') : null,
    lastCheckedAt: checkedAt,
    ok: true,
  };
}

async function loadTrenesModsAndHome(force = false): Promise<{
  items: RawModAlert[];
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  status: 'ok' | 'degraded' | 'unavailable';
  modsPageOk: boolean;
  homePageOk: boolean;
  note: string;
}> {
  const now = Date.now();
  if (!force && modsCache && now - modsCache.fetchedAtMs < CACHE_TTL.modsMs) {
    return modsCache;
  }

  const checkedAt = new Date().toISOString();
  const [modsSettled, homeSettled] = await Promise.allSettled([
    fetchAllowed(TRENES_URLS.mods, 8000).then((r) => r.text()),
    fetchAllowed(TRENES_URLS.home, 8000).then((r) => r.text()),
  ]);

  const items: RawModAlert[] = [];
  let modsOk = false;
  let homeOk = false;
  const errors: string[] = [];

  if (modsSettled.status === 'fulfilled') {
    try {
      const parsedMods = parseTrenesModsHtml(modsSettled.value);
      if (parsedMods.ok) {
        items.push(...parsedMods.items);
        modsOk = true;
      } else {
        errors.push(`modificaciones: ${parsedMods.error ?? 'estructura inesperada'}`);
      }
    } catch (err) {
      errors.push(
        `modificaciones: ${err instanceof Error ? err.message : 'Error de parseo'}`
      );
    }
  } else {
    errors.push(
      `modificaciones: ${
        modsSettled.reason instanceof Error
          ? modsSettled.reason.message
          : 'Error de conexión'
      }`
    );
  }

  if (homeSettled.status === 'fulfilled') {
    try {
      const parsedHome = parseTrenesHomeHtml(homeSettled.value);
      if (parsedHome.ok) {
        for (const item of parsedHome.items) {
          if (!items.some((i) => i.sourceUrl === item.sourceUrl && i.title === item.title)) {
            items.push(item);
          }
        }
        homeOk = true;
      } else {
        errors.push(`novedades: ${parsedHome.error ?? 'estructura inesperada'}`);
      }
    } catch (err) {
      errors.push(
        `novedades: ${err instanceof Error ? err.message : 'Error de parseo'}`
      );
    }
  } else {
    errors.push(
      `novedades: ${
        homeSettled.reason instanceof Error
          ? homeSettled.reason.message
          : 'Error de conexión'
      }`
    );
  }

  if (modsOk || homeOk) {
    const partialNote =
      errors.length > 0 ? ` Consulta parcial (${errors.join('; ')}).` : '';
    const modsStatus: 'ok' | 'degraded' = modsOk && homeOk ? 'ok' : 'degraded';
    modsCache = {
      items,
      fetchedAtMs: now,
      lastCheckedAt: checkedAt,
      lastSuccessAt: checkedAt,
      status: modsStatus,
      modsPageOk: modsOk,
      homePageOk: homeOk,
      note: `Modificaciones de servicio y comunicados por ramal consultados en argentina.gob.ar (caché 10 min).${partialNote}`,
    };
    return modsCache;
  }

  return {
    items: modsCache?.items ?? [],
    lastCheckedAt: checkedAt,
    lastSuccessAt: modsCache?.lastSuccessAt ?? null,
    status: 'unavailable',
    modsPageOk: false,
    homePageOk: false,
    note: `No se pudo consultar Trenes Argentinos (${errors.join('; ') || 'Error de conexión'}).`,
  };
}

async function loadBranchPage(
  branch: RailBranchDefinition,
  force = false
): Promise<BranchPageData> {
  const now = Date.now();
  const cached = branchPageCache.get(branch.id);
  if (!force && cached && now - cached.fetchedAtMs < CACHE_TTL.branchPageMs) {
    return cached.data;
  }

  const checkedAt = new Date().toISOString();
  try {
    const res = await fetchAllowed(branch.officialUrl, 8000);
    const html = await res.text();
    const data = parseTrenesBranchHtml(html, branch, checkedAt);
    if (data.ok) {
      branchPageCache.set(branch.id, { data, fetchedAtMs: now });
    }
    return data;
  } catch (err) {
    return {
      alerts: [],
      horariosUrl: null,
      tarifasUrl: null,
      scheduleSummary: null,
      lastCheckedAt: checkedAt,
      ok: false,
      error: err instanceof Error ? err.message : 'Error de conexión',
    };
  }
}

const SHARED_HUB_STATIONS = new Set([
  'plaza constitucion',
  'constitucion',
  'hipolito yrigoyen',
  'dario santillan y maximiliano kosteki',
  'avellaneda',
  'gerli',
  'lanus',
  'remedios de escalada',
  'banfield',
  'lomas de zamora',
  'temperley',
  'alejandro korn',
  'ezeiza',
  'canuelas',
  'bosques',
  'haedo',
  'retiro',
  'victoria',
  'villa ballester',
  'maipu',
  'once',
  'moreno',
  'merlo',
  'gonzalez catan',
  'dr. a. saenz',
  'tapiales',
]);

function classifyModAlertToBranches(
  alert: RawModAlert,
  allLineBranches: RailBranchDefinition[]
): RailBranchDefinition[] {
  const combined = normalizeKey(`${alert.title} ${alert.description}`);
  const keywordMatched: RailBranchDefinition[] = [];

  for (const branch of allLineBranches) {
    if (branch.modKeywords.some((kw) => combined.includes(kw))) {
      keywordMatched.push(branch);
    }
  }

  // When explicit branch keywords matched (e.g. "Temperley - Haedo", "Cañuelas - Lobos", "A. Korn"),
  // do NOT broaden to unrelated branches just because of a shared hub word.
  if (keywordMatched.length > 0) {
    return keywordMatched;
  }

  const stationMatched: RailBranchDefinition[] = [];
  for (const branch of allLineBranches) {
    const stationHit = branch.stations.some((st) => {
      const s = normalizeKey(st);
      if (s.length < 5 || SHARED_HUB_STATIONS.has(s)) return false;
      return combined.includes(s);
    });
    if (stationHit) {
      stationMatched.push(branch);
    }
  }

  return stationMatched;
}

export async function queryTrenesForLocation(
  location: ResolvedLocation,
  applicableRailLines: string[],
  force = false
): Promise<TrenesQueryResult> {
  let stations: RailStation[] = [];
  try {
    stations = await loadOfficialRailStations(force);
  } catch (err) {
    console.warn('[trenes] Fallo cargando padrón de estaciones:', err);
    stations = railStationsCache?.data ?? [];
  }

  const applicableLineKeys = new Set(
    applicableRailLines.map((l) => normalizeKey(l))
  );

  const { primaryBranches, extensionBranches, nearbyStations } =
    resolveBranchesForLocation(location, applicableLineKeys, stations);

  const activeBranches = [...primaryBranches, ...extensionBranches];
  const activeBranchIds = new Set(activeBranches.map((b) => b.id));

  const [modsSettled, branchPagesSettled] = await Promise.allSettled([
    loadTrenesModsAndHome(force),
    Promise.allSettled(
      activeBranches.map(async (b) => ({
        branch: b,
        page: await loadBranchPage(b, force),
      }))
    ),
  ]);

  const fallbackCheckedAt = new Date().toISOString();
  const modsResult =
    modsSettled.status === 'fulfilled'
      ? modsSettled.value
      : {
          items: [],
          lastCheckedAt: fallbackCheckedAt,
          lastSuccessAt: modsCache?.lastSuccessAt ?? null,
          status: 'unavailable' as const,
          modsPageOk: false,
          homePageOk: false,
          note: 'No se pudo consultar modificaciones de servicio de Trenes Argentinos.',
        };

  const branchPagePairs: Array<{ branch: RailBranchDefinition; page: BranchPageData }> =
    branchPagesSettled.status === 'fulfilled'
      ? branchPagesSettled.value.map((settled, idx) =>
          settled.status === 'fulfilled'
            ? settled.value
            : {
                branch: activeBranches[idx],
                page: {
                  alerts: [],
                  horariosUrl: null,
                  tarifasUrl: null,
                  scheduleSummary: null,
                  lastCheckedAt: fallbackCheckedAt,
                  ok: false,
                },
              }
        )
      : activeBranches.map((branch) => ({
          branch,
          page: {
            alerts: [],
            horariosUrl: null,
            tarifasUrl: null,
            scheduleSummary: null,
            lastCheckedAt: fallbackCheckedAt,
            ok: false,
          },
        }));

  const branchPageById = new Map(
    branchPagePairs.map((p) => [p.branch.id, p.page])
  );

  const nearestStation = nearbyStations[0]?.station ?? null;
  const publications: CivicPublication[] = [];
  const branchesWithDisruption = new Set<string>();
  const emittedAlertKeys = new Set<string>();

  // 1. Add branch-specific alerts directly from each active branch's official page
  for (const branch of activeBranches) {
    const isPrimary = primaryBranches.some((pb) => pb.id === branch.id);
    const page = branchPageById.get(branch.id);
    if (!page) continue;

    const branchStationsSet = new Set(branch.stations.map((s) => normalizeKey(s)));
    const branchNearest =
      nearbyStations.find(
        ({ station }) =>
          inferLineMatchesStation(station, branch) &&
          branch.stations.some((bSt) =>
            stationMatchesBranchName(station.name, bSt)
          )
      )?.station ?? nearestStation;

    for (const al of page.alerts) {
      const normKey = normalizeKey(`${al.title} ${al.description}`);
      if (emittedAlertKeys.has(normKey)) continue;
      emittedAlertKeys.add(normKey);

      if (al.severity === 'urgente' || al.severity === 'precaucion') {
        branchesWithDisruption.add(branch.id);
      }

      const mentionedStations = branch.stations.filter((st) =>
        normKey.includes(normalizeKey(st))
      );
      const matchedCatalogStations = stations
        .filter(
          (s) =>
            branchStationsSet.has(normalizeKey(s.name)) &&
            mentionedStations.some((ms) => stationMatchesBranchName(s.name, ms))
        )
        .sort(
          (a, b) =>
            haversineKm(location.coordinates, a.coordinates) -
            haversineKm(location.coordinates, b.coordinates)
        );
      const stationFromCatalog = matchedCatalogStations[0] ?? branchNearest;

      const isUrgentOrWarn =
        al.severity === 'urgente' || al.severity === 'precaucion';

      publications.push({
        id: `tren-branch-${branch.id}-${Buffer.from(al.title)
          .toString('base64url')
          .slice(0, 8)}`,
        title: `${branch.lineLabel} (${branch.branchName}): ${al.title}`,
        description: `${al.description}${
          isPrimary
            ? ` Afecta al servicio que pasa por ${location.localidadName}.`
            : ` Extensión directa de tu ramal en ${location.localidadName}.`
        }`,
        category: 'transporte',
        severity: al.severity,
        verificationTier: 'official',
        geographicScope: isPrimary ? 'local_specific' : 'corridor_regional',
        locationLabel: isPrimary && branchNearest
          ? `Estación ${branchNearest.name} · ${branch.branchName}`
          : `${branch.lineLabel} · ${branch.branchName}`,
        coordinates: isUrgentOrWarn
          ? stationFromCatalog?.coordinates
          : branchNearest?.coordinates,
        coordinateSource:
          (isUrgentOrWarn ? stationFromCatalog : branchNearest)?.sourceName,
        publishedAt: null,
        publishedLabel: 'Aviso oficial vigente en página del ramal',
        lastCheckedAt: page.lastCheckedAt,
        freshness: 'vigente',
        validityLabel: 'Estado operativo oficial por ramal',
        sourceId: 'trenes-argentinos',
        sourceName: `Trenes Argentinos · ${branch.branchName}`,
        sourceUrl: al.sourceUrl || branch.officialUrl,
      });
    }
  }

  // 2. Filter modificaciones-en-el-servicio-y-novedades STRICTLY to matched active branches
  for (const rawAlert of modsResult.items) {
    if (!applicableLineKeys.has(rawAlert.lineKey)) continue;

    const lineBranches = RAIL_BRANCHES.filter(
      (b) => b.lineKey === rawAlert.lineKey
    );
    const taggedBranches = classifyModAlertToBranches(rawAlert, lineBranches);

    // If the alert identifies specific branches (e.g. Cañuelas-Lobos or Temperley-Haedo)
    // and NONE of them are in activeBranches, strictly skip it!
    if (taggedBranches.length > 0) {
      const relevantBranches = taggedBranches.filter((b) =>
        activeBranchIds.has(b.id)
      );
      if (relevantBranches.length === 0) continue;

      const normTitle = normalizeKey(rawAlert.title);
      const normDesc = normalizeKey(rawAlert.description);
      const alreadyEmitted = Array.from(emittedAlertKeys).some(
        (k) =>
          (normDesc.length > 15 && k.includes(normDesc.slice(0, 30))) ||
          (normTitle.length > 12 && k.includes(normTitle))
      );
      if (alreadyEmitted) {
        for (const rb of relevantBranches) {
          if (rawAlert.severity === 'urgente' || rawAlert.severity === 'precaucion') {
            branchesWithDisruption.add(rb.id);
          }
        }
        continue;
      }

      emittedAlertKeys.add(`${normTitle} ${normDesc}`);
      for (const rb of relevantBranches) {
        if (rawAlert.severity === 'urgente' || rawAlert.severity === 'precaucion') {
          branchesWithDisruption.add(rb.id);
        }
      }

      const touchesPrimary = relevantBranches.some((rb) =>
        primaryBranches.some((pb) => pb.id === rb.id)
      );
      const refBranch = relevantBranches[0];
      const branchNearest =
        nearbyStations.find(
          ({ station }) =>
            inferLineMatchesStation(station, refBranch) &&
            refBranch.stations.some((bSt) =>
              stationMatchesBranchName(station.name, bSt)
            )
        )?.station ?? nearestStation;

      publications.push({
        id: `tren-mod-${refBranch.id}-${Buffer.from(rawAlert.title)
          .toString('base64url')
          .slice(0, 8)}`,
        title: rawAlert.title,
        description: rawAlert.description,
        category: 'transporte',
        severity: rawAlert.severity,
        verificationTier: 'official',
        geographicScope: touchesPrimary ? 'local_specific' : 'corridor_regional',
        locationLabel:
          touchesPrimary && branchNearest
            ? `Estación ${branchNearest.name} · ${refBranch.branchName}`
            : `${rawAlert.lineLabel} · ${relevantBranches
                .map((b) => b.branchName)
                .join(' / ')}`,
        coordinates: touchesPrimary ? branchNearest?.coordinates : undefined,
        coordinateSource: touchesPrimary ? branchNearest?.sourceName : undefined,
        publishedAt: rawAlert.publishedAt,
        publishedLabel: rawAlert.publishedLabel,
        lastCheckedAt: modsResult.lastCheckedAt,
        freshness: rawAlert.freshness,
        validityLabel: rawAlert.isHomeNews
          ? 'Comunicado oficial'
          : 'Vigente según modificaciones en el servicio',
        sourceId: 'trenes-argentinos',
        sourceName: rawAlert.isHomeNews
          ? 'Trenes Argentinos · Novedades oficiales'
          : 'Trenes Argentinos · Modificaciones en el servicio',
        sourceUrl: rawAlert.sourceUrl,
      });
    } else if (rawAlert.isHomeNews) {
      // General line-wide news item without specific ramal tokens (keep as corridor_regional)
      publications.push({
        id: `tren-news-${rawAlert.lineKey.replace(/\s+/g, '-')}-${Buffer.from(
          rawAlert.title
        )
          .toString('base64url')
          .slice(0, 8)}`,
        title: rawAlert.title,
        description: rawAlert.description,
        category: 'transporte',
        severity: rawAlert.severity,
        verificationTier: 'official',
        geographicScope: 'corridor_regional',
        locationLabel: `${rawAlert.lineLabel} · Cobertura ${location.partidoName}`,
        publishedAt: rawAlert.publishedAt,
        publishedLabel: rawAlert.publishedLabel,
        lastCheckedAt: modsResult.lastCheckedAt,
        freshness: rawAlert.freshness,
        validityLabel: 'Comunicado oficial',
        sourceId: 'trenes-argentinos',
        sourceName: 'Trenes Argentinos · Novedades oficiales',
        sourceUrl: rawAlert.sourceUrl,
      });
    }
  }

  // 3. Emit normal service / official route & schedule card per active branch
  //    ONLY when live operational data for the branch or modificaciones page was verified!
  //    - If the branch has NO disruption today -> severity: 'resuelto' ("servicio normal hoy")
  //    - If the branch has an active alert -> severity: 'informativo' ("recorrido y horarios oficiales") so alerts stay above
  for (const branch of activeBranches) {
    const isPrimary = primaryBranches.some((pb) => pb.id === branch.id);
    const page = branchPageById.get(branch.id);
    const hasDisruption = branchesWithDisruption.has(branch.id);
    const operationalVerified = modsResult.modsPageOk || Boolean(page?.ok);
    if (!operationalVerified && !hasDisruption) {
      continue;
    }

    const branchNearest =
      nearbyStations.find(
        ({ station }) =>
          inferLineMatchesStation(station, branch) &&
          branch.stations.some((bSt) =>
            stationMatchesBranchName(station.name, bSt)
          )
      )?.station ?? null;

    const uniqueDisplayStations = branch.stations.filter(
      (s, i, arr) =>
        !(s === 'Avellaneda' && arr[i - 1]?.includes('Kosteki')) &&
        !(s === 'Brandsen' && arr[i - 1] === 'Cnel. Brandsen') &&
        !(s === 'Tablada' && arr[i - 1] === 'La Tablada') &&
        !(s === 'Las Heras' && arr[i - 1] === 'General Las Heras') &&
        !(s === 'Laferrere' && arr[i - 1] === 'Gregorio de Laferrere') &&
        !(s === 'Sáenz' && arr[i - 1] === 'Dr. A. Sáenz') &&
        !(s === 'Buenos Aires' && arr[i - 2] === 'Dr. A. Sáenz')
    );

    const routeText = `Recorrido oficial: ${uniqueDisplayStations.join(' → ')}.`;
    const scheduleParts: string[] = [];
    if (page?.scheduleSummary) {
      scheduleParts.push(page.scheduleSummary);
    }
    if (page?.horariosUrl) {
      scheduleParts.push('Grilla oficial de horarios vigente publicada en argentina.gob.ar.');
    }

    const extensionNote = isPrimary
      ? ''
      : ` Extensión directa del servicio que pasa por ${location.localidadName}.`;

    publications.push({
      id: `tren-estado-${branch.id}`,
      title: hasDisruption
        ? `${branch.lineLabel} · ${branch.branchName}: recorrido y horarios oficiales`
        : `${branch.lineLabel} · ${branch.branchName}: servicio normal hoy`,
      description: [
        hasDisruption
          ? `Consultá el recorrido completo y los horarios vigentes del ramal en argentina.gob.ar mientras rigen los avisos operativos informados arriba.${extensionNote}`
          : `Sin demoras ni interrupciones activas reportadas hoy en el portal oficial de Trenes Argentinos para este ramal.${extensionNote}`,
        routeText,
        ...scheduleParts,
      ]
        .filter(Boolean)
        .join(' '),
      category: 'transporte',
      severity: hasDisruption ? 'informativo' : 'resuelto',
      verificationTier: 'official',
      geographicScope: isPrimary ? 'local_specific' : 'corridor_regional',
      locationLabel:
        isPrimary && branchNearest
          ? `Estación ${branchNearest.name} · ${branch.branchName}`
          : `${branch.lineLabel} · ${branch.branchName}`,
      coordinates: isPrimary ? branchNearest?.coordinates : undefined,
      coordinateSource: isPrimary ? branchNearest?.sourceName : undefined,
      publishedAt: null,
      publishedLabel: 'Estado y cronograma vigente en argentina.gob.ar',
      lastCheckedAt: page?.lastCheckedAt ?? modsResult.lastCheckedAt,
      freshness: 'vigente',
      validityLabel: hasDisruption
        ? 'Recorrido y horarios oficiales del ramal'
        : 'Servicio normal informado hoy',
      sourceId: 'trenes-argentinos',
      sourceName: `Trenes Argentinos · ${branch.branchName}`,
      sourceUrl: page?.horariosUrl ?? branch.officialUrl,
    });
  }

  // 4. Verified nearby train stations as DirectoryPlace entries for Map & Directory
  const places: DirectoryPlace[] = nearbyStations.map(({ station, distKm }) => {
    const matchedBranch = activeBranches.find(
      (b) =>
        inferLineMatchesStation(station, b) &&
        b.stations.some((bSt) => stationMatchesBranchName(station.name, bSt))
    );
    const lineDisplay = matchedBranch?.lineLabel ?? (station.line ? `Línea ${station.line}` : 'Ferrocarril');
    const ramalDisplay = matchedBranch?.branchName ?? station.ramalHint ?? 'Red Ferroviaria';

    return {
      id: station.id,
      name: station.name.toLowerCase().startsWith('estacion')
        ? `${station.name} (${lineDisplay})`
        : `Estación ${station.name} (${lineDisplay})`,
      category: 'transporte',
      subcategory: `Trenes Argentinos · ${ramalDisplay}`,
      description: `${lineDisplay} · ${ramalDisplay}. A ~${distKm.toFixed(
        1
      )} km del centro de ${location.localidadName}.`,
      addressLabel: `${station.localidad ?? location.localidadName} / ${
        station.partido ?? location.partidoName
      }`,
      localidadName: station.localidad ?? location.localidadName,
      partidoName: station.partido ?? location.partidoName,
      coordinates: station.coordinates,
      verificationTier: 'official',
      sourceName: station.sourceName,
      sourceUrl: matchedBranch?.officialUrl ?? TRENES_URLS.home,
      verifiedAt: 'Estación ferroviaria oficial',
      lastCheckedAt: modsResult.lastCheckedAt,
    };
  });

  const matchedBranches = activeBranches.map((b) => b.branchName);
  const onlyBelgranoNorte =
    applicableLineKeys.size === 1 && applicableLineKeys.has('belgrano norte');
  const anyBranchPageOk = branchPagePairs.some((p) => p.page.ok);
  const allBranchPagesOk =
    branchPagePairs.length === 0 || branchPagePairs.every((p) => p.page.ok);
  const branchErrors = branchPagePairs
    .filter((p) => !p.page.ok && p.page.error)
    .map((p) => `${p.branch.branchName}: ${p.page.error}`);

  const anyOperationalOk =
    modsResult.modsPageOk || modsResult.homePageOk || anyBranchPageOk;
  const allOperationalOk =
    modsResult.modsPageOk && modsResult.homePageOk && allBranchPagesOk;

  const status: SourceHealthStatus = onlyBelgranoNorte
    ? 'reference_only'
    : !anyOperationalOk
    ? 'unavailable'
    : allOperationalOk
    ? 'ok'
    : 'degraded';

  const method: SourceIntegrationMethod = onlyBelgranoNorte
    ? 'official_reference'
    : 'live_scrape';

  const missingParts: string[] = [];
  if (!modsResult.modsPageOk) missingParts.push('modificaciones generales');
  if (!modsResult.homePageOk) missingParts.push('novedades ferroviarias');
  if (branchErrors.length > 0) {
    missingParts.push(`ramales (${branchErrors.slice(0, 2).join('; ')})`);
  }

  const note = onlyBelgranoNorte
    ? `Línea Belgrano Norte opera bajo concesión de Ferrovías (sin feed operativo en argentina.gob.ar/trenes-argentinos); ${places.length} estaciones oficiales cargadas.`
    : status === 'unavailable'
    ? `${modsResult.note}${branchErrors.length > 0 ? ` Ramales sin respuesta válida (${branchErrors.slice(0, 2).join('; ')}).` : ''}`
    : status === 'degraded'
    ? `Verificación ferroviaria parcial${
        matchedBranches.length > 0 ? ` (${matchedBranches.join('; ')})` : ''
      }: sin respuesta válida en ${
        missingParts.join(', ') || 'parte del portal oficial'
      }. ${places.length} estaciones geolocalizadas.`
    : matchedBranches.length > 0
    ? `Filtrado oficial por estación y ramal (${matchedBranches.join('; ')}). ${places.length} estaciones geolocalizadas.`
    : `Línea(s) ${applicableRailLines.join(', ')} en ${location.partidoName}: sin estación dentro del radio inmediato de ${location.localidadName}.`;

  const firstBranchSuccessAt =
    branchPagePairs.find((p) => p.page.ok)?.page.lastCheckedAt ?? null;

  return {
    status,
    method,
    cacheTtlMinutes: 10,
    lastCheckedAt: modsResult.lastCheckedAt,
    lastSuccessAt: modsResult.lastSuccessAt ?? firstBranchSuccessAt,
    publications,
    places,
    matchedBranches,
    note,
    sourceUrl: primaryBranches[0]?.officialUrl ?? TRENES_URLS.mods,
  };
}
