import {
  Bookmark,
  Check,
  ExternalLink,
  MapPin,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import { useAppLocation } from '../context/AppLocationContext';
import {
  ALL_PUBLICATION_CATEGORIES,
  CATEGORY_LABELS,
  DIRECTORY_CATEGORY_LABELS,
  formatLocationHeadline,
  formatLocationSubtitle,
  GEOGRAPHIC_SCOPE_LABELS,
  getSourceFiveStateLabel,
  isSameLocation,
  VERIFICATION_LABELS,
} from '../data/locationCatalog';
import { formatCheckedAt } from '../services/civicFeedService';
import {
  isPlaceVisibleOnMap,
  isPublicationVisibleOnMap,
} from '../utils/mapSymbology';
import { LocationSelector } from './LocationSelector';
import { SourcesStatusBar } from './SourcesStatusBar';
import { StatusIndicator } from './StatusIndicator';

interface TuBarrioViewProps {
  onShowPublicationOnMap: (id: string) => void;
  onShowPlaceOnMap: (id: string) => void;
}

export function TuBarrioView({
  onShowPublicationOnMap,
  onShowPlaceOnMap,
}: TuBarrioViewProps) {
  const {
    effectiveLocation,
    isExploringOther,
    prefs,
    feed,
    isLoading,
    isRefreshing,
    errorMessage,
    refreshFeed,
    setPrimaryLocation,
    addSavedZone,
    removeSavedZone,
    selectSavedZone,
    promoteZoneToPrimary,
    exploreLocation,
    clearExploredLocation,
    restorePreviousLocation,
    resetLocation,
    toggleCategory,
    restoreCategories,
    toggleIncludeGeneralJurisdictionNews,
    toggleFavoritePublication,
    toggleFavoritePlace,
  } = useAppLocation();

  if (!effectiveLocation) return null;

  const publications = feed?.publications ?? [];
  const places = feed?.places ?? [];
  const sources = feed?.sources ?? [];

  const liveOrUpdatedSources = sources.filter((s) => {
    const label = getSourceFiveStateLabel(s);
    return label === 'Disponible' || label === 'Actualizada';
  });
  const referenceOnlySources = sources.filter(
    (s) => getSourceFiveStateLabel(s) === 'Solo referencia'
  );
  const partialOrDownSources = sources.filter((s) => {
    const label = getSourceFiveStateLabel(s);
    return label === 'Parcial' || label === 'No disponible';
  });

  const savedPublications = publications.filter((p) =>
    prefs.favoritePublicationIds.includes(p.id)
  );
  const savedPlaces = places.filter((pl) =>
    prefs.favoritePlaceIds.includes(pl.id)
  );
  const totalSaved =
    prefs.favoritePublicationIds.length + prefs.favoritePlaceIds.length;

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>{formatLocationSubtitle(effectiveLocation)}</span>
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            Tu Barrio
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {prefs.previousLocation && (
            <button
              type="button"
              onClick={restorePreviousLocation}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-slate-300 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Volver a {prefs.previousLocation.localidadName}</span>
            </button>
          )}
          <button
            type="button"
            onClick={refreshFeed}
            disabled={isLoading || isRefreshing}
            aria-label="Actualizar datos"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'Actualizando...' : 'Actualizar'}</span>
          </button>
        </div>
      </header>

      {errorMessage && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50/70 px-4 py-3 text-xs font-medium text-orange-900">
          No se pudo actualizar la información: {errorMessage}
        </div>
      )}

      {/* Compact collapsible 5-state Sources Status Bar + Coverage Summary */}
      <section className="space-y-3" aria-label="Cobertura oficial de fuentes">
        <SourcesStatusBar
          sources={sources}
          generatedAt={feed?.generatedAt ?? null}
          isLoading={isLoading}
          isRefreshing={isRefreshing}
          errorMessage={errorMessage}
          onRefresh={refreshFeed}
          defaultExpanded={false}
        />

        {!isLoading && sources.length > 0 && (
          <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-xs text-slate-600 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
                <span>Cobertura real en {effectiveLocation.localidadName}</span>
              </p>
              <span className="tabular-nums text-[11px] text-slate-500">
                {liveOrUpdatedSources.length} feeds activos · {referenceOnlySources.length} solo referencia
                {partialOrDownSources.length > 0
                  ? ` · ${partialOrDownSources.length} con respuesta parcial o caída`
                  : ''}
              </span>
            </div>
            <p className="mt-1 leading-relaxed text-slate-500">
              Las zonas guardadas, categorías y favoritos se almacenan únicamente en este navegador sin cuentas ni registro.
            </p>
          </div>
        )}
      </section>

      {/* Bloque 1: Selector interactivo real Provincia -> Municipio -> Localidad -> Barrio */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
              Ubicación
            </h2>
            <p className="text-xs text-slate-500">
              Activa:{' '}
              <strong className="font-semibold text-slate-900">
                {formatLocationHeadline(effectiveLocation)}
              </strong>
              {isExploringOther ? ' (temporal)' : ''}
            </p>
          </div>
          {isExploringOther && prefs.primaryLocation && (
            <button
              type="button"
              onClick={clearExploredLocation}
              className="text-xs font-semibold text-slate-800 underline underline-offset-4 hover:text-slate-950"
            >
              Volver a principal ({prefs.primaryLocation.localidadName})
            </button>
          )}
        </div>

        <LocationSelector
          mode="inline"
          confirmLabel="Aplicar como ubicación principal"
          initialLocation={effectiveLocation}
          previousLocation={prefs.previousLocation}
          onSelectLocation={(loc) => setPrimaryLocation(loc)}
          onExploreLocation={(loc) => exploreLocation(loc)}
          onAddZone={(loc) => {
            const label = loc.barrioLabel
              ? `${loc.barrioLabel}, ${loc.localidadName}`
              : `${loc.localidadName} · ${loc.partidoName}`;
            addSavedZone(label, loc, { activate: true });
          }}
          onRestorePrevious={
            prefs.previousLocation ? restorePreviousLocation : undefined
          }
          onResetLocation={resetLocation}
        />
      </section>

      {/* Bloque 2: Varias zonas de interés guardadas */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
            Zonas guardadas ({prefs.savedZones.length})
          </h2>
        </div>

        {prefs.savedZones.length === 0 ? (
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 text-sm text-slate-600">
            Todavía no agregaste zonas adicionales. Usá &ldquo;Guardar como zona&rdquo; en el selector de arriba para guardar más de una localidad de interés.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {prefs.savedZones.map((zone) => {
              const isSelected =
                !isExploringOther &&
                (prefs.activeZoneId === zone.id ||
                  (!prefs.activeZoneId &&
                    isSameLocation(prefs.primaryLocation, zone.location)));

              const isPrimary = isSameLocation(
                prefs.primaryLocation,
                zone.location
              );

              return (
                <div
                  key={zone.id}
                  className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 transition-all ${
                    isSelected
                      ? 'border-slate-900 bg-white shadow-[0_1px_4px_rgba(15,23,42,0.06)]'
                      : 'border-slate-200/80 bg-white hover:border-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => selectSavedZone(zone.id)}
                    className="min-w-0 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900">
                        {zone.label}
                      </span>
                      {isSelected && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 shrink-0">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Activa</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500">
                      {formatLocationSubtitle(zone.location)}
                    </p>
                  </button>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!isSelected && (
                        <button
                          type="button"
                          onClick={() => selectSavedZone(zone.id)}
                          className="inline-flex min-h-[34px] items-center rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-slate-800"
                        >
                          Ver esta zona
                        </button>
                      )}
                      {isPrimary ? (
                        <span className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                          <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                          <span>Principal</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => promoteZoneToPrimary(zone.id)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Star className="h-3 w-3" aria-hidden="true" />
                          <span>Hacer principal</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => removeSavedZone(zone.id)}
                      aria-label={`Eliminar zona ${zone.label}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Bloque 3: Categorías configurables */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
            Categorías
          </h2>

          <button
            type="button"
            onClick={restoreCategories}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-slate-300 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Restaurar</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:px-5">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900">
              Incluir avisos generales de {effectiveLocation.partidoName}
            </p>
            <p className="mt-0.5 text-xs text-slate-500">
              Muestra reportes distritales o de concesión eléctrica del partido diferenciados de tu localidad puntual.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={prefs.includeGeneralJurisdictionNews}
            aria-label="Incluir avisos generales del partido o jurisdicción"
            onClick={toggleIncludeGeneralJurisdictionNews}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors ${
              prefs.includeGeneralJurisdictionNews ? 'bg-slate-900' : 'bg-slate-200'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                prefs.includeGeneralJurisdictionNews
                  ? 'translate-x-5'
                  : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
          {ALL_PUBLICATION_CATEGORIES.map((cat) => {
            const enabled = prefs.enabledCategories.includes(cat);
            return (
              <div
                key={cat}
                className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5"
              >
                <p className="text-sm font-medium text-slate-900">
                  {CATEGORY_LABELS[cat]}
                </p>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`Activar o desactivar categoría ${CATEGORY_LABELS[cat]}`}
                  onClick={() => toggleCategory(cat)}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors ${
                    enabled ? 'bg-slate-900' : 'bg-slate-200'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                      enabled ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bloque 4: Elementos guardados */}
      <div className="border-t border-slate-200/90 pt-7">
        <section className="space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 sm:text-lg">
              Guardados en {effectiveLocation.localidadName}
            </h2>
            <span className="text-xs font-medium tabular-nums text-slate-500">
              {totalSaved} guardados
            </span>
          </div>

          {savedPublications.length === 0 && savedPlaces.length === 0 ? (
            <div className="rounded-2xl border border-slate-200/80 bg-white p-8 text-center shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
              <Bookmark
                className="mx-auto h-5 w-5 text-slate-400"
                aria-hidden="true"
              />
              <p className="mt-2.5 text-sm font-semibold text-slate-900">
                Sin elementos guardados para {effectiveLocation.localidadName}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Tocá &ldquo;Guardar&rdquo; en cualquier alerta, noticia, comercio o lugar verificado para acceder rápido desde acá.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {savedPublications.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-500">
                    Publicaciones oficiales ({savedPublications.length})
                  </h3>
                  <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                    {savedPublications.map((pub) => (
                      <div
                        key={pub.id}
                        className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                            <StatusIndicator severity={pub.severity} />
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span>{GEOGRAPHIC_SCOPE_LABELS[pub.geographicScope]}</span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span>{VERIFICATION_LABELS[pub.verificationTier]}</span>
                          </div>
                          <p className="text-sm font-semibold text-slate-900">
                            {pub.title}
                          </p>
                          <p className="text-xs text-slate-500">
                            {pub.locationLabel} · {pub.sourceName}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <a
                            href={pub.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Fuente</span>
                          </a>

                          {isPublicationVisibleOnMap(pub) && (
                            <button
                              type="button"
                              onClick={() => onShowPublicationOnMap(pub.id)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
                            >
                              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Ver en mapa</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => toggleFavoritePublication(pub.id)}
                            aria-label={`Quitar ${pub.title} de guardados`}
                            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {savedPlaces.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-slate-500">
                    Lugares verificados ({savedPlaces.length})
                  </h3>
                  <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
                    {savedPlaces.map((place) => (
                      <div
                        key={place.id}
                        className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                            <span className="font-semibold text-slate-900">
                              {DIRECTORY_CATEGORY_LABELS[place.category]}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span>{place.sourceName}</span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="tabular-nums">
                              Consultado: {formatCheckedAt(place.lastCheckedAt)}
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-slate-900">
                            {place.name}
                          </p>
                          <p className="text-xs text-slate-500">
                            {place.addressLabel} · {place.localidadName}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <a
                            href={place.sourceUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
                          >
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Fuente</span>
                          </a>

                          {isPlaceVisibleOnMap(place) && (
                            <button
                              type="button"
                              onClick={() => onShowPlaceOnMap(place.id)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap"
                            >
                              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Ver en mapa</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => toggleFavoritePlace(place.id)}
                            aria-label={`Quitar ${place.name} de guardados`}
                            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
