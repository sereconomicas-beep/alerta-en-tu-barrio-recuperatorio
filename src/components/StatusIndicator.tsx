import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { SEVERITY_LABELS } from '../data/locationCatalog';
import { AlertSeverity } from '../types';

interface StatusIndicatorProps {
  severity: AlertSeverity;
  className?: string;
}

const SEVERITY_STYLES: Record<
  AlertSeverity,
  { text: string; Icon: typeof AlertCircle }
> = {
  urgente: {
    text: 'text-red-600',
    Icon: AlertCircle,
  },
  precaucion: {
    text: 'text-orange-600',
    Icon: AlertTriangle,
  },
  resuelto: {
    text: 'text-emerald-700',
    Icon: CheckCircle2,
  },
  informativo: {
    text: 'text-slate-700',
    Icon: Info,
  },
};

export function StatusIndicator({ severity, className = '' }: StatusIndicatorProps) {
  const { text, Icon } = SEVERITY_STYLES[severity];

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold tracking-tight ${text} ${className}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{SEVERITY_LABELS[severity]}</span>
    </span>
  );
}
