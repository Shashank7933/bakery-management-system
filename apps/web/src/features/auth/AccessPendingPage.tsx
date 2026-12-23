import { useState } from 'react';
import { Check, Copy, LogOut, RefreshCw, ShieldAlert } from 'lucide-react';
import { useAuth } from './AuthContext';

export function AccessPendingPage() {
  const { user, signOut, refreshProfile } = useAuth();
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    if (!user?.id) return;
    await navigator.clipboard.writeText(user.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
      <div className="w-full max-w-md bg-white border border-stone-200 rounded-2xl p-8 text-center space-y-5 shadow-sm">
        <div className="w-12 h-12 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-stone-900">Role assignment pending</h1>
          <p className="text-sm text-stone-600 mt-2">
            You&apos;re signed in as <span className="font-medium text-stone-900">{user?.email}</span>, but no bakery role (Owner, Counter Manager, or Worker) has been assigned yet.
          </p>
        </div>

        <div className="bg-stone-50 border border-stone-200 rounded-xl p-3 text-left">
          <p className="text-xs font-medium text-stone-500 mb-1">Your User ID (share with the Owner)</p>
          <div className="flex items-center justify-between gap-2">
            <code className="text-xs font-mono text-stone-800 break-all">{user?.id}</code>
            <button
              type="button"
              onClick={handleCopy}
              className="shrink-0 p-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 text-stone-600"
              aria-label="Copy user ID"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={refreshProfile}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium py-2 transition-colors"
          >
            <RefreshCw className="w-4 h-4" /> Check again
          </button>
          <button
            type="button"
            onClick={signOut}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-sm font-medium px-4 py-2 transition-colors"
          >
            <LogOut className="w-4 h-4" /> Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
