import {
  Bookmark,
  Calendar,
  Clock,
  ExternalLink,
  MapPin,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import {
  CATEGORY_LABELS,
  GEOGRAPHIC_SCOPE_LABELS,
  VERIFICATION_LABELS,
} from '../data/locationCatalog';
import { formatCheckedAt } from '../services/civicFeedService';
import { CivicPublication } from '../types';
import {
  formatArgentinaDateTime,
  WEATHER_LEVEL_VISUALS,
} from '../utils/weatherFormatting';
import { StatusIndicator } from './StatusIndicator';

interface AlertCardProps {
  publication: CivicPublication;
  isFavorite: boolean;
  onToggleFavorite: (id: string) => void;
  onShowOnMap?: (id: string) => void;
}

export function AlertCard({
  publication,
  isFavorite,
  onToggleFavorite,
  onShowOnMap,
}: AlertCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const isOutdated = publication.freshness === 'anterior';
  const showImage = Boolean(publication.imageUrl) && !imageFailed;
  const weatherVisual = publication.weatherAlert
    ? WEATHER_LEVEL_VISUALS[publication.weatherAlert.warningLevel]
    : null;

  return (
    <article className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] transition-all duration-150 hover:border-slate-300/90 hover:shadow-[0_4px_12px_rgba(15,23,42,0.05)]">
      <div>
        {showImage && (
          <a
            href={publication.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mb-3.5 block overflow-hidden rounded-xl bg-slate-100"
          >
            <img
              src={publication.imageUrl}
              alt={publication.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
              className="h-44 w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
            />
          </a>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
            <StatusIndicator severity={publication.severity} />
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-medium text-slate-700">
              {CATEGORY_LABELS[publication.category]}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-medium text-slate-700">
              {GEOGRAPHIC_SCOPE_LABELS[publication.geographicScope]}
            </span>
          </div>

          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 shrink-0">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
            <span>{VERIFICATION_LABELS[publication.verificationTier]}</span>
          </span>
        </div>

        <h3 className="mt-2.5 text-base font-semibold leading-snug text-slate-900 text-balance">
          {publication.title}
        </h3>

        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {publication.description}
        </p>

        {publication.weatherAlert && weatherVisual && (
          <p className={`mt-2 text-xs font-semibold ${weatherVisual.textClass}`}>
            {weatherVisual.shortLabel} · Fenómeno: {publication.weatherAlert.phenomenonType}
          </p>
        )}

        {isOutdated && (
          <p className="mt-2 text-xs font-medium text-amber-700">
            Publicación anterior (más de 14 días) · Revisar vigencia en la fuente
          </p>
        )}
      </div>

      <div className="mt-4 border-t border-slate-100 pt-3.5">
        <div className="space-y-1.5 text-xs text-slate-500">
          <p className="flex items-start gap-1.5 font-medium text-slate-700">
            <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
            <span>{publication.locationLabel}</span>
          </p>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>Publicado: {publication.publishedLabel}</span>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>Consultado: {formatCheckedAt(publication.lastCheckedAt)}</span>
          </div>

          {(publication.validityLabel || publication.expiresAt) && (
            <p className="flex items-center gap-1.5 tabular-nums text-slate-600">
              <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
              <span>
                {publication.validityLabel
                  ? `Vigencia: ${publication.validityLabel}`
                  : `Vigente hasta: ${formatArgentinaDateTime(publication.expiresAt)}`}
              </span>
            </p>
          )}

          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="font-medium text-slate-700">
              Medio / Fuente: {publication.sourceAgency ?? publication.sourceName}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <a
              href={publication.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-slate-800 underline underline-offset-4 hover:text-slate-950"
            >
              <span>Ver nota original</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          </div>
        </div>

        <div className="mt-3.5 flex items-center justify-between gap-2">
          {publication.coordinates && onShowOnMap ? (
            <button
              type="button"
              onClick={() => onShowOnMap(publication.id)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-slate-900 whitespace-nowrap shrink-0"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Ver en el mapa</span>
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">
              {publication.geographicScope === 'general_national'
                ? 'Nota de alcance general'
                : 'Sin dirección geolocalizada exacta'}
            </span>
          )}

          <button
            type="button"
            onClick={() => onToggleFavorite(publication.id)}
            aria-pressed={isFavorite}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-slate-900 whitespace-nowrap shrink-0 ${
              isFavorite
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Bookmark
              className={`h-3.5 w-3.5 shrink-0 ${isFavorite ? 'fill-current' : ''}`}
              aria-hidden="true"
            />
            <span>{isFavorite ? 'Guardada' : 'Guardar'}</span>
          </button>
        </div>
      </div>
    </article>
  );
}
