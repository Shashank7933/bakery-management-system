import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';

export type DotTone = 'neutral' | 'accent' | 'positive' | 'warning' | 'negative';

const DOT_BG: Record<DotTone, string> = {
  neutral: 'bg-ink-muted',
  accent: 'bg-accent',
  positive: 'bg-positive',
  warning: 'bg-warning',
  negative: 'bg-negative',
};

const TEXT_TONE: Record<DotTone, string> = {
  neutral: 'text-ink-secondary',
  accent: 'text-accent',
  positive: 'text-positive',
  warning: 'text-warning',
  negative: 'text-negative',
};

/**
 * Signature stamped batch / order / bill ticket chip with an optional 4px status dot.
 */
export function TicketChip({
  code,
  tone = 'neutral',
  showDot = false,
  className = '',
}: {
  code: string;
  tone?: DotTone;
  showDot?: boolean;
  className?: string;
}) {
  return (
    <span className={`ticket-chip ${className}`}>
      {showDot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_BG[tone]}`} />}
      <span>{code}</span>
    </span>
  );
}

/**
 * Quiet status indicator: 4px semantic dot + sentence-case label.
 */
export function StatusDot({
  label,
  tone = 'neutral',
  className = '',
}: {
  label: string;
  tone?: DotTone;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${TEXT_TONE[tone]} ${className}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${DOT_BG[tone]}`} />
      <span>{label}</span>
    </span>
  );
}

/**
 * Unified page header — names the context/period (never greetings), aligned right-hand actions.
 */
export function PageHeader({
  meta,
  title,
  subtitle,
  actions,
}: {
  meta?: ReactNode;
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 shrink-0">
      <div className="min-w-0">
        {meta && (
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-ink-muted mb-1">
            {meta}
          </div>
        )}
        <h1 className="text-[28px] leading-[1.15] font-medium tracking-[-0.02em] text-ink">
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-ink-secondary mt-1 max-w-2xl">{subtitle}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </header>
  );
}

/**
 * Quiet stat card — label, one tabular figure, and comparison/context line only.
 */
export function StatTile({
  label,
  value,
  meta,
  tone = 'neutral',
  to,
}: {
  label: string;
  value: ReactNode;
  meta?: ReactNode;
  tone?: DotTone;
  to?: string;
}) {
  const valueClass =
    tone === 'positive'
      ? 'text-positive'
      : tone === 'warning'
        ? 'text-warning'
        : tone === 'negative'
          ? 'text-negative'
          : tone === 'accent'
            ? 'text-accent'
            : 'text-ink';

  const body = (
    <>
      <p className="text-xs text-ink-muted">{label}</p>
      <p className={`text-[28px] leading-none font-medium tabular-nums tracking-[-0.02em] mt-3 ${valueClass}`}>
        {value}
      </p>
      {meta && <p className="text-xs text-ink-muted mt-2 tabular-nums">{meta}</p>}
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        className="block bg-surface border border-line hover:border-line-strong rounded-xl p-5 shadow-card transition-colors active:scale-[0.99]"
      >
        {body}
      </Link>
    );
  }

  return (
    <div className="bg-surface border border-line rounded-xl p-5 shadow-card">
      {body}
    </div>
  );
}

/**
 * Quiet hairline ledger card container.
 */
export function LedgerCard({
  title,
  actionLabel,
  actionTo,
  meta,
  footer,
  children,
  className = '',
}: {
  title?: string;
  actionLabel?: string;
  actionTo?: string;
  meta?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`bg-surface border border-line rounded-xl p-5 shadow-card flex flex-col justify-between gap-5 ${className}`}
    >
      <div className="min-w-0">
        {(title || actionLabel || meta) && (
          <div className="flex items-center justify-between gap-2 mb-4">
            {title && <h2 className="text-sm font-medium text-ink">{title}</h2>}
            {actionTo && actionLabel ? (
              <Link
                to={actionTo}
                className="text-xs text-ink-muted hover:text-ink inline-flex items-center gap-1 whitespace-nowrap transition-colors"
              >
                {actionLabel}
                <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.5} />
              </Link>
            ) : (
              meta && <span className="text-xs font-mono text-ink-muted tabular-nums whitespace-nowrap">{meta}</span>
            )}
          </div>
        )}
        {children}
      </div>
      {footer && <div className="pt-4 border-t border-line">{footer}</div>}
    </section>
  );
}

export const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 text-white text-[13px] font-medium h-9 px-4 whitespace-nowrap transition-colors active:scale-[0.98]';

export const btnInk =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-ink hover:bg-ink-secondary disabled:opacity-40 text-white text-[13px] font-medium h-9 px-4 whitespace-nowrap transition-colors active:scale-[0.98]';

export const btnSecondary =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-line-strong bg-surface hover:bg-raised disabled:opacity-40 text-ink text-[13px] font-medium h-9 px-3.5 whitespace-nowrap transition-colors active:scale-[0.98]';

export const btnIcon =
  'inline-flex items-center justify-center rounded-lg border border-line-strong bg-surface hover:bg-raised disabled:opacity-40 text-ink-secondary hover:text-ink w-9 h-9 shrink-0 transition-colors active:scale-[0.98]';
