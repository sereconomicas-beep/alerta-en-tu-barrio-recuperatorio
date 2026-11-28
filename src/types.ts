export type NavSection =
  | 'inicio'
  | 'alertas'
  | 'mapa'
  | 'comercios'
  | 'noticias'
  | 'tu-barrio';

export type PublicationCategory =
  | 'clima'
  | 'transporte'
  | 'cortes'
  | 'servicios'
  | 'noticias'
  | 'comercios'
  | 'eventos'
  | 'salud'
  | 'seguridad';

export type WeatherWarningLevel = 'verde' | 'amarillo' | 'naranja' | 'rojo';

export interface WeatherAlertMeta {
  phenomenonType: string;
  warningLevel: WeatherWarningLevel;
  affectedZones: string[];
  issuedAt: string | null;
  validFrom: string | null;
  validUntil: string | null;
  issuingAgency: string;
  instructions?: string;
  officialUrl: string;
}

export type AlertSeverity = 'urgente' | 'precaucion' | 'resuelto' | 'informativo';

export type VerificationTier = 'official' | 'manual_verified' | 'community_report';

export type GeographicScope =
  | 'local_specific'
  | 'corridor_regional'
  | 'jurisdiction_general'
  | 'general_national';

export type FreshnessStatus = 'vigente' | 'reciente' | 'anterior';

export type SourceIntegrationMethod =
  | 'live_api'
  | 'live_scrape'
  | 'official_reference';

export type SourceHealthStatus =
  | 'ok'
  | 'degraded'
  | 'unavailable'
  | 'reference_only';

export type SourceJurisdictionGroup = 'nacion' | 'pba' | 'caba' | 'municipal' | 'medios';

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface SubZonePreset {
  id: string;
  name: string;
  shortName: string;
  referenceLabel: string;
  description: string;
  center: Coordinates;
}

export interface ResolvedLocation {
  id: string;
  provinceId: string;
  provinceName: string;
  partidoId?: string;
  partidoName: string;
  municipioId?: string;
  municipioName?: string;
  localidadCensalId?: string;
  localidadName: string;
  barrioLabel?: string;
  coordinates: Coordinates;
  source: 'manual' | 'gps' | 'pilot';
}

export interface StreetOption {
  id: string;
  nombre: string;
  categoria: string;
  alturaInicio?: number;
  alturaFin?: number;
}

export interface SavedNeighborhoodZone {
  id: string;
  label: string;
  location: ResolvedLocation;
  createdAt: string;
}

export type ElectricDistributor = 'edenor' | 'edesur';

export interface JurisdictionContext {
  isBuenosAiresProvince: boolean;
  isCaba: boolean;
  isAmba: boolean;
  electricDistributor: ElectricDistributor | null;
  hasSubteCoverage: boolean;
  hasTrenesAmbaCoverage: boolean;
  hasMunicipalLiveScraper: boolean;
  applicableRailLines: string[];
  applicableSubteLines: string[];
  connectingSubteLines: string[];
  availableSubZones: SubZonePreset[];
}

export interface CivicPublication {
  id: string;
  title: string;
  description: string;
  category: PublicationCategory;
  severity: AlertSeverity;
  verificationTier: VerificationTier;
  geographicScope: GeographicScope;
  locationLabel: string;
  coordinates?: Coordinates;
  coordinateSource?: string;
  publishedAt: string | null;
  publishedLabel: string;
  lastCheckedAt: string;
  sourceUpdatedAt?: string | null;
  expiresAt?: string | null;
  freshness: FreshnessStatus;
  validityLabel?: string;
  sourceId: string;
  sourceName: string;
  sourceAgency?: string;
  sourceUrl: string;
  imageUrl?: string;
  geographicCoverage?: string;
  weatherAlert?: WeatherAlertMeta;
}

export type DirectoryCategory =
  | 'hospital'
  | 'centro_salud'
  | 'farmacia'
  | 'educacion'
  | 'cultura'
  | 'seguridad'
  | 'transporte'
  | 'organismo'
  | 'espacio_verde'
  | 'comercio';

export type DirectoryPlaceKind =
  | 'pharmacy_branch'
  | 'pickup_point'
  | 'service_place';

