import { MapPin, RefreshCw, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAppLocation } from '../context/AppLocationContext';
import {
  formatLocationSubtitle,
  formatSourceShortLabel,
  GEOGRAPHIC_SCOPE_LABELS,
  summarizeScopedSourceHealth,
} from '../data/locationCatalog';
import { GeographicScope, NavSection } from '../types';
import { isPublicationExpired } from '../utils/weatherFormatting';
import { AlertCard } from './AlertCard';
import { SourceHealthNotice } from './SourceHealthNotice';

interface NoticiasViewProps {
  onShowOnMap: (id: string) => void;
  onNavigate: (section: NavSection) => void;
}

type NewsTypeFilter = 'all' | 'noticias' | 'eventos';
const SCOPES: GeographicScope[] = [
  'local_specific',
  'jurisdiction_general',
  'general_national',
];

const MEDIA_FILTERS = [
  { id: 'all', label: 'Todos los medios' },
  { id: 'oficiales', label: 'Fuentes oficiales' },
  { id: 'media-infobae', label: 'Infobae' },
  { id: 'media-tn', label: 'TN' },
  { id: 'media-c5n', label: 'C5N' },
  { id: 'media-lanacion', label: 'La Nación' },
  { id: 'media-clarin', label: 'Clarín' },
] as const;

