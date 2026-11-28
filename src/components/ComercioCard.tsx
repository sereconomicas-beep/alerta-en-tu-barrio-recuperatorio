import {
  Bookmark,
  Clock,
  ExternalLink,
  Globe,
  MapPin,
  Phone,
  ShieldCheck,
} from 'lucide-react';
import {
  DIRECTORY_CATEGORY_LABELS,
  formatDistanceLabel,
  haversineKm,
  VERIFICATION_LABELS,
} from '../data/locationCatalog';
import { formatCheckedAt } from '../services/civicFeedService';
import { Coordinates, DirectoryPlace } from '../types';

interface ComercioCardProps {
  place: DirectoryPlace;
  referenceCoordinates?: Coordinates;
  isFavorite: boolean;
  onToggleFavorite: (id: string) => void;
  onShowOnMap?: (id: string) => void;
}

export function ComercioCard({
  place,
  referenceCoordinates,
  isFavorite,
  onToggleFavorite,
  onShowOnMap,
}: ComercioCardProps) {
  const distanceKm =
    place.coordinates && referenceCoordinates
      ? haversineKm(referenceCoordinates, place.coordinates)
      : null;

  return (
    <article className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 hover:border-slate-300/90 hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <span className="font-semibold text-slate-900">
              {DIRECTORY_CATEGORY_LABELS[place.category]}
            </span>
            {place.brand && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-medium text-slate-700">{place.brand}</span>
              </>
            )}
            {place.placeKind === 'pickup_point' ? (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="font-medium text-amber-800">
                  Punto de retiro online
                </span>
              </>
            ) : place.placeKind === 'pharmacy_branch' ? (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-emerald-700 font-medium">Sucursal física</span>
              </>
            ) : (
              place.subcategory &&
              place.subcategory !== DIRECTORY_CATEGORY_LABELS[place.category] &&
              (!place.brand || !place.subcategory.includes(place.brand)) && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span>{place.subcategory}</span>
                </>
              )
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {distanceKm !== null && (
              <span className="text-[11px] font-medium tabular-nums text-slate-500">
                {formatDistanceLabel(distanceKm)}
              </span>
            )}
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span>{VERIFICATION_LABELS[place.verificationTier]}</span>
            </span>
          </div>
        </div>

        <h3 className="mt-2.5 text-base font-semibold leading-snug text-slate-900 text-balance">
          {place.name}
        </h3>

        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {place.description}
        </p>
      </div>

      <div className="mt-4 border-t border-slate-100 pt-3.5">
        <div className="space-y-1.5 text-xs text-slate-600">
          <p className="flex items-start gap-1.5 font-medium text-slate-700">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span>
              {place.addressLabel} · {place.localidadName}, {place.partidoName}
            </span>
          </p>

          {place.hoursLabel && (
            <p className="flex items-start gap-1.5 tabular-nums text-slate-600">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>{place.hoursLabel}</span>
            </p>
          )}

          {place.phone && (
            <p className="flex items-center gap-1.5 tabular-nums text-slate-600">
              <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <a
                href={`tel:${place.phone.replace(/[^\d+]/g, '')}`}
                className="hover:text-slate-900 hover:underline underline-offset-4"
              >
                {place.phone}
              </a>
            </p>
          )}

          {place.website && (
            <p className="flex items-center gap-1.5 text-slate-600">
              <Globe className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <a
                href={place.website}
                target="_blank"
                rel="noopener noreferrer"
                className="truncate font-medium text-slate-700 underline underline-offset-4 hover:text-slate-950"
              >
                Sitio web / contacto
              </a>
            </p>
          )}

          {place.coordinates && (
            <p className="text-[11px] tabular-nums text-slate-400">
              Coordenadas: {place.coordinates.lat.toFixed(5)}, {place.coordinates.lng.toFixed(5)}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-500">
            <span>Fuente: {place.sourceName}</span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <a
              href={place.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-slate-800 underline underline-offset-4 hover:text-slate-950"
            >
              <span>Fuente oficial</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          </div>

          <p className="text-[11px] tabular-nums text-slate-400">
            Revisión: {place.verifiedAt} · Consultado: {formatCheckedAt(place.lastCheckedAt)}
          </p>
        </div>

        <div className="mt-3.5 flex items-center justify-between gap-2">
          {place.coordinates && onShowOnMap ? (
            <button
              type="button"
              onClick={() => onShowOnMap(place.id)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Ver en el mapa</span>
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">Sin coordenadas verificadas</span>
          )}

          <button
            type="button"
            onClick={() => onToggleFavorite(place.id)}
            aria-pressed={isFavorite}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isFavorite
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Bookmark
              className={`h-3.5 w-3.5 shrink-0 ${isFavorite ? 'fill-current' : ''}`}
              aria-hidden="true"
            />
            <span>{isFavorite ? 'Guardado' : 'Guardar'}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
