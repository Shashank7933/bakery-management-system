import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, X } from 'lucide-react';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * 03 — Smooth interruptible numeric counter tween (tabular-nums friendly).
 */
export function AnimatedNumber({
  value,
  format = (n) => Math.round(n).toLocaleString('en-IN'),
  duration = 260,
  className = '',
}: {
  value: number;
  format?: (n: number) => string;
  duration?: number;
  className?: string;
}) {
  const [display, setDisplay] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    const startVal = currentRef.current;
    if (startVal === value || prefersReducedMotion() || duration <= 0) {
      currentRef.current = value;
      setDisplay(value);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      // easeOutCubic matches the crisp ledger deceleration curve
      const eased = 1 - Math.pow(1 - t, 3);
      const next = startVal + (value - startVal) * eased;
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        currentRef.current = value;
        setDisplay(value);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [value, duration]);

  return <span className={`tabular-nums ${className}`}>{format(display)}</span>;
}

/**
 * 02 — Sliding active tab indicator (interruptible CSS transform).
 */
export interface TabOption<T extends string> {
  id: T;
  label: ReactNode;
}

export function SlidingTabs<T extends string>({
  tabs,
  activeId,
  onChange,
  variant = 'pill',
  className = '',
}: {
  tabs: readonly TabOption<T>[];
  activeId: T;
  onChange: (nextId: T, direction: 'left' | 'right') => void;
  variant?: 'pill' | 'underline';
  className?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicator, setIndicator] = useState({ x: 0, w: 0, ready: false });

  useLayoutEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      const btn = btnRefs.current[activeId];
      if (!container || !btn) return;
      const cRect = container.getBoundingClientRect();
      const bRect = btn.getBoundingClientRect();
      setIndicator({ x: bRect.left - cRect.left, w: bRect.width, ready: true });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [activeId, tabs]);

  function handleSelect(id: T) {
    if (id === activeId) return;
    const prevIdx = tabs.findIndex((t) => t.id === activeId);
    const nextIdx = tabs.findIndex((t) => t.id === id);
    onChange(id, nextIdx >= prevIdx ? 'right' : 'left');
  }

  return (
    <div
      ref={containerRef}
      role="tablist"
      className={
        variant === 'underline'
          ? `relative inline-flex items-center gap-1 border-b border-line ${className}`
          : `relative inline-flex flex-wrap items-center gap-0.5 rounded-xl border border-line bg-surface p-1 shadow-card ${className}`
      }
    >
      {indicator.ready && (
        <span
          aria-hidden="true"
          className={
            variant === 'underline'
              ? 'pointer-events-none absolute bottom-0 left-0 h-0.5 bg-accent transition-[transform,width] duration-200'
              : 'pointer-events-none absolute top-1 bottom-1 left-0 rounded-lg bg-accent-soft border border-accent/15 transition-[transform,width] duration-200'
          }
          style={{
            width: `${indicator.w}px`,
            transform: `translateX(${indicator.x}px)`,
            transitionTimingFunction: 'var(--ease-ledger)',
          }}
        />
      )}
      {tabs.map((t) => {
        const isActive = t.id === activeId;
        return (
          <button
            key={t.id}
            ref={(el) => {
              btnRefs.current[t.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => handleSelect(t.id)}
            className={`relative z-10 inline-flex items-center gap-1.5 whitespace-nowrap font-medium transition-colors ledger-press ${
              variant === 'underline'
                ? `px-3 py-2 text-[13px] ${isActive ? 'text-accent' : 'text-ink-secondary hover:text-ink'}`
                : `px-3 py-1.5 rounded-lg text-xs ${isActive ? 'text-accent' : 'text-ink-secondary hover:text-ink'}`
            }`}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * 04 — Smooth interruptible expand/collapse wrapper using grid-template-rows.
 */
export function Accordion({
  open,
  children,
  className = '',
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ledger-accordion ${className}`} data-open={open ? 'true' : 'false'}>
      <div className="ledger-accordion-inner" aria-hidden={!open}>
        {children}
      </div>
    </div>
  );
}

/**
 * 07 — Crisp 150ms crossfade + subtle scale/rotate between two icons.
 */
export function MorphIcon({
  active,
  first,
  second,
  rotate = false,
  className = 'w-4 h-4',
}: {
  active: boolean;
  first: ReactNode;
  second?: ReactNode;
  rotate?: boolean;
  className?: string;
}) {
  if (!second) {
    return (
      <span
        className={`inline-flex items-center justify-center shrink-0 transition-transform duration-200 ${className}`}
        style={{
          transform: active ? (rotate ? 'rotate(90deg)' : 'scale(1.05)') : 'rotate(0deg)',
          transitionTimingFunction: 'var(--ease-ledger)',
        }}
      >
        {first}
      </span>
    );
  }

  return (
    <span className={`relative inline-flex items-center justify-center shrink-0 ${className}`}>
      <span
        className="absolute inset-0 flex items-center justify-center transition-[opacity,transform] duration-150"
        style={{
          opacity: active ? 0 : 1,
          transform: active ? 'scale(0.7) rotate(-20deg)' : 'scale(1) rotate(0deg)',
          transitionTimingFunction: 'var(--ease-ledger)',
        }}
      >
        {first}
      </span>
      <span
        className="absolute inset-0 flex items-center justify-center transition-[opacity,transform] duration-150"
        style={{
          opacity: active ? 1 : 0,
          transform: active ? 'scale(1) rotate(0deg)' : 'scale(0.7) rotate(20deg)',
          transitionTimingFunction: 'var(--ease-ledger)',
        }}
      >
        {second}
      </span>
    </span>
  );
}

/**
 * 13 — Quiet floating toast with inline Undo button and GPU-scaled countdown bar.
 */
export function UndoToast({
  message,
  onUndo,
  onDismiss,
  durationMs = 6000,
}: {
  message: string;
  onUndo?: () => void;
  onDismiss: () => void;
  durationMs?: number;
}) {
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(onDismiss, durationMs);
    return () => window.clearTimeout(timer);
  }, [durationMs, onDismiss, paused, message]);

  return (
    <div
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="fixed bottom-5 right-5 z-50 w-[min(92vw,380px)] rounded-xl bg-surface border border-line-strong shadow-modal overflow-hidden ledger-toast-in print:hidden"
    >
      <div className="px-4 py-3 flex items-start gap-2.5 text-xs">
        <CheckCircle2 className="w-4 h-4 text-positive shrink-0 mt-0.5" strokeWidth={1.5} />
        <p className="flex-1 text-ink leading-relaxed">{message}</p>
        <div className="flex items-center gap-2 shrink-0">
          {onUndo && (
            <button
              type="button"
              onClick={onUndo}
              className="px-2 py-1 rounded-md bg-accent-soft hover:bg-bakery-100 text-accent font-medium transition-colors ledger-press"
            >
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss notification"
            className="p-0.5 rounded text-ink-muted hover:text-ink transition-colors"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      </div>
      <div className="h-[2px] w-full bg-raised overflow-hidden">
        <div
          key={message}
          className="h-full w-full bg-accent ledger-undo-bar"
          style={{
            ['--undo-duration' as string]: `${durationMs}ms`,
            animationPlayState: paused ? 'paused' : 'running',
          }}
        />
      </div>
    </div>
  );
}
