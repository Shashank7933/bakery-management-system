import { Link } from 'react-router-dom';
import { btnPrimary, TicketChip } from '@/components/ui/Ledger';

export function NotFoundPage({
  to = '/',
  actionLabel = 'Back to dashboard',
  embedded = false,
}: {
  to?: string;
  actionLabel?: string;
  embedded?: boolean;
}) {
  const card = (
    <div className="w-full max-w-md bg-surface border border-line rounded-xl p-6 shadow-card space-y-4">
      <TicketChip code="404" tone="warning" showDot />
      <div className="space-y-1.5">
        <h1 className="text-xl font-medium tracking-[-0.01em] text-ink">
          Page not found
        </h1>
        <p className="text-sm text-ink-secondary">
          The address you opened does not exist or may have moved.
        </p>
      </div>
      <div className="pt-2">
        <Link to={to} className={btnPrimary}>
          {actionLabel}
        </Link>
      </div>
    </div>
  );

  if (embedded) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        {card}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-ink flex items-center justify-center p-6">
      {card}
    </div>
  );
}
