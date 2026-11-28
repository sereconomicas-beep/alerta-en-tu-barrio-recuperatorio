import {
  Bookmark,
  Calendar,
  Clock,
  CloudLightning,
  ExternalLink,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAppLocation } from '../context/AppLocationContext';
import {
  ALL_PUBLICATION_CATEGORIES,
  CATEGORY_LABELS,
  comparePublicationsByPriority,
  formatLocationSubtitle,
  formatSourceShortLabel,
  GEOGRAPHIC_SCOPE_LABELS,
  SEVERITY_LABELS,
  summarizeScopedSourceHealth,
  VERIFICATION_LABELS,
} from '../data/locationCatalog';
import { formatCheckedAt } from '../services/civicFeedService';
import {
  AlertSeverity,
  GeographicScope,
  NavSection,
  PublicationCategory,
  VerificationTier,
} from '../types';
import {
  formatArgentinaDateTime,
  formatWeatherValidityWindow,
  isPublicationExpired,
  WEATHER_LEVEL_VISUALS,
} from '../utils/weatherFormatting';
import { AlertCard } from './AlertCard';
import { SourceHealthNotice } from './SourceHealthNotice';
import { SourcesStatusBar } from './SourcesStatusBar';

interface AlertasViewProps {
  initialSeverityFilter: AlertSeverity | 'all';
  onClearInitialSeverity: () => void;
  onShowOnMap: (id: string) => void;
  onNavigate: (section: NavSection) => void;
}

const SEVERITIES: AlertSeverity[] = ['urgente', 'precaucion', 'resuelto', 'informativo'];
const SCOPES: GeographicScope[] = [
  'local_specific',
  'corridor_regional',
  'jurisdiction_general',
];
const VERIFICATION_TIERS: VerificationTier[] = [
  'official',
  'manual_verified',
  'community_report',
];

