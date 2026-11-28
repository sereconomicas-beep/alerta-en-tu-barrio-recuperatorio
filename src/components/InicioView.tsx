import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  ChevronRight,
  CloudLightning,
  Compass,
  ExternalLink,
  Map as MapIcon,
  MapPin,
  Newspaper,
  RefreshCw,
  RotateCcw,
  Zap,
} from 'lucide-react';
import { useMemo } from 'react';
import { useAppLocation } from '../context/AppLocationContext';
import { NeighborhoodAssistant } from './NeighborhoodAssistant';
import {
  CATEGORY_LABELS,
  comparePublicationsByPriority,
  DIRECTORY_CATEGORY_LABELS,
  formatDistanceLabel,
  formatLocationHeadline,
  formatLocationSubtitle,
  formatSourceShortLabel,
  GEOGRAPHIC_SCOPE_LABELS,
  haversineKm,
  mapPlaceCategoryToPreference,
  summarizeScopedSourceHealth,
} from '../data/locationCatalog';
import { AlertSeverity, DirectoryPlace, GeographicScope, NavSection, AgentNavigationAction} from '../types';
import {
  formatWeatherValidityWindow,
  isPublicationExpired,
  WEATHER_LEVEL_VISUALS,
} from '../utils/weatherFormatting';
import { SourceHealthNotice } from './SourceHealthNotice';
import { StatusIndicator } from './StatusIndicator';

interface InicioViewProps {
  onNavigate: (section: NavSection) => void;
  onOpenLocationPicker: () => void;
  onOpenAlertsWithSeverity: (severity: AlertSeverity) => void;
  onShowPublicationOnMap: (id: string) => void;
  onShowPlaceOnMap: (id: string) => void;
  onAgentNavigate: (action: AgentNavigationAction) => void;
}