export interface DirectoryPlace {
  id: string;
  name: string;
  category: DirectoryCategory;
  placeKind?: DirectoryPlaceKind;
  subcategory?: string;
  brand?: string;
  description: string;
  addressLabel: string;
  localidadName: string;
  partidoName: string;
  phone?: string;
  website?: string;
  hoursLabel?: string;
  coordinates?: Coordinates;
  verificationTier: VerificationTier;
  sourceId?: string;
  sourceName: string;
  sourceAgency?: string;
  sourceUrl: string;
  geographicCoverage?: string;
  verifiedAt: string;
  lastCheckedAt: string;
}

export interface InstitutionalLocationProfile {
  title: string;
  summary: string;
  jurisdictionLine: string;
  populationLabel: string | null;
  territorialLimits: string[];
  contacts: {
    agency: string;
    phone?: string;
    address?: string;
    url: string;
  }[];
  sourceName: string;
  sourceUrl: string;
  lastCheckedAt: string;
  status: SourceHealthStatus;
}

export interface JurisdictionSource {
  id: string;
  name: string;
  agency: string;
  jurisdictionGroup?: SourceJurisdictionGroup;
  serviceType: string;
  categories?: string[];
  coveredJurisdictions: string[];
  url: string;
  method: SourceIntegrationMethod;
  status: SourceHealthStatus;
  accessRequirements?: string;
  updateFrequency?: string;
  datasetUpdatedAt?: string | null;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  itemCount: number;
  cached: boolean;
  cacheTtlMinutes: number;
  note: string;
}

export interface OfficialSourceCatalogEntry {
  id: string;
  name: string;
  agency: string;
  jurisdictionGroup: SourceJurisdictionGroup;
  url: string;
  serviceType: string;
  categories: string[];
  geographicCoverage: string;
  accessRequirements: string;
  updateFrequency: string;
  license: string;
  datasetUpdatedAt?: string | null;
  status: SourceHealthStatus;
  lastCheckedAt: string;
  lastSuccessAt: string | null;
  applicableToCurrentLocation: boolean;
  note: string;
}

export interface MapLayerDefinition {
  id: string;
  name: string;
  provider: 'IDEBA' | 'GeoARBA' | 'IGN';
  kind: 'wms';
  wmsUrl: string;
  wmsLayers: string;
  attribution: string;
  jurisdictionScope: 'pba' | 'nacion';
  category: string;
  description: string;
  sourceUrl: string;
  status: 'ok' | 'unavailable';
}

export interface CivicFeedResponse {
  location: ResolvedLocation;
  jurisdiction: JurisdictionContext;
  publications: CivicPublication[];
  places: DirectoryPlace[];
  institutionalProfile: InstitutionalLocationProfile | null;
  sources: JurisdictionSource[];
  sourceRegistry: OfficialSourceCatalogEntry[];
  mapLayers: MapLayerDefinition[];
  generatedAt: string;
}

export interface UserPreferences {
  primaryLocation: ResolvedLocation | null;
  previousLocation: ResolvedLocation | null;
  savedZones: SavedNeighborhoodZone[];
  activeZoneId: string | null;
  enabledCategories: PublicationCategory[];
  includeGeneralJurisdictionNews: boolean;
  favoritePublicationIds: string[];
  favoritePlaceIds: string[];
}

export interface MapFocusTarget {
  kind: 'publication' | 'place';
  id: string;
}

export interface ProvinceOption {
  id: string;
  nombre: string;
}

export interface PartidoOption {
  id: string;
  nombre: string;
  centroide?: Coordinates;
}
// --- Arquitectura Agéntica: Guía y Auditor Cívico ---

export interface AgentToolTrace {
  tool:
    | 'audit_source_coverage'
    | 'query_operational_alerts'
    | 'search_nearby_places'
    | 'query_local_news'
    | 'check_service_boundaries';
  label: string;
  itemsEvaluated: number;
  sourcesConsulted: string[];
}

export interface AgentNavigationAction {
  targetSection: NavSection;
  label: string;
  severityFilter?: AlertSeverity;
  focusTarget?: MapFocusTarget;
}

export interface AgentSourceCitation {
  sourceId: string;
  sourceName: string;
  status: SourceHealthStatus;
  url: string;
}

export interface AgentQueryRequest {
  question: string;
  location: ResolvedLocation;
}

export interface AgentQueryResponse {
  answer: string;
  limitationsNote: string | null;
  navigation: AgentNavigationAction;
  secondaryNavigation?: AgentNavigationAction;
  citations: AgentSourceCitation[];
  toolTraces: AgentToolTrace[];
  executionMode: 'gemini_grounded' | 'deterministic_rules';
  generatedAt: string;
}