export function NoticiasView({ onShowOnMap, onNavigate }: NoticiasViewProps) {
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
  const [typeFilter, setTypeFilter] = useState<NewsTypeFilter>('all');
  const [selectedScope, setSelectedScope] = useState<GeographicScope | 'all'>('all');
  const [selectedSource, setSelectedSource] = useState<string>('all');
  const [includeOutdated, setIncludeOutdated] = useState(false);

  useEffect(() => {
    setSearchQuery('');
    setTypeFilter('all');
    setSelectedScope('all');
    setSelectedSource('all');
  }, [effectiveLocation?.id]);

  const allPublications = feed?.publications ?? [];

  const newsAndEvents = useMemo(
    () =>
      allPublications.filter(
        (pub) =>
          !isPublicationExpired(pub) &&
          (pub.category === 'noticias' || pub.category === 'eventos') &&
          prefs.enabledCategories.includes(pub.category) &&
          (prefs.includeGeneralJurisdictionNews ||
            pub.geographicScope !== 'jurisdiction_general')
      ),
    [allPublications, prefs.enabledCategories, prefs.includeGeneralJurisdictionNews]
  );

  const countsByScope = useMemo(() => {
    const map = new Map<GeographicScope, number>();
    for (const pub of newsAndEvents) {
      if (!includeOutdated && pub.freshness === 'anterior') continue;
      map.set(pub.geographicScope, (map.get(pub.geographicScope) ?? 0) + 1);
    }
    return map;
  }, [newsAndEvents, includeOutdated]);

  const countsBySource = useMemo(() => {
    const map = new Map<string, number>();
    for (const pub of newsAndEvents) {
      if (!includeOutdated && pub.freshness === 'anterior') continue;
      const key = pub.sourceId.startsWith('media-') ? pub.sourceId : 'oficiales';
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [newsAndEvents, includeOutdated]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return newsAndEvents.filter((pub) => {
      if (!includeOutdated && pub.freshness === 'anterior') {
        return false;
      }
      if (typeFilter !== 'all' && pub.category !== typeFilter) {
        return false;
      }
      if (selectedScope !== 'all' && pub.geographicScope !== selectedScope) {
        return false;
      }
      if (selectedSource !== 'all') {
        if (selectedSource === 'oficiales') {
          if (pub.sourceId.startsWith('media-')) return false;
        } else if (pub.sourceId !== selectedSource) {
          return false;
        }
      }
      if (!q) return true;
      return (
        pub.title.toLowerCase().includes(q) ||
        pub.description.toLowerCase().includes(q) ||
        pub.locationLabel.toLowerCase().includes(q) ||
        pub.sourceName.toLowerCase().includes(q)
      );
    });
  }, [
    newsAndEvents,
    includeOutdated,
    typeFilter,
    selectedScope,
    selectedSource,
    searchQuery,
  ]);

  const newsHealth = useMemo(
    () => summarizeScopedSourceHealth(feed?.sources, 'news'),
    [feed?.sources]
  );

  if (!effectiveLocation) return null;

  const resetFilters = () => {
    setSearchQuery('');
    setTypeFilter('all');
    setSelectedScope('all');
    setSelectedSource('all');
    setIncludeOutdated(false);
  };

  const hasActiveFilters =
    searchQuery.length > 0 ||
    typeFilter !== 'all' ||
    selectedScope !== 'all' ||
    selectedSource !== 'all' ||
    includeOutdated;

  const showNoticias = prefs.enabledCategories.includes('noticias');
  const showEventos = prefs.enabledCategories.includes('eventos');

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>{formatLocationSubtitle(effectiveLocation)}</span>
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Noticias
          </h1>
        </div>

        <button
          type="button"
          onClick={refreshFeed}
          disabled={isLoading || isRefreshing}
          aria-label="Actualizar noticias"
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
          No se pudieron actualizar las noticias: {errorMessage}
        </div>
      )}

      {/* Search & Filters */}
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
              placeholder={`Buscar en ${effectiveLocation.localidadName}, medio o titular...`}
              aria-label="Buscar noticias"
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
            {includeOutdated ? 'Con anteriores (>14d)' : 'Solo vigentes'}
          </button>
        </div>

        {/* Geographic & Type Filters: Mi localidad · Mi municipio · General */}
        <div
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5 md:flex-wrap"
          role="group"
          aria-label="Filtrar por alcance geográfico y tipo"
        >
          <button
            type="button"
            onClick={() => {
              setTypeFilter('all');
              setSelectedScope('all');
            }}
            className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              typeFilter === 'all' && selectedScope === 'all'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
            }`}
          >
            Todas
          </button>

          {SCOPES.map((sc) => {
            const count = countsByScope.get(sc) ?? 0;
            return (
              <button
                key={sc}
                type="button"
                onClick={() =>
                  setSelectedScope((prev) => (prev === sc ? 'all' : sc))
                }
                className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  selectedScope === sc
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {GEOGRAPHIC_SCOPE_LABELS[sc]} ({count})
              </button>
            );
          })}

          {showNoticias && showEventos && (
            <button
              type="button"
              onClick={() =>
                setTypeFilter((prev) => (prev === 'eventos' ? 'all' : 'eventos'))
              }
              className={`h-8 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                typeFilter === 'eventos'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              Eventos
            </button>
          )}
        </div>

        {/* Media Outlet & Official Source Filter */}
        <div className="border-t border-slate-100 pt-2">
          <div
            className="no-scrollbar flex items-center gap-1.5 overflow-x-auto md:flex-wrap"
            role="group"
            aria-label="Filtrar por medio o fuente"
          >
            {MEDIA_FILTERS.map((m) => {
              const count =
                m.id === 'all'
                  ? newsAndEvents.length
                  : (countsBySource.get(m.id) ?? 0);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedSource(m.id)}
                  className={`h-7 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    selectedSource === m.id
                      ? 'bg-slate-800 text-white'
                      : count === 0 && m.id !== 'all'
                      ? 'bg-slate-50 text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                  }`}
                >
                  {m.label}
                  {m.id !== 'all' ? ` (${count})` : ''}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {!errorMessage && !isLoading && newsHealth.hasIssues && (
        <SourceHealthNotice summary={newsHealth} scope="news" />
      )}

      <div className="flex items-center justify-between text-xs text-slate-500">
        <span className="tabular-nums">
          {filteredItems.length}{' '}
          {filteredItems.length === 1 ? 'publicación' : 'publicaciones'}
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
              className="h-44 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-5"
            />
          ))}
        </div>
      ) : filteredItems.length > 0 ? (
        <div className="grid gap-3.5 md:grid-cols-2">
          {filteredItems.map((pub) => (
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
            const selectedOutletFailed =
              selectedSource !== 'all' &&
              (selectedSource.startsWith('media-')
                ? newsHealth.unavailableSources.some((s) => s.id === selectedSource)
                : selectedSource === 'oficiales' &&
                  newsHealth.unavailableSources.some(
                    (s) => !s.id.startsWith('media-')
                  ) &&
                  newsHealth.liveOkSources.every((s) => s.id.startsWith('media-')));

            const allNewsFailed =
              newsAndEvents.length === 0 &&
              newsHealth.hasUnavailable &&
              newsHealth.liveOkSources.length === 0 &&
              newsHealth.degradedSources.length === 0;

            let title = `Sin noticias confirmadas para ${effectiveLocation.localidadName}`;
            let detail = `No se encontraron publicaciones recientes para ${effectiveLocation.partidoName} con los filtros actuales.`;

            if (!showNoticias && !showEventos) {
              title = 'Noticias y eventos están desactivados en Tu Barrio';
              detail =
                'Podés volver a activarlos desde la configuración de Tu Barrio.';
            } else if (errorMessage || !feed) {
              title = `No se pudieron consultar las noticias para ${effectiveLocation.localidadName}`;
              detail = 'Reintentá la consulta en unos instantes.';
            } else if (selectedOutletFailed) {
              const label =
                MEDIA_FILTERS.find((m) => m.id === selectedSource)?.label ??
                'la fuente seleccionada';
              title = `No se pudo consultar ${label}`;
              detail =
                'La fuente seleccionada no respondió en esta consulta. Probá ver todos los medios o reintentar.';
            } else if (allNewsFailed) {
              title = 'No se pudieron consultar las fuentes de noticias';
              detail = `Falló la conexión con ${newsHealth.unavailableSources
                .map((s) => formatSourceShortLabel(s))
                .join(', ')}. Reintentá en unos instantes.`;
            } else if (selectedScope === 'local_specific') {
              title = `Sin noticias específicas de ${effectiveLocation.localidadName}`;
              detail = `No se publicaron notas recientes con mención directa de ${effectiveLocation.localidadName}. Probá ver el alcance municipal o general.`;
            }

            return (
              <>
                <p className="text-base font-semibold text-slate-900">{title}</p>
                <p className="mt-1 text-sm text-slate-600">{detail}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {(allNewsFailed || selectedOutletFailed || Boolean(errorMessage)) && (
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
                    Configurar en Tu Barrio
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
