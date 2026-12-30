import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  daysUntilExpiry,
  type ComplianceCategory,
  type ComplianceRecord,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

const CAT_LABELS: Record<ComplianceCategory, string> = {
  fssai: 'FSSAI License / FSDB',
  water_test: 'Water Potability Report (IS:10500)',
  pest_control: 'Pest Control Service',
  medical_fitness: 'Staff Medical Fitness',
  calibration_cert: 'Scale / Probe Calibration',
  other: 'Other Compliance Doc',
};

export function CompliancePage() {
  const { canManageQuality } = useAuth();
  const [records, setRecords] = useState<ComplianceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ComplianceCategory>('fssai');
  const [refNo, setRefNo] = useState('');
  const [issuedOn, setIssuedOn] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const { data, error: err } = await supabase
      .from('compliance_records')
      .select('*')
      .order('expires_on', { ascending: true, nullsFirst: false });
    if (err) {
      setError(err.message);
    } else {
      setRecords((data ?? []) as ComplianceRecord[]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    let valid = 0;
    let soon = 0;
    let expired = 0;
    for (const r of records) {
      const d = daysUntilExpiry(r.expires_on);
      if (d === null || d > 30) valid++;
      else if (d >= 0) soon++;
      else expired++;
    }
    return { total: records.length, valid, soon, expired };
  }, [records]);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !title.trim()) return;
    setSaving(true);
    setError(null);
    const { error: insErr } = await supabase.from('compliance_records').insert({
      title: title.trim(),
      category,
      reference_no: refNo.trim() || null,
      issued_on: issuedOn || null,
      expires_on: expiresOn || null,
      notes: notes.trim() || null,
    });
    setSaving(false);
    if (insErr) {
      setError(insErr.message);
      return;
    }
    setTitle('');
    setRefNo('');
    setIssuedOn('');
    setExpiresOn('');
    setNotes('');
    setShowModal(false);
    setNotice('Added compliance record.');
    await loadData();
  }

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            <FileCheck2 className="w-6 h-6 text-ink-secondary" strokeWidth={1.5} />
            FSSAI Compliance &amp; Renewals
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Track FSSAI license, semi-annual water tests, pest control logs, calibration &amp; staff medical certificates.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium px-3 py-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {canManageQuality && (
            <button
              type="button"
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium px-3.5 py-2 ledger-press"
            >
              <Plus className="w-3.5 h-3.5" /> Add Record
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Total Documents</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.total}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Valid (&gt;30d)</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-1">{stats.valid}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Renew Within 30d</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.soon > 0 ? 'text-amber-700' : 'text-stone-900'}`}>{stats.soon}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Expired</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.expired > 0 ? 'text-red-700' : 'text-stone-900'}`}>{stats.expired}</p>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-xs text-emerald-900 flex items-center justify-between">
          <span className="inline-flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-700" /> {notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-medium hover:underline">Dismiss</button>
        </div>
      )}
      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> {error}
        </div>
      )}

      <div className="bg-white border border-stone-200 rounded-2xl flex-1 min-h-0 overflow-y-auto divide-y divide-stone-100">
        {loading ? (
          <div className="p-8 text-sm text-stone-500">Loading compliance records...</div>
        ) : records.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-stone-500">No compliance records tracked yet.</p>
            <p className="text-xs text-stone-400">
              Add your FSSAI License, semi-annual Water Potability report, Pest Control service, and Staff Medical certificates to get 30-day renewal alerts.
            </p>
            {canManageQuality && (
              <button
                type="button"
                onClick={() => setShowModal(true)}
                className="mt-2 inline-flex items-center gap-1 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium px-3.5 py-2 ledger-press"
              >
                <Plus className="w-3.5 h-3.5" /> Add first document
              </button>
            )}
          </div>
        ) : (
          records.map((r) => {
            const d = daysUntilExpiry(r.expires_on);
            const badge =
              d === null
                ? { label: 'No expiry', style: 'bg-stone-100 text-stone-600' }
                : d < 0
                  ? { label: `Expired (${Math.abs(d)}d ago)`, style: 'bg-red-100 text-red-800' }
                  : d <= 30
                    ? { label: `Renew in ${d}d`, style: 'bg-amber-100 text-amber-900' }
                    : { label: 'Valid', style: 'bg-emerald-100 text-emerald-800' };
            return (
              <div key={r.id} className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-ink-muted">{CAT_LABELS[r.category]}</p>
                  <p className="font-semibold text-sm text-stone-900">{r.title}</p>
                  <p className="text-xs text-stone-500 mt-0.5">
                    {r.reference_no ? `Ref: ${r.reference_no} · ` : ''}
                    {r.issued_on ? `Issued: ${r.issued_on} · ` : ''}
                    {r.expires_on ? `Expires: ${r.expires_on}` : 'No expiry date'}
                  </p>
                  {r.notes && <p className="text-xs text-stone-600 mt-1">{r.notes}</p>}
                </div>
                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${badge.style}`}>
                  {badge.label}
                </span>
              </div>
            );
          })
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-modal overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
              <h2 className="font-semibold text-stone-900">Add Compliance Record</h2>
              <button type="button" onClick={() => setShowModal(false)} className="text-stone-400 hover:text-stone-700">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Category</label>
                <select value={category} onChange={(e) => setCategory(e.target.value as ComplianceCategory)} className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm">
                  {(Object.keys(CAT_LABELS) as ComplianceCategory[]).map((k) => (
                    <option key={k} value={k}>{CAT_LABELS[k]}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Document / Certificate title</label>
                <input type="text" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Bakery FSSAI State License" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Reference / License number</label>
                <input type="text" value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="Optional" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Issued on</label>
                  <input type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">Expires on</label>
                  <input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
                </div>
              </div>
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (lab name, agency contact, etc.)" className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm" />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowModal(false)} className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700">Cancel</button>
                <button type="submit" disabled={saving} className="rounded-lg bg-accent hover:bg-accent-hover text-white px-4 py-2 text-sm font-medium disabled:opacity-50 ledger-press">
                  {saving ? 'Saving...' : 'Save Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
