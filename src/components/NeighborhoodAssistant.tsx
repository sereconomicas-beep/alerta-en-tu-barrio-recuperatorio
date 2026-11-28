import {
  ArrowRight,
  Bot,
  ExternalLink,
  Info,
  MapPin,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { FormEvent, useState } from 'react';
import {
  AgentNavigationAction,
  AgentQueryResponse,
  ResolvedLocation,
} from '../types';

interface NeighborhoodAssistantProps {
  location: ResolvedLocation;
  onExecuteNavigation: (action: AgentNavigationAction) => void;
}

const QUICK_PROMPTS = [
  '¿Hay cortes de luz o alertas climáticas hoy?',
  '¿Dónde queda una farmacia o guardia cerca?',
  '¿De dónde salen los datos de mi barrio?',
  '¿Cómo hago un reclamo por un bache?',
];

export function NeighborhoodAssistant({
  location,
  onExecuteNavigation,
}: NeighborhoodAssistantProps) {
  const [question, setQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AgentQueryResponse | null>(null);

  const submitQuestion = async (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (trimmed.length < 3 || isLoading) return;

    setIsLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/agent/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          question: trimmed,
          location,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setError(payload?.error || 'No se pudo procesar la consulta.');
        setResult(null);
        return;
      }
      setResult(payload as AgentQueryResponse);
    } catch {
      setError('No se pudo conectar con el asistente cívico.');
      setResult(null);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  return (
    <section
      aria-label="Asistente cívico y guía de secciones"
      className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.04)] sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Bot className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 sm:text-base">
              Asistente cívico de {location.barrioLabel || location.localidadName}
            </h2>
            <p className="text-xs text-slate-500">
              Preguntá qué necesitás: consulta las fuentes oficiales y te lleva al sector exacto.
            </p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={220}
            placeholder="Ej: ¿Hay cortes de luz? ¿Farmacia cercana? ¿De dónde salen los datos?"
            aria-label="Escribí tu consulta sobre el barrio"
            className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:bg-white focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={isLoading || question.trim().length < 3}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap shrink-0 sm:text-sm"
        >
          <span>{isLoading ? 'Consultando...' : 'Consultar'}</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </form>

      {/* Sugerencias rápidas */}
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((sample) => (
          <button
            key={sample}
            type="button"
            disabled={isLoading}
            onClick={() => {
              setQuestion(sample);
              void submitQuestion(sample);
            }}
            className="rounded-lg border border-slate-200/80 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
          >
            {sample}
          </button>
        ))}
      </div>

      {error && (
        <div className="mt-3 rounded-xl border border-orange-200 bg-orange-50/80 px-3.5 py-2.5 text-xs font-medium text-orange-900">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-4 space-y-3 rounded-xl border border-slate-200/90 bg-slate-50/70 p-3.5 sm:p-4">
          <p className="text-sm leading-relaxed text-slate-800">{result.answer}</p>

          {result.limitationsNote && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200/90 bg-amber-50/80 px-3 py-2 text-xs text-amber-950">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span>{result.limitationsNote}</span>
            </div>
          )}

          {/* Botones de navegación directa al sector correspondiente */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onExecuteNavigation(result.navigation)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800"
            >
              <span>{result.navigation.label}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {result.secondaryNavigation && (
              <button
                type="button"
                onClick={() =>
                  result.secondaryNavigation &&
                  onExecuteNavigation(result.secondaryNavigation)
                }
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100"
              >
                <MapPin className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
                <span>{result.secondaryNavigation.label}</span>
              </button>
            )}
          </div>

          {/* Trazabilidad de herramientas ejecutadas y fuentes */}
          <div className="border-t border-slate-200/80 pt-2.5 text-[11px] text-slate-500 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span className="font-medium text-slate-700">
                Pasos del agente ({result.toolTraces.length}):
              </span>
              {result.toolTraces.map((t) => (
                <span
                  key={t.tool}
                  className="rounded bg-white px-1.5 py-0.5 border border-slate-200 text-slate-600"
                >
                  {t.label}
                </span>
              ))}
            </div>

            {result.citations.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium text-slate-700">Fuentes verificadas:</span>
                {result.citations.map((c) => (
                  <a
                    key={c.sourceId}
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-slate-700 underline underline-offset-2 hover:text-slate-950"
                  >
                    <span>{c.sourceName}</span>
                    <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}