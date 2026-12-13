import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import type { ApiErrorDetail } from '../types/api';

export type AlertVariant = 'error' | 'success' | 'info';

interface AlertProps {
  readonly variant: AlertVariant;
  readonly title?: string;
  readonly message: string;
  readonly details?: readonly ApiErrorDetail[];
}

const STYLES: Record<AlertVariant, string> = {
  error: 'border-rose-200 bg-rose-50 text-rose-900',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  info: 'border-indigo-200 bg-indigo-50 text-indigo-900',
};

export function Alert({ variant, title, message, details }: AlertProps) {
  const Icon = variant === 'success' ? CheckCircle2 : variant === 'info' ? Info : AlertCircle;
  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={`rounded-xl border px-4 py-3 text-sm ${STYLES[variant]}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          {title && <p className="font-semibold">{title}</p>}
          <p>{message}</p>
          {details && details.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs">
              {details.map((d, idx) => (
                <li key={`${d.field}-${idx}`}>
                  <span className="font-medium">{d.field}:</span> {d.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