export function AlertasView({
  initialSeverityFilter,
  onClearInitialSeverity,
  onShowOnMap,
  onNavigate,
}: AlertasViewProps) {
  const {
    effectiveLocation,
    feed,
    isLoading,
    isRefreshing,
    errorMessage,
    prefs,
    refreshFeed,
    toggleFavoritePublication,
  } = useAppLocation();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSeverity, setSelectedSeverity] = useState<AlertSeverity | 'all'>(
    initialSeverityFilter
  );
  const [selectedScope, setSelectedScope] = useState<GeographicScope | 'all'>('all');
  const [selectedCategory, setSelectedCategory] = useState<PublicationCategory | 'all'>(
    'all'
  );
  const [selectedTier, setSelectedTier] = useState<VerificationTier | 'all'>('all');
  const [includeOutdated, setIncludeOutdated] = useState(false);

  // Sync if user disables the currently filtered category in Tu Barrio
  useEffect(() => {
    if (
      selectedCategory !== 'all' &&
      !prefs.enabledCategories.includes(selectedCategory)
    ) {
      setSelectedCategory('all');
    }
  }, [prefs.enabledCategories, selectedCategory]);

  // Reset search when switching to a different city
  useEffect(() => {
    setSearchQuery('');
  }, [effectiveLocation?.id]);

  const handleSeveritySelect = (value: AlertSeverity | 'all') => {
    setSelectedSeverity(value);
    if (initialSeverityFilter !== 'all') {
      onClearInitialSeverity();
    }
  };

  const allPublications = feed?.publications ?? [];
  const nonExpiredPublications = useMemo(
    () => allPublications.filter((pub) => !isPublicationExpired(pub)),
    [allPublications]
  );

  const smnSource = useMemo(
    () => (feed?.sources ?? []).find((s) => s.id === 'smn-wmo-alertas') ?? null,
    [feed?.sources]
  );

  const weatherPublications = useMemo(
    () =>
      nonExpiredPublications
        .filter((pub) => pub.category === 'clima' || Boolean(pub.weatherAlert))
        .sort(comparePublicationsByPriority),
    [nonExpiredPublications]
  );

  const includeWeatherInMainGrid =
    selectedCategory === 'clima' ||
    selectedSeverity !== 'all' ||
    searchQuery.trim().length > 0;

  const categoryVisiblePublications = useMemo(
    () =>
      nonExpiredPublications.filter(
        (pub) =>
          (includeWeatherInMainGrid || pub.category !== 'clima') &&
          prefs.enabledCategories.includes(pub.category) &&
          ((pub.category !== 'noticias' && pub.category !== 'eventos') ||
            pub.severity === 'urgente' ||
            pub.severity === 'precaucion')
      ),
    [nonExpiredPublications, includeWeatherInMainGrid, prefs.enabledCategories]
  );

  const filteredPublications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return categoryVisiblePublications
      .filter((pub) => {
        if (!includeOutdated && pub.freshness === 'anterior') {
          return false;
        }
        if (selectedSeverity !== 'all' && pub.severity !== selectedSeverity) {
          return false;
        }
        if (selectedScope !== 'all' && pub.geographicScope !== selectedScope) {
          return false;
        }
        if (selectedCategory !== 'all' && pub.category !== selectedCategory) {
          return false;
        }
        if (selectedTier !== 'all' && pub.verificationTier !== selectedTier) {
          return false;
        }
        if (!q) return true;
        return (
          pub.title.toLowerCase().includes(q) ||
          pub.description.toLowerCase().includes(q) ||
          pub.locationLabel.toLowerCase().includes(q) ||
          pub.sourceName.toLowerCase().includes(q)
        );
      })
      .sort(comparePublicationsByPriority);
  }, [
    categoryVisiblePublications,
    includeOutdated,
    searchQuery,
    selectedSeverity,
    selectedScope,
    selectedCategory,
    selectedTier,
  ]);

  const activeCategoryButtons = useMemo(
    () =>
      ALL_PUBLICATION_CATEGORIES.filter(
        (cat) =>
          cat !== 'noticias' &&
          cat !== 'eventos' &&
          prefs.enabledCategories.includes(cat)
      ),
    [prefs.enabledCategories]
  );

  const alertHealth = useMemo(
    () => summarizeScopedSourceHealth(feed?.sources, 'alerts'),
    [feed?.sources]
  );

  if (!effectiveLocation) return null;

  const resetFilters = () => {
    setSearchQuery('');
    handleSeveritySelect('all');
    setSelectedScope('all');
    setSelectedCategory('all');
    setSelectedTier('all');
    setIncludeOutdated(false);
  };

  const hasActiveFilters =
    searchQuery.length > 0 ||
    selectedSeverity !== 'all' ||
    selectedScope !== 'all' ||
    selectedCategory !== 'all' ||
    selectedTier !== 'all' ||
    includeOutdated;

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>{formatLocationSubtitle(effectiveLocation)}</span>
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Alertas
          </h1>
        </div>

        <button
          type="button"
          onClick={refreshFeed}
          disabled={isLoading || isRefreshing}
          aria-label="Actualizar alertas"
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isRefreshing ? 'Actualizando...' : 'Actualizar'}</span>
        </button>
      </header>

      {errorMessage && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50/70 px-4 py-3 text-xs font-medium text-orange-900">
          No se pudieron actualizar las alertas: {errorMessage}
        </div>
      )}

      {/* Compact collapsible 5-state Sources Status Bar */}
      <SourcesStatusBar
        sources={feed?.sources ?? []}
        generatedAt={feed?.generatedAt ?? null}
        isLoading={isLoading}
        isRefreshing={isRefreshing}
        errorMessage={errorMessage}
        onRefresh={refreshFeed}
        defaultExpanded={false}
      />

      {/* Dedicated Official SMN Meteorological Alerts Section */}
      <section
        aria-label="Alertas meteorológicas oficiales"
        className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-5"
      >
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <CloudLightning className="h-4 w-4 text-slate-600" aria-hidden="true" />
            <h2 className="font-display text-base font-semibold text-slate-900 sm:text-lg">
              Alertas meteorológicas oficiales (SMN)
            </h2>
          </div>
          <span className="text-[11px] font-medium text-slate-500">
            Sistema de Alerta Temprana (CAP) · Distinto del pronóstico extendido
          </span>
        </div>

        {isLoading ? (
          <div className="h-24 animate-pulse rounded-xl bg-slate-100" />
        ) : weatherPublications.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2">
            {weatherPublications.map((pub) => {
              const meta = pub.weatherAlert;
              const level = meta?.warningLevel ?? 'amarillo';
              const visual = WEATHER_LEVEL_VISUALS[level];
              const isFav = prefs.favoritePublicationIds.includes(pub.id);

              return (
                <article
                  key={pub.id}
                  className={`flex flex-col justify-between rounded-xl border p-4 ${visual.accentBorderClass} ${visual.surfaceClass}`}
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className={`font-bold ${visual.textClass}`}>
                        {visual.shortLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
                        <ShieldCheck
                          className="h-3.5 w-3.5 text-emerald-700"
                          aria-hidden="true"
                        />
                        <span>{meta?.issuingAgency ?? pub.sourceAgency ?? 'SMN'}</span>
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold leading-snug text-slate-900 sm:text-base text-balance">
                      {pub.title}
                    </h3>

                    <p className="text-xs leading-relaxed text-slate-700 sm:text-sm">
                      {pub.description}
                    </p>

                    {meta?.instructions && (
                      <p className="rounded-lg bg-white/80 px-3 py-2 text-xs leading-relaxed text-slate-700">
                        <strong className="font-semibold text-slate-900">
                          Recomendación oficial:{' '}
                        </strong>
                        {meta.instructions}
                      </p>
                    )}
                  </div>

                  <div className="mt-3 space-y-1.5 border-t border-slate-900/10 pt-2.5 text-xs text-slate-600">
                    <p>
                      <strong className="font-semibold text-slate-800">Fenómeno:</strong>{' '}
                      {meta?.phenomenonType ?? 'Alerta meteorológica'}
                      {' · '}
                      <strong className="font-semibold text-slate-800">Zonas:</strong>{' '}
                      {meta?.affectedZones?.length
                        ? meta.affectedZones.join(', ')
                        : pub.locationLabel}
                    </p>

                    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        <span>
                          Emisión:{' '}
                          {meta?.issuedAt
                            ? formatArgentinaDateTime(meta.issuedAt)
                            : pub.publishedLabel}
                        </span>
                      </span>
                      <span aria-hidden="true" className="text-slate-300">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                        <span>
                          {formatWeatherValidityWindow(
                            meta?.validFrom ?? pub.publishedAt,
                            meta?.validUntil ?? pub.expiresAt
                          )}
                        </span>
                      </span>
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <a
                        href={meta?.officialUrl ?? pub.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-slate-800 underline underline-offset-4 hover:text-slate-950"
                      >
                        <span>Boletín oficial SMN</span>
                        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] tabular-nums text-slate-500">
                          Consultado: {formatCheckedAt(pub.lastCheckedAt)}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleFavoritePublication(pub.id)}
                          aria-pressed={isFav}
                          className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                            isFav
                              ? 'bg-slate-900 text-white'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <Bookmark
                            className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`}
                            aria-hidden="true"
                          />
                          <span>{isFav ? 'Guardada' : 'Guardar'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-[#F6F7F9] px-4 py-3 text-xs text-slate-600">
            {smnSource && smnSource.status !== 'ok' ? (
              <span>
                No se pudo verificar el boletín de alertas del Servicio Meteorológico Nacional para{' '}
                {effectiveLocation.localidadName} ({smnSource.note}).
              </span>
            ) : (
              <span>
                Sin alertas meteorológicas oficiales activas para{' '}
                {effectiveLocation.localidadName} en esta consulta.
              </span>
            )}
          </div>
        )}
      </section>

      {/* Compact Search & Horizontal Scrollable Filters */}
      <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Buscar en ${effectiveLocation.localidadName}: cortes, trenes, servicios...`}
              aria-label="Buscar alertas"
              className="h-10 w-full rounded-xl border border-slate-200 bg-[#F6F7F9] pl-9 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIncludeOutdated((prev) => !prev)}
            aria-pressed={includeOutdated}
            className={`inline-flex h-10 items-center justify-center rounded-xl border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              includeOutdated
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {includeOutdated ? 'Mostrando anteriores (>14d)' : 'Solo vigentes'}
          </button>
        </div>

        <div
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5 md:flex-wrap"
          role="group"
          aria-label="Filtrar por estado"
        >
          <button
            type="button"
            onClick={() => handleSeveritySelect('all')}
            className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedSeverity === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            }`}
          >
            Todos los estados
          </button>
          {SEVERITIES.map((sev) => {
            const active = selectedSeverity === sev;
            const activeClass =
              sev === 'urgente'
                ? 'bg-red-600 text-white'
                : sev === 'precaucion'
                ? 'bg-orange-600 text-white'
                : sev === 'resuelto'
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-900 text-white';

            return (
              <button
                key={sev}
                type="button"
                onClick={() => handleSeveritySelect(sev)}
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? activeClass
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {SEVERITY_LABELS[sev]}
              </button>
            );
          })}
        </div>

        <div
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 pt-2.5 md:flex-wrap"
          role="group"
          aria-label="Filtrar por alcance"
        >
          <button
            type="button"
            onClick={() => setSelectedScope('all')}
            className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedScope === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            }`}
          >
            Todo alcance
          </button>
          {SCOPES.map((sc) => (
            <button
              key={sc}
              type="button"
              onClick={() => setSelectedScope(sc)}
              className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedScope === sc
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {GEOGRAPHIC_SCOPE_LABELS[sc]}
            </button>
          ))}
        </div>

        <div
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 pt-2.5 md:flex-wrap"
          role="group"
          aria-label="Filtrar por categoría activa"
        >
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedCategory === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            }`}
          >
            Categorías activas ({activeCategoryButtons.length})
          </button>
          {activeCategoryButtons.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === cat
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {CATEGORY_LABELS[cat]}
            </button>
          ))}
        </div>

        <div
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 pt-2.5 md:flex-wrap"
          role="group"
          aria-label="Filtrar por verificación"
        >
          <button
            type="button"
            onClick={() => setSelectedTier('all')}
            className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              selectedTier === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            }`}
          >
            Todo origen
          </button>
          {VERIFICATION_TIERS.map((tier) => (
            <button
              key={tier}
              type="button"
              onClick={() => setSelectedTier(tier)}
              className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedTier === tier
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {VERIFICATION_LABELS[tier]}
            </button>
          ))}
        </div>
      </div>

      {!errorMessage && !isLoading && alertHealth.hasIssues && (
        <SourceHealthNotice summary={alertHealth} scope="alerts" />
      )}

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span className="tabular-nums">
          Mostrando {filteredPublications.length} de {categoryVisiblePublications.length}{' '}
          publicaciones disponibles
        </span>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="font-medium text-slate-700 underline underline-offset-4 hover:text-slate-900"
          >
            Limpiar filtros
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="grid gap-3.5 md:grid-cols-2">
          {[0, 1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-48 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-5"
            />
          ))}
        </div>
      ) : filteredPublications.length > 0 ? (
        <div className="grid gap-3.5 md:grid-cols-2">
          {filteredPublications.map((pub) => (
            <AlertCard
              key={pub.id}
              publication={pub}
              isFavorite={prefs.favoritePublicationIds.includes(pub.id)}
              onToggleFavorite={toggleFavoritePublication}
              onShowOnMap={pub.coordinates ? onShowOnMap : undefined}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-10">
          {(() => {
            const unverifiedZero =
              !hasActiveFilters &&
              categoryVisiblePublications.length === 0 &&
              (alertHealth.hasUnavailable || !feed || Boolean(errorMessage));
            const partialZero =
              !hasActiveFilters &&
              categoryVisiblePublications.length === 0 &&
              alertHealth.hasDegraded &&
              !alertHealth.hasUnavailable;

            let title = `No hay alertas para los filtros actuales en ${effectiveLocation.localidadName}`;
            let detail = 'Probá ampliar los filtros o activar más categorías en Tu Barrio.';

            if (prefs.enabledCategories.length === 0) {
              title = 'Todas las categorías están desactivadas en Tu Barrio';
              detail =
                'Activá al menos una categoría en Tu Barrio para volver a ver información.';
            } else if (errorMessage || !feed) {
              title = `No se pudo verificar el estado de las alertas en ${effectiveLocation.localidadName}`;
              detail =
                'No pudimos completar la consulta al servicio. Reintentá en unos instantes.';
            } else if (unverifiedZero) {
              const failedNames = alertHealth.unavailableSources
                .map((s) => formatSourceShortLabel(s))
                .join(', ');
              title = `No se pudo verificar el estado de las alertas en ${effectiveLocation.localidadName}`;
              detail = failedNames
                ? `Falló la consulta a ${failedNames}. No es posible confirmar si existen cortes o alteraciones activas.`
                : 'Las fuentes de alertas no respondieron en esta consulta.';
            } else if (partialZero) {
              const partialNames = alertHealth.degradedSources
                .map((s) => formatSourceShortLabel(s))
                .join(', ');
              title = `Verificación parcial de alertas en ${effectiveLocation.localidadName}`;
              detail = `Algunas fuentes respondieron de forma incompleta (${partialNames}).`;
            } else if (!hasActiveFilters && alertHealth.allLiveVerifiedOk) {
              title = `Sin alertas confirmadas en ${effectiveLocation.localidadName}`;
              detail = `Las fuentes consultadas en vivo no registran cortes ni alteraciones activas para ${effectiveLocation.partidoName} en este momento.`;
            } else if (!hasActiveFilters && alertHealth.onlyReferenceSources) {
              title = `Sin alertas en vivo disponibles para ${effectiveLocation.localidadName}`;
              detail = `Esta jurisdicción cuenta únicamente con canales oficiales de referencia sin feed de alertas en tiempo real.`;
            } else if (hasActiveFilters && alertHealth.hasIssues) {
              detail = `Probá ampliar los filtros. Además, no se pudo completar la consulta en ${alertHealth.affectedSources
                .map((s) => formatSourceShortLabel(s))
                .join(', ')}.`;
            }

            return (
              <>
                <p className="text-base font-semibold text-slate-900">{title}</p>
                <p className="mt-1 text-sm text-slate-600">{detail}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {(unverifiedZero || partialZero || Boolean(errorMessage)) && (
                    <button
                      type="button"
                      onClick={refreshFeed}
                      disabled={isLoading || isRefreshing}
                      className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {isRefreshing ? 'Consultando...' : 'Reintentar consulta'}
                    </button>
                  )}
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Restablecer filtros
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('tu-barrio')}
                    className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Configurar categorías en Tu Barrio
                  </button>
                </div>
              </>
            );
          })()}
        </div>
      )}
    </div>
  );
}
