import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { useState } from 'react';
import {
  getSourceFiveStateLabel,
  SOURCE_GROUP_LABELS,
  SOURCE_METHOD_LABELS,
} from '../data/locationCatalog';
import { formatCheckedAt } from '../services/civicFeedService';
import { JurisdictionSource } from '../types';

interface SourcesStatusBarProps {
  sources: JurisdictionSource[];
  generatedAt: string | null;
  isLoading: boolean;
  isRefreshing: boolean;
  errorMessage: string | null;
  onRefresh: () => void;
  defaultExpanded?: boolean;
}

export function SourcesStatusBar({
  sources,
  generatedAt,
  isLoading,
  isRefreshing,
  errorMessage,
  onRefresh,
  defaultExpanded = false,
}: SourcesStatusBarProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  const states = sources.map((s) => ({
    source: s,
    label: getSourceFiveStateLabel(s),
  }));
  const availableCount = states.filter((s) => s.label === 'Disponible').length;
  const updatedCount = states.filter((s) => s.label === 'Actualizada').length;
  const partialSources = states.filter((s) => s.label === 'Parcial');
  const referenceCount = states.filter((s) => s.label === 'Solo referencia').length;
  const unavailableSources = states.filter((s) => s.label === 'No disponible');

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_rgba(15,23,42,0.04)]">
      <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 text-xs text-slate-600">
          {errorMessage || unavailableSources.length > 0 || partialSources.length > 0 ? (
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-orange-600"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
          )}

          <div className="space-y-0.5">
            {isLoading ? (
              <p className="font-medium text-slate-800">
                Consultando fuentes oficiales aplicables a tu ubicación...
              </p>
            ) : errorMessage ? (
              <p className="font-medium text-red-700">
                No se pudo conectar con el servicio de consulta: {errorMessage}
              </p>
            ) : (
              <p className="font-medium text-slate-800">
                <span className="tabular-nums">
                  {availableCount > 0 ? `${availableCount} disponibles · ` : ''}
                  {updatedCount} actualizadas · {referenceCount} solo referencia
                </span>
                {partialSources.length > 0 && (
                  <span className="text-amber-700 tabular-nums">
                    {' '}
                    · {partialSources.length} parcial{partialSources.length === 1 ? '' : 'es'}
                  </span>
                )}
                {unavailableSources.length > 0 && (
                  <span className="text-orange-700 tabular-nums">
                    {' '}
                    · {unavailableSources.length} no disponible{unavailableSources.length === 1 ? '' : 's'}
                  </span>
                )}
              </p>
            )}

            <p className="text-[11px] text-slate-500 tabular-nums">
              {generatedAt
                ? `Última consulta: ${formatCheckedAt(generatedAt)} · Estado verificado por jurisdicción`
                : 'Consulta directa bajo demanda con caché en servidor'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading || isRefreshing}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'Consultando...' : 'Actualizar'}</span>
          </button>

          {sources.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap"
            >
              <span>Ver fuentes ({sources.length})</span>
              {expanded ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {expanded && sources.length > 0 && (
        <div className="divide-y divide-slate-100 border-t border-slate-100 px-4 py-2">
          {sources.map((src) => {
            const stateLabel = getSourceFiveStateLabel(src);
            const statusClass =
              stateLabel === 'Disponible'
                ? 'text-emerald-700'
                : stateLabel === 'Actualizada'
                ? 'text-teal-700'
                : stateLabel === 'Parcial'
                ? 'text-amber-700'
                : stateLabel === 'Solo referencia'
                ? 'text-slate-600'
                : 'text-orange-700';

            return (
              <div
                key={src.id}
                className="flex flex-col gap-1.5 py-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-semibold text-slate-900">{src.name}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className={`font-semibold ${statusClass}`}>{stateLabel}</span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="text-slate-500">
                      {SOURCE_METHOD_LABELS[src.method]}
                    </span>
                    {src.jurisdictionGroup && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-500">
                          {SOURCE_GROUP_LABELS[src.jurisdictionGroup]}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="text-slate-600">
                    {src.agency} · {src.serviceType} · Cobertura:{' '}
                    {src.coveredJurisdictions.join(', ')}
                  </p>
                  <p className="text-slate-500">{src.note}</p>
                  <p className="text-[11px] tabular-nums text-slate-400">
                    Consultado: {formatCheckedAt(src.lastCheckedAt)}
                    {src.lastSuccessAt
                      ? ` · Última actualización válida: ${formatCheckedAt(src.lastSuccessAt)}`
                      : ''}
                    {src.datasetUpdatedAt ? ` · Dataset: ${src.datasetUpdatedAt}` : ''}
                  </p>
                </div>

                <a
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[36px] items-center gap-1 self-start text-xs font-medium text-slate-700 underline underline-offset-4 hover:text-slate-900 shrink-0 sm:self-center"
                >
                  <span>Sitio oficial</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

