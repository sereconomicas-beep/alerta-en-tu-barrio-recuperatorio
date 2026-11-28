import { AlertTriangle, ChevronDown, ChevronUp, Info } from 'lucide-react';
import { useState } from 'react';
import {
  buildSourceNoticeHeadline,
  formatSourceShortLabel,
  getSourceIssueDetail,
  ScopedSourceHealthSummary,
  SOURCE_HEALTH_LABELS,
} from '../data/locationCatalog';

interface SourceHealthNoticeProps {
  summary: ScopedSourceHealthSummary;
  scope: 'alerts' | 'news' | 'inicio';
}

export function SourceHealthNotice({ summary, scope }: SourceHealthNoticeProps) {
  const [expanded, setExpanded] = useState(false);

  if (!summary.hasIssues) return null;

  const headline = buildSourceNoticeHeadline(summary, scope);
  if (!headline) return null;

  const affected = summary.affectedSources;
  const isWarning = summary.hasUnavailable;
  const showInlineDetails = affected.length <= 2;

  const containerStyle = isWarning
    ? 'border-orange-200/90 bg-orange-50/70 text-orange-950'
    : 'border-amber-200/90 bg-amber-50/70 text-amber-950';

  const iconStyle = isWarning ? 'text-orange-600' : 'text-amber-700';
  const mutedStyle = isWarning ? 'text-orange-900/80' : 'text-amber-900/80';
  const badgeStyle = isWarning
    ? 'bg-orange-100/80 text-orange-900'
    : 'bg-amber-100/80 text-amber-900';

  return (
    <aside
      role="status"
      aria-live="polite"
      className={`rounded-2xl border px-3.5 py-2.5 text-xs shadow-[0_1px_2px_rgba(15,23,42,0.02)] sm:px-4 sm:py-3 ${containerStyle}`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-2.5">
          {isWarning ? (
            <AlertTriangle
              className={`mt-0.5 h-4 w-4 shrink-0 ${iconStyle}`}
              aria-hidden="true"
            />
          ) : (
            <Info
              className={`mt-0.5 h-4 w-4 shrink-0 ${iconStyle}`}
              aria-hidden="true"
            />
          )}

          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold leading-snug">{headline}</p>

            {showInlineDetails ? (
              <ul className={`space-y-1 leading-relaxed ${mutedStyle}`}>
                {affected.map((src) => {
                  const label = formatSourceShortLabel(src);
                  const detail = getSourceIssueDetail(src);
                  return (
                    <li key={src.id} className="break-words">
                      <span className="font-semibold">{label}</span>{' '}
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold align-baseline ${badgeStyle}`}
                      >
                        {SOURCE_HEALTH_LABELS[src.status]}
                      </span>
                      {detail ? <span> — {detail}</span> : null}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <>
                <p className={`leading-relaxed break-words ${mutedStyle}`}>
                  {summary.unavailableSources.length > 0 && (
                    <span>
                      Sin respuesta:{' '}
                      <strong className="font-semibold">
                        {summary.unavailableSources
                          .map((s) => formatSourceShortLabel(s))
                          .join(', ')}
                      </strong>
                      .{' '}
                    </span>
                  )}
                  {summary.degradedSources.length > 0 && (
                    <span>
                      Parcial:{' '}
                      <strong className="font-semibold">
                        {summary.degradedSources
                          .map((s) => formatSourceShortLabel(s))
                          .join(', ')}
                      </strong>
                      .
                    </span>
                  )}
                </p>

                {expanded && (
                  <ul className={`space-y-1 border-t border-current/10 pt-1.5 leading-relaxed ${mutedStyle}`}>
                    {affected.map((src) => (
                      <li key={src.id} className="break-words">
                        <span className="font-semibold">
                          {formatSourceShortLabel(src)}
                        </span>{' '}
                        ({SOURCE_HEALTH_LABELS[src.status]}):{' '}
                        {getSourceIssueDetail(src)}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </div>

        {!showInlineDetails && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold hover:bg-black/5 whitespace-nowrap shrink-0"
          >
            <span>{expanded ? 'Ocultar' : 'Detalle'}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </aside>
  );
}