export function InicioView({
  onNavigate,
  onOpenLocationPicker,
  onOpenAlertsWithSeverity,
  onShowPublicationOnMap,
  onShowPlaceOnMap,
  onAgentNavigate,}: InicioViewProps) {
  const {
    effectiveLocation,
    isExploringOther,
    prefs,
    feed,
    isLoading,
    isRefreshing,
    errorMessage,
    refreshFeed,
    clearExploredLocation,
    restorePreviousLocation,
  } = useAppLocation();

  const allPublications = feed?.publications ?? [];
  const activePublications = useMemo(
    () =>
      allPublications
        .filter(
          (pub) =>
            !isPublicationExpired(pub) &&
            pub.freshness !== 'anterior' &&
            prefs.enabledCategories.includes(pub.category) &&
            (prefs.includeGeneralJurisdictionNews ||
              pub.geographicScope !== 'jurisdiction_general')
        )
        .sort(comparePublicationsByPriority),
    [allPublications, prefs.enabledCategories, prefs.includeGeneralJurisdictionNews]
  );

  const weatherAlerts = useMemo(
    () =>
      allPublications
        .filter(
          (pub) =>
            !isPublicationExpired(pub) &&
            (pub.category === 'clima' || Boolean(pub.weatherAlert))
        )
        .sort(comparePublicationsByPriority),
    [allPublications]
  );

  const smnSource = useMemo(
    () => (feed?.sources ?? []).find((s) => s.id === 'smn-wmo-alertas') ?? null,
    [feed?.sources]
  );

  // 1-2 most relevant active operational alerts (Urgente -> Precaución -> Resuelto -> Informativo)
  const topAlerts = useMemo(() => {
    const candidates = activePublications
      .filter(
        (pub) =>
          pub.category !== 'clima' &&
          pub.category !== 'noticias' &&
          pub.category !== 'eventos' &&
          (pub.geographicScope === 'local_specific' ||
            pub.geographicScope === 'corridor_regional' ||
            pub.severity === 'urgente' ||
            pub.severity === 'precaucion')
      )
      .sort(comparePublicationsByPriority);
    return candidates.slice(0, 2);
  }, [activePublications]);

  // 1-2 most recent news / events (local -> municipal -> general)
  const topNews = useMemo(() => {
    const alertIds = new Set(topAlerts.map((a) => a.id));
    const candidates = activePublications.filter(
      (pub) =>
        (pub.category === 'noticias' ||
          pub.category === 'eventos' ||
          pub.geographicScope === 'jurisdiction_general' ||
          pub.geographicScope === 'general_national') &&
        !alertIds.has(pub.id)
    );
    const scopeOrder: Record<GeographicScope, number> = {
      local_specific: 0,
      jurisdiction_general: 1,
      corridor_regional: 2,
      general_national: 3,
    };
    candidates.sort((a, b) => {
      const sp = scopeOrder[a.geographicScope] - scopeOrder[b.geographicScope];
      if (sp !== 0) return sp;
      const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
      const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
      return tb - ta;
    });
    return candidates.slice(0, 2);
  }, [activePublications, topAlerts]);

  // Curated 2-3 diverse places closest to the selected coordinates
  const nearbyPlaces = useMemo(() => {
    if (!effectiveLocation) return [] as DirectoryPlace[];
    const enabled = (feed?.places ?? []).filter((p) =>
      prefs.enabledCategories.includes(mapPlaceCategoryToPreference(p.category))
    );
    const sorted = [...enabled].sort((a, b) => {
      const da = a.coordinates
        ? haversineKm(effectiveLocation.coordinates, a.coordinates)
        : 9999;
      const db = b.coordinates
        ? haversineKm(effectiveLocation.coordinates, b.coordinates)
        : 9999;
      return da - db;
    });

    const picked: DirectoryPlace[] = [];
    const seenCategories = new Set<string>();

    // First pass: diversify categories among nearest places
    for (const pl of sorted) {
      if (picked.length >= 3) break;
      const groupKey =
        pl.category === 'hospital' || pl.category === 'centro_salud'
          ? 'salud'
          : pl.category;
      if (!seenCategories.has(groupKey)) {
        seenCategories.add(groupKey);
        picked.push(pl);
      }
    }

    // Second pass: fill up to 3 if fewer than 3 categories exist
    for (const pl of sorted) {
      if (picked.length >= 3) break;
      if (!picked.some((x) => x.id === pl.id)) {
        picked.push(pl);
      }
    }

    return picked;
  }, [feed?.places, prefs.enabledCategories, effectiveLocation]);

  const geolocatedPlacesCount = useMemo(
    () =>
      (feed?.places ?? []).filter(
        (p) =>
          Boolean(p.coordinates) &&
          prefs.enabledCategories.includes(mapPlaceCategoryToPreference(p.category))
      ).length,
    [feed?.places, prefs.enabledCategories]
  );

  const geolocatedAlertsCount = useMemo(
    () => activePublications.filter((p) => Boolean(p.coordinates)).length,
    [activePublications]
  );

  const inicioHealth = useMemo(
    () => summarizeScopedSourceHealth(feed?.sources, 'inicio'),
    [feed?.sources]
  );

  const alertHealth = useMemo(
    () => summarizeScopedSourceHealth(feed?.sources, 'alerts'),
    [feed?.sources]
  );

  const newsHealth = useMemo(
    () => summarizeScopedSourceHealth(feed?.sources, 'news'),
    [feed?.sources]
  );

  const placesHealth = useMemo(
    () => summarizeScopedSourceHealth(feed?.sources, 'places'),
    [feed?.sources]
  );

  if (!effectiveLocation) return null;

  const urgentCount = activePublications.filter((p) => p.severity === 'urgente').length;
  const cautionCount = activePublications.filter(
    (p) => p.severity === 'precaucion'
  ).length;
  const resolvedCount = activePublications.filter(
    (p) => p.severity === 'resuelto'
  ).length;
  const infoCount = activePublications.filter(
    (p) => p.severity === 'informativo'
  ).length;

  return (
    <div className="space-y-6">
      <aside
        className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
        aria-label="Qué ofrece Alerta en tu Barrio"
      >
        <div className="flex items-start gap-2.5">
          <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-xs font-semibold text-slate-900">
              Información local reunida desde fuentes oficiales
            </p>
            <p className="text-xs leading-relaxed text-slate-600">
              Reunimos avisos, servicios y lugares aplicables a tu ubicación, mostrando quién publica cada dato y cuándo se consultó. No recibimos denuncias ni gestionamos reclamos: para emergencias, utilizá los canales oficiales correspondientes.
            </p>
          </div>
        </div>
      </aside>
      {/* Banner when consulting another city without changing primary location */}
      {isExploringOther && prefs.primaryLocation && (
        <div className="flex flex-col gap-2 rounded-2xl border border-slate-300 bg-white px-4 py-3 text-xs text-slate-700 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:flex-row sm:items-center sm:justify-between">
          <span>
            Consultando{' '}
            <strong className="font-semibold text-slate-900">
              {formatLocationHeadline(effectiveLocation)}
            </strong>{' '}
            (principal:{' '}
            <strong className="font-semibold text-slate-900">
              {prefs.primaryLocation.localidadName}
            </strong>
            ).
          </span>
          <button
            type="button"
            onClick={clearExploredLocation}
            className="inline-flex min-h-[36px] items-center gap-1.5 self-start rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap sm:self-auto"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Volver a {prefs.primaryLocation.localidadName}</span>
          </button>
        </div>
      )}

      {/* Clean Location Header + Compact Status Strip */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>{formatLocationSubtitle(effectiveLocation)}</span>
            </p>
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl text-balance">
              {effectiveLocation.barrioLabel || effectiveLocation.localidadName}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            {prefs.previousLocation && !isExploringOther && (
              <button
                type="button"
                onClick={restorePreviousLocation}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-300 hover:text-slate-900 whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                <span>{prefs.previousLocation.localidadName}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onOpenLocationPicker}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-slate-300 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              <Compass className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span>Cambiar ciudad</span>
            </button>
            <button
              type="button"
              onClick={refreshFeed}
              disabled={isLoading || isRefreshing}
              aria-label="Actualizar datos"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Actualizando...' : 'Actualizar'}</span>
            </button>
          </div>
        </div>

        {errorMessage && (
          <div className="rounded-2xl border border-orange-200 bg-orange-50/70 px-4 py-3 text-xs font-medium text-orange-900">
            No se pudo actualizar la información: {errorMessage}
          </div>
        )}

        {!errorMessage && !isLoading && inicioHealth.hasIssues && (
          <SourceHealthNotice summary={inicioHealth} scope="inicio" />
        )}

        <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 sm:grid-cols-4 sm:divide-y-0">
            <button
              type="button"
              onClick={() => onOpenAlertsWithSeverity('urgente')}
              className="flex min-h-[54px] flex-col items-start justify-center gap-0.5 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50/80 sm:px-4"
            >
              <StatusIndicator severity="urgente" />
              <span className="text-xs text-slate-500 tabular-nums">
                <strong className="font-semibold text-slate-900">{urgentCount}</strong>{' '}
                {urgentCount === 1 ? 'aviso' : 'avisos'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenAlertsWithSeverity('precaucion')}
              className="flex min-h-[54px] flex-col items-start justify-center gap-0.5 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50/80 sm:px-4"
            >
              <StatusIndicator severity="precaucion" />
              <span className="text-xs text-slate-500 tabular-nums">
                <strong className="font-semibold text-slate-900">{cautionCount}</strong>{' '}
                {cautionCount === 1 ? 'aviso' : 'avisos'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenAlertsWithSeverity('resuelto')}
              className="flex min-h-[54px] flex-col items-start justify-center gap-0.5 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50/80 sm:px-4"
            >
              <StatusIndicator severity="resuelto" />
              <span className="text-xs text-slate-500 tabular-nums">
                <strong className="font-semibold text-slate-900">{resolvedCount}</strong>{' '}
                {resolvedCount === 1 ? 'normal' : 'normales'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenAlertsWithSeverity('informativo')}
              className="flex min-h-[54px] flex-col items-start justify-center gap-0.5 px-3.5 py-2.5 text-left transition-colors hover:bg-slate-50/80 sm:px-4"
            >
              <StatusIndicator severity="informativo" />
              <span className="text-xs text-slate-500 tabular-nums">
                <strong className="font-semibold text-slate-900">{infoCount}</strong>{' '}
                {infoCount === 1 ? 'novedad' : 'novedades'}
              </span>
            </button>
          </div>
        </div>
      </section>
      <NeighborhoodAssistant
     location={effectiveLocation}
     onExecuteNavigation={(action) => {
       if (onAgentNavigate) {
         onAgentNavigate(action);
       } else if (action.severityFilter) {
         onOpenAlertsWithSeverity(action.severityFilter);
       } else {
         onNavigate(action.targetSection);
       }
     }}
   />

      {/* Bloque Clima: Resumen de alertas meteorológicas oficiales (SMN) */}
      <section aria-label="Resumen de alertas meteorológicas oficiales" className="space-y-2.5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <CloudLightning className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">
              Alertas meteorológicas (SMN)
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('alertas')}
            className="inline-flex min-h-[40px] items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0 sm:text-sm"
          >
            <span>Ver detalle</span>
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>

        {isLoading ? (
          <div className="h-20 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-4" />
        ) : weatherAlerts.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2">
            {weatherAlerts.slice(0, 2).map((pub) => {
              const meta = pub.weatherAlert;
              const visual =
                WEATHER_LEVEL_VISUALS[meta?.warningLevel ?? 'amarillo'];
              return (
                <article
                  key={pub.id}
                  className={`flex flex-col justify-between rounded-2xl border p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] ${visual.accentBorderClass} ${visual.surfaceClass}`}
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className={`font-bold ${visual.textClass}`}>
                        {visual.shortLabel}
                      </span>
                      <span className="text-[11px] font-medium text-slate-600">
                        {meta?.issuingAgency ?? pub.sourceAgency ?? 'SMN'}
                      </span>
                    </div>
                    <h3 className="text-sm font-semibold leading-snug text-slate-900 sm:text-base text-balance">
                      {pub.title}
                    </h3>
                    <p className="text-xs text-slate-700 tabular-nums">
                      {meta?.phenomenonType ?? 'Alerta meteorológica'} ·{' '}
                      {formatWeatherValidityWindow(
                        meta?.validFrom ?? pub.publishedAt,
                        meta?.validUntil ?? pub.expiresAt
                      )}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-900/10 pt-2 text-xs">
                    <a
                      href={meta?.officialUrl ?? pub.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-slate-700 underline underline-offset-4 hover:text-slate-950"
                    >
                      <span>Boletín oficial SMN</span>
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                    <button
                      type="button"
                      onClick={() => onNavigate('alertas')}
                      className="font-semibold text-slate-900 hover:underline underline-offset-4"
                    >
                      Ver alertas meteorológicas
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-xs text-slate-600 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:text-sm">
            <span>
              {smnSource && smnSource.status !== 'ok'
                ? `No se pudo verificar el boletín de alertas del Servicio Meteorológico Nacional para ${effectiveLocation.localidadName}.`
                : `Servicio Meteorológico Nacional · Sin alertas meteorológicas vigentes para ${effectiveLocation.localidadName}.`}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('alertas')}
              className="text-xs font-semibold text-slate-900 hover:underline underline-offset-4 shrink-0"
            >
              Ver sección clima
            </button>
          </div>
        )}
      </section>

      {/* Bloque 1: Alertas importantes (1–2 más relevantes y vigentes) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">
              Alertas importantes
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('alertas')}
            className="inline-flex min-h-[40px] items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0 sm:text-sm"
          >
            <span>Ver todas</span>
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>

        {isLoading ? (
          <div className="grid gap-3 md:grid-cols-2">
            {[0, 1].map((n) => (
              <div
                key={n}
                className="h-36 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-4"
              />
            ))}
          </div>
        ) : topAlerts.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2">
            {topAlerts.map((pub) => (
              <article
                key={pub.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <StatusIndicator severity={pub.severity} />
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-medium text-slate-700">
                      {CATEGORY_LABELS[pub.category]}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="tabular-nums">{pub.publishedLabel}</span>
                  </div>

                  <h3 className="mt-2 text-sm font-semibold leading-snug text-slate-900 sm:text-base text-balance">
                    {pub.title}
                  </h3>

                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 sm:text-sm">
                    {pub.description}
                  </p>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                  <a
                    href={pub.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-950"
                  >
                    <span className="truncate max-w-[200px]">{pub.sourceName}</span>
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </a>

                  {pub.coordinates && (
                    <button
                      type="button"
                      onClick={() => onShowPublicationOnMap(pub.id)}
                      className="inline-flex items-center gap-1 font-medium text-slate-800 hover:text-slate-950"
                    >
                      <MapPin className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      <span>Ver en el mapa</span>
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-sm text-slate-600 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            {!feed || errorMessage ? (
              <span>
                No se pudo verificar si hay alertas activas en {effectiveLocation.localidadName}.
              </span>
            ) : alertHealth.hasUnavailable || alertHealth.hasDegraded ? (
              <span>
                No se pudo completar la verificación de alertas en{' '}
                {effectiveLocation.localidadName} (
                {alertHealth.affectedSources
                  .map((s) => formatSourceShortLabel(s))
                  .join(', ')}
                ).
              </span>
            ) : alertHealth.allLiveVerifiedOk ? (
              <span>
                Sin alertas confirmadas en {effectiveLocation.localidadName}: las fuentes consultadas no registran incidentes activos.
              </span>
            ) : (
              <span>
                Sin feed operativo de alertas en vivo conectado para{' '}
                {effectiveLocation.localidadName}; revisá los canales oficiales de referencia en Alertas.
              </span>
            )}
          </div>
        )}
      </section>

      {/* Bloque 2: Noticias (1–2 más recientes y relevantes) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Newspaper className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">
              Noticias
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('noticias')}
            className="inline-flex min-h-[40px] items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0 sm:text-sm"
          >
            <span>Ver todas</span>
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>

        {isLoading ? (
          <div className="grid gap-3 md:grid-cols-2">
            {[0, 1].map((n) => (
              <div
                key={n}
                className="h-36 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-4"
              />
            ))}
          </div>
        ) : !prefs.includeGeneralJurisdictionNews ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-sm text-slate-500 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            Publicaciones generales ocultas en{' '}
            <button
              type="button"
              onClick={() => onNavigate('tu-barrio')}
              className="font-semibold text-slate-900 underline underline-offset-4"
            >
              Tu Barrio
            </button>
            .
          </div>
        ) : topNews.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2">
            {topNews.map((pub) => (
              <article
                key={pub.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                    <span className="font-semibold text-slate-800">
                      {CATEGORY_LABELS[pub.category]}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-medium text-slate-700">
                      {GEOGRAPHIC_SCOPE_LABELS[pub.geographicScope]}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="tabular-nums">{pub.publishedLabel}</span>
                  </div>

                  <h3 className="mt-2 text-sm font-semibold leading-snug text-slate-900 sm:text-base text-balance">
                    {pub.title}
                  </h3>

                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-600 sm:text-sm">
                    {pub.description}
                  </p>
                </div>

                <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                  <span className="truncate text-slate-500">{pub.sourceName}</span>
                  <a
                    href={pub.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-slate-800 underline underline-offset-4 hover:text-slate-950 whitespace-nowrap shrink-0"
                  >
                    <span>Fuente oficial</span>
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </a>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-sm text-slate-600 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            {!feed || errorMessage ? (
              <span>
                No se pudieron consultar las noticias para {effectiveLocation.partidoName}.
              </span>
            ) : newsHealth.hasUnavailable &&
              newsHealth.liveOkSources.length === 0 &&
              newsHealth.degradedSources.length === 0 ? (
              <span>
                No se pudieron consultar las fuentes de noticias para{' '}
                {effectiveLocation.partidoName}.
              </span>
            ) : newsHealth.hasIssues ? (
              <span>
                Sin noticias recientes en las fuentes que respondieron para{' '}
                {effectiveLocation.partidoName} (
                {newsHealth.affectedSources
                  .map((s) => formatSourceShortLabel(s))
                  .join(', ')}{' '}
                con consulta incompleta).
              </span>
            ) : (
              <span>
                Sin noticias recientes confirmadas para {effectiveLocation.partidoName}.
              </span>
            )}
          </div>
        )}
      </section>

      {/* Bloque 3: Lugares cerca de vos */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">
              Lugares cerca de vos
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('comercios')}
            className="inline-flex min-h-[40px] items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0 sm:text-sm"
          >
            <span>Explorar</span>
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>

        {isLoading ? (
          <div className="grid gap-3 md:grid-cols-3">
            {[0, 1, 2].map((n) => (
              <div
                key={n}
                className="h-36 animate-pulse rounded-2xl border border-slate-200/80 bg-white p-4"
              />
            ))}
          </div>
        ) : nearbyPlaces.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-3">
            {nearbyPlaces.map((place) => {
              const distKm = place.coordinates
                ? haversineKm(effectiveLocation.coordinates, place.coordinates)
                : null;
              return (
                <article
                  key={place.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-slate-800 truncate">
                        {DIRECTORY_CATEGORY_LABELS[place.category]}
                        {place.brand ? ` · ${place.brand}` : ''}
                      </span>
                      {distKm !== null && (
                        <span className="tabular-nums text-slate-500 shrink-0">
                          {formatDistanceLabel(distKm)}
                        </span>
                      )}
                    </div>

                    <h3 className="mt-2 text-sm font-semibold leading-snug text-slate-900 line-clamp-2">
                      {place.name}
                    </h3>

                    <p className="mt-1.5 text-xs text-slate-600 line-clamp-1">
                      {place.addressLabel}
                    </p>

                    {place.hoursLabel && (
                      <p className="mt-1 text-[11px] tabular-nums text-slate-500 line-clamp-1">
                        {place.hoursLabel}
                      </p>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs">
                    <span className="truncate text-[11px] text-slate-400">
                      {place.sourceName}
                    </span>
                    {place.coordinates && (
                      <button
                        type="button"
                        onClick={() => onShowPlaceOnMap(place.id)}
                        className="inline-flex items-center gap-1 font-medium text-slate-800 hover:text-slate-950 whitespace-nowrap shrink-0"
                      >
                        <MapPin className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        <span>Ver en el mapa</span>
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-sm text-slate-600 shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
            {!feed || errorMessage ||
            (placesHealth.hasUnavailable &&
              placesHealth.liveOkSources.length === 0 &&
              placesHealth.degradedSources.length === 0) ? (
              <span>
                No se pudieron consultar los directorios de lugares para{' '}
                {effectiveLocation.localidadName}.
              </span>
            ) : (
              <span>
                Sin lugares disponibles para {effectiveLocation.localidadName}.
              </span>
            )}
          </div>
        )}
      </section>

      {/* Bloque 4: Mapa (acceso visual al mapa interactivo) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <MapIcon className="h-4 w-4 text-slate-500" aria-hidden="true" />
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">
              Mapa
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('mapa')}
            className="inline-flex min-h-[40px] items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-900 whitespace-nowrap shrink-0 sm:text-sm"
          >
            <span>Abrir mapa</span>
            <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('mapa')}
          className="group relative flex w-full flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all hover:border-slate-300 hover:shadow-[0_4px_14px_rgba(15,23,42,0.06)] sm:flex-row sm:items-center"
        >
          {/* Subtle stylized street-grid background */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 h-full w-full text-slate-100"
            viewBox="0 0 600 180"
            preserveAspectRatio="none"
          >
            <path
              d="M0 36 H600 M0 90 H600 M0 144 H600 M90 0 V180 M210 0 V180 M350 0 V180 M480 0 V180"
              stroke="currentColor"
              strokeWidth="1.2"
              fill="none"
            />
            <path
              d="M40 180 L240 0 M330 180 L540 0"
              stroke="currentColor"
              strokeWidth="1.5"
              fill="none"
            />
          </svg>

          <div className="relative z-10 space-y-1">
            <p className="text-sm font-semibold text-slate-900 sm:text-base">
              Explorar {effectiveLocation.localidadName} en el mapa
            </p>
            <p className="text-xs tabular-nums text-slate-600 sm:text-sm">
              {geolocatedPlacesCount} lugares y {geolocatedAlertsCount} avisos geolocalizados
              <span aria-hidden="true" className="mx-1.5 text-slate-300">·</span>
              {effectiveLocation.coordinates.lat.toFixed(4)},{' '}
              {effectiveLocation.coordinates.lng.toFixed(4)}
            </p>
          </div>

          <div className="relative z-10 mt-3 flex items-center gap-2 sm:mt-0">
            <span className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white transition-colors group-hover:bg-slate-800 whitespace-nowrap shrink-0">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ver mapa interactivo</span>
            </span>
          </div>
        </button>
      </section>
    </div>
  );
}
