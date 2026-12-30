import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  MessageSquareWarning,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Thermometer,
  Trash2,
} from 'lucide-react';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  formatQuantity,
  type BatchStockRow,
  type ComplianceRecord,
  type HygieneCheck,
  type Ingredient,
  type TemperatureLog,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { WasteModal } from '@/features/pantry/PantryModals';
import { supabase } from '@/lib/supabase';

export function QualityManagerDashboard() {
  const { profile } = useAuth();

  const [batches, setBatches] = useState<BatchStockRow[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [checks, setChecks] = useState<HygieneCheck[]>([]);
  const [temps, setTemps] = useState<TemperatureLog[]>([]);
  const [compliance, setCompliance] = useState<ComplianceRecord[]>([]);
  const [allergenTaggedCount, setAllergenTaggedCount] = useState(0);
  const [totalProducts, setTotalProducts] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyBatchId, setBusyBatchId] = useState<number | null>(null);
  const [wasteTargetId, setWasteTargetId] = useState<number | null>(null);

  const todayStr = new Date().toISOString().slice(0, 10);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const [batchRes, ingRes, chkRes, tmpRes, cmpRes, allRes, prodRes] = await Promise.all([
      supabase.from('batch_stock').select('batch_id, ingredient_id, expires_on, quantity, is_quarantined, quarantine_reason'),
      supabase.from('ingredients').select('id, name, unit, low_stock_level, track_stock').order('name'),
      supabase.from('hygiene_checks').select('*').order('created_at', { ascending: false }).limit(30),
      supabase.from('temperature_logs').select('*').order('logged_at', { ascending: false }).limit(30),
      supabase.from('compliance_records').select('*').order('expires_on', { ascending: true, nullsFirst: false }),
      supabase.from('product_allergens').select('product_id', { count: 'exact', head: true }),
      supabase.from('products').select('id', { count: 'exact', head: true }),
    ]);
    const err =
      batchRes.error || ingRes.error || chkRes.error || tmpRes.error || cmpRes.error;
    if (err) {
      setError(err.message);
    } else {
      setBatches((batchRes.data ?? []) as BatchStockRow[]);
      setIngredients((ingRes.data ?? []) as Ingredient[]);
      setChecks((chkRes.data ?? []) as HygieneCheck[]);
      setTemps((tmpRes.data ?? []) as TemperatureLog[]);
      setCompliance((cmpRes.data ?? []) as ComplianceRecord[]);
      setAllergenTaggedCount(allRes.count ?? 0);
      setTotalProducts(prodRes.count ?? 0);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const ingredientMap = useMemo(() => {
    const m = new Map<number, Ingredient>();
    for (const i of ingredients) m.set(i.id, i);
    return m;
  }, [ingredients]);

  const stats = useMemo(() => {
    const active = batches.filter((b) => b.quantity > 0);
    const quarantined = active.filter((b) => Boolean(b.is_quarantined));
    const usable = active.filter((b) => !b.is_quarantined);
    const expiredUsable = usable
      .filter((b) => {
        const d = daysUntilExpiry(b.expires_on);
        return d !== null && d < 0;
      })
      .sort((a, b) => (a.expires_on ?? '').localeCompare(b.expires_on ?? ''));
    const expiringSoon = usable
      .filter((b) => {
        const d = daysUntilExpiry(b.expires_on);
        return d !== null && d >= 0 && d <= EXPIRY_WARNING_DAYS;
      })
      .sort((a, b) => (a.expires_on ?? '').localeCompare(b.expires_on ?? ''));

    const checksToday = checks.filter((c) => c.check_date === todayStr).length;
    const failedChecks = checks.filter((c) => c.status === 'fail');
    const failedTemps = temps.filter((t) => !t.is_pass);

    const renewalsSoon = compliance.filter((r) => {
      const d = daysUntilExpiry(r.expires_on);
      return d !== null && d <= 30;
    });

    return {
      quarantined,
      expiredUsable,
      expiringSoon,
      checksToday,
      failedChecks,
      failedTemps,
      renewalsSoon,
    };
  }, [batches, checks, temps, compliance, todayStr]);

  async function handleQuarantine(batchId: number, name: string, quarantine: boolean) {
    if (!supabase) return;
    setBusyBatchId(batchId);
    setError(null);
    const { error: rpcErr } = await supabase.rpc('quarantine_batch', {
      p_batch_id: batchId,
      p_quarantine: quarantine,
      p_reason: quarantine ? 'QA hold — expired / unsafe batch' : null,
    });
    setBusyBatchId(null);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setNotice(
      quarantine
        ? `Quarantined ${name} Batch #${batchId} — Kitchen cannot deduct from it.`
        : `Released ${name} Batch #${batchId} back into usable stock.`,
    );
    await loadData();
  }

  async function handleEscalate(title: string, desc: string, cat: 'hygiene' | 'quality') {
    if (!supabase) return;
    setError(null);
    const { error: cErr } = await supabase.from('complaints').insert({
      title,
      description: desc,
      category: cat,
      priority: 'urgent',
    });
    if (cErr) {
      setError(cErr.message);
      return;
    }
    setNotice(`Escalated "${title}" as URGENT to General Manager Inbox.`);
  }

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      {/* Row 1: Single-line Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">
            Welcome{profile?.full_name ? `, ${profile.full_name}` : ''}
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            Quality &amp; Hygiene cockpit — FSSAI checks, CCP temps, batch quarantine &amp; allergen compliance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/hygiene"
            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-medium px-3 py-2 whitespace-nowrap"
          >
            <ClipboardCheck className="w-3.5 h-3.5" /> Hygiene &amp; Temps
          </Link>
          <Link
            to="/allergens"
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium px-3 py-2 whitespace-nowrap"
          >
            <Tag className="w-3.5 h-3.5 text-amber-600" /> Allergens ({allergenTaggedCount}/{totalProducts})
          </Link>
          <Link
            to="/compliance"
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-800 text-xs font-medium px-3 py-2 whitespace-nowrap"
          >
            <FileCheck2 className="w-3.5 h-3.5 text-teal-600" /> FSSAI Docs
          </Link>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            title="Refresh"
            className="inline-flex items-center justify-center rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 p-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-700" /> {notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-medium hover:underline">Dismiss</button>
        </div>
      )}
      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2">
          <AlertTriangle className="w-4 h-4" /> {error}
        </div>
      )}

      {/* Row 2: 4 Focused QA KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <Link to="/hygiene" className="bg-white border border-stone-200 hover:border-teal-400 rounded-2xl p-3.5 transition-colors">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Checks Today</span>
            <ShieldCheck className="w-4 h-4 text-teal-600" />
          </div>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.checksToday}</p>
          <p className="text-[11px] text-stone-500 mt-0.5">GMP / SSOP / pest sign-offs</p>
        </Link>

        <Link to="/hygiene" className="bg-white border border-stone-200 hover:border-red-300 rounded-2xl p-3.5 transition-colors">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Temp / CCP Fails</span>
            <Thermometer className={`w-4 h-4 ${stats.failedTemps.length > 0 ? 'text-red-600' : 'text-emerald-600'}`} />
          </div>
          <p className={`text-2xl font-semibold mt-1 ${stats.failedTemps.length > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {stats.failedTemps.length}
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5">{stats.failedChecks.length} GMP check fails logged</p>
        </Link>

        <Link to="/pantry" className="bg-white border border-stone-200 hover:border-red-300 rounded-2xl p-3.5 transition-colors">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Expired / Quarantined</span>
            <ShieldAlert className={`w-4 h-4 ${stats.expiredUsable.length > 0 ? 'text-red-600' : 'text-stone-400'}`} />
          </div>
          <p className={`text-2xl font-semibold mt-1 ${stats.expiredUsable.length > 0 ? 'text-red-700' : 'text-stone-900'}`}>
            {stats.expiredUsable.length}
            <span className="text-xs font-normal text-stone-500 ml-1.5">({stats.quarantined.length} locked)</span>
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5">{stats.expiringSoon.length} expiring within {EXPIRY_WARNING_DAYS}d</p>
        </Link>

        <Link to="/compliance" className="bg-white border border-stone-200 hover:border-amber-300 rounded-2xl p-3.5 transition-colors">
          <div className="flex items-center justify-between text-stone-500">
            <span className="text-xs font-medium">Renewals ≤30d</span>
            <FileCheck2 className={`w-4 h-4 ${stats.renewalsSoon.length > 0 ? 'text-amber-600' : 'text-teal-600'}`} />
          </div>
          <p className={`text-2xl font-semibold mt-1 ${stats.renewalsSoon.length > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {stats.renewalsSoon.length}
          </p>
          <p className="text-[11px] text-stone-500 mt-0.5">{compliance.length} FSSAI docs tracked</p>
        </Link>
      </div>

      {/* Row 3: Pinned Single-Viewport 2×2 Cockpit */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        {/* LEFT COLUMN */}
        <div className="flex flex-col gap-4 lg:min-h-0 lg:h-full overflow-hidden">
          {/* Top-Left: Food Safety Batch Actions */}
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-red-600" />
                Expired &amp; Quarantined Batches
              </h2>
              <Link to="/pantry" className="text-xs font-medium text-teal-700 hover:underline inline-flex items-center gap-1">
                Open Pantry <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {stats.expiredUsable.length === 0 && stats.quarantined.length === 0 && stats.expiringSoon.length === 0 ? (
                <div className="p-6 text-center text-xs text-emerald-800 bg-emerald-50/40">
                  Zero expired, locked, or expiring batches right now.
                </div>
              ) : (
                <>
                  {stats.expiredUsable.map((b) => {
                    const ing = ingredientMap.get(b.ingredient_id);
                    return (
                      <div key={`exp-${b.batch_id}`} className="px-4 py-2.5 bg-red-50/50 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-stone-900 truncate">
                            {ing?.name ?? 'Ingredient'} <span className="font-mono text-stone-400">#{b.batch_id}</span>
                          </p>
                          <p className="text-[11px] text-red-700">
                            {ing ? formatQuantity(b.quantity, ing.unit) : b.quantity} · Expired {b.expires_on}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyBatchId === b.batch_id}
                            onClick={() => handleQuarantine(b.batch_id, ing?.name ?? 'ingredient', true)}
                            className="rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium px-2.5 py-1"
                          >
                            Quarantine
                          </button>
                          <button
                            type="button"
                            onClick={() => setWasteTargetId(b.ingredient_id)}
                            className="rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 text-[11px] font-medium px-2 py-1"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {stats.quarantined.map((b) => {
                    const ing = ingredientMap.get(b.ingredient_id);
                    return (
                      <div key={`q-${b.batch_id}`} className="px-4 py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-stone-900 truncate">
                            {ing?.name ?? 'Ingredient'} <span className="font-mono text-stone-400">#{b.batch_id}</span>
                            <span className="ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] bg-red-100 text-red-800">Locked</span>
                          </p>
                          <p className="text-[11px] text-stone-500 truncate">{b.quarantine_reason ?? 'Quarantined'}</p>
                        </div>
                        <button
                          type="button"
                          disabled={busyBatchId === b.batch_id}
                          onClick={() => handleQuarantine(b.batch_id, ing?.name ?? 'ingredient', false)}
                          className="shrink-0 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 text-emerald-800 text-[11px] font-medium px-2.5 py-1"
                        >
                          Release
                        </button>
                      </div>
                    );
                  })}
                  {stats.expiringSoon.slice(0, 5).map((b) => {
                    const ing = ingredientMap.get(b.ingredient_id);
                    const d = daysUntilExpiry(b.expires_on);
                    return (
                      <div key={`s-${b.batch_id}`} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-stone-900 truncate">
                          {ing?.name ?? 'Ingredient'} <span className="font-mono text-stone-400">#{b.batch_id}</span>
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-100 text-amber-800">
                          {d === 0 ? 'Today' : `${d}d left`}
                        </span>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </div>

          {/* Bottom-Left: Compliance Renewals */}
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-teal-600" />
                FSSAI &amp; Compliance Renewals
              </h2>
              <Link to="/compliance" className="text-xs font-medium text-teal-700 hover:underline">Manage →</Link>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {compliance.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-xs text-stone-500">No FSSAI licenses, water tests, or pest-control logs added yet.</p>
                  <Link to="/compliance" className="inline-flex rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-medium px-3 py-1.5">
                    + Add Compliance Record
                  </Link>
                </div>
              ) : (
                compliance.slice(0, 6).map((r) => {
                  const d = daysUntilExpiry(r.expires_on);
                  return (
                    <div key={r.id} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-stone-900 truncate">{r.title}</p>
                        <p className="text-[11px] text-stone-500">{r.expires_on ? `Expires ${r.expires_on}` : 'No expiry'}</p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold whitespace-nowrap ${
                          d === null || d > 30
                            ? 'bg-emerald-100 text-emerald-800'
                            : d >= 0
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {d === null ? 'OK' : d < 0 ? 'Expired' : d <= 30 ? `${d}d left` : 'Valid'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN */}
        <div className="flex flex-col gap-4 lg:min-h-0 lg:h-full overflow-hidden">
          {/* Top-Right: Failed Checks & Escalations */}
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <MessageSquareWarning className="w-4 h-4 text-amber-600" />
                Failed Checks &amp; GM Escalations
              </h2>
              <Link to="/complaints" className="text-xs font-medium text-teal-700 hover:underline">Complaints →</Link>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {stats.failedChecks.length === 0 && stats.failedTemps.length === 0 ? (
                <div className="p-6 text-center text-xs text-emerald-800 bg-emerald-50/40">
                  All logged hygiene &amp; temperature checks passed.
                </div>
              ) : (
                <>
                  {stats.failedTemps.slice(0, 4).map((t) => (
                    <div key={`ft-${t.id}`} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs bg-red-50/40">
                      <div className="min-w-0">
                        <p className="font-semibold text-stone-900 truncate">Temp Fail: {t.zone_name}</p>
                        <p className="text-[11px] text-red-700">{t.reading_value} {t.unit} · {t.corrective_action ?? 'Out of range'}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleEscalate(
                            `CCP Fail: ${t.zone_name}`,
                            `Reading ${t.reading_value} ${t.unit}. Corrective action: ${t.corrective_action ?? 'Urgent follow-up needed.'}`,
                            'quality',
                          )
                        }
                        className="shrink-0 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium px-2.5 py-1"
                      >
                        Urgent → GM
                      </button>
                    </div>
                  ))}
                  {stats.failedChecks.slice(0, 4).map((c) => (
                    <div key={`fc-${c.id}`} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-stone-900 truncate">{c.checkpoint}</p>
                        <p className="text-[11px] text-stone-500 truncate">{c.corrective_action ?? c.zone}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleEscalate(
                            `Hygiene Fail: ${c.checkpoint}`,
                            `Zone: ${c.zone} (${c.shift}). ${c.corrective_action ?? ''}`,
                            'hygiene',
                          )
                        }
                        className="shrink-0 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-medium px-2.5 py-1"
                      >
                        Send → GM
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>

          {/* Bottom-Right: Recent Hygiene & Temp Activity */}
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between shrink-0">
              <h2 className="font-semibold text-sm text-stone-900">Today&apos;s Hygiene &amp; CCP Feed</h2>
              <Link to="/hygiene" className="text-xs font-medium text-teal-700 hover:underline">+ Log Check</Link>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {checks.length === 0 && temps.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <p className="text-xs text-stone-500">No checks logged yet today.</p>
                  <Link to="/hygiene" className="inline-flex rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-medium px-3 py-1.5">
                    Open Daily GMP Checklist
                  </Link>
                </div>
              ) : (
                <>
                  {temps.slice(0, 4).map((t) => (
                    <div key={`rt-${t.id}`} className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-stone-900 truncate">{t.zone_name} · {t.reading_value} {t.unit}</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${t.is_pass ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                        {t.is_pass ? 'TEMP OK' : 'TEMP FAIL'}
                      </span>
                    </div>
                  ))}
                  {checks.slice(0, 6).map((c) => (
                    <div key={`rc-${c.id}`} className="px-4 py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-stone-900 truncate">{c.checkpoint} ({c.shift})</span>
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${c.status === 'pass' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                        {c.status}
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {wasteTargetId !== null && (
        <WasteModal
          ingredients={ingredients}
          batches={batches}
          initialIngredientId={wasteTargetId}
          onClose={() => setWasteTargetId(null)}
          onSaved={async (msg) => {
            setWasteTargetId(null);
            setNotice(msg);
            await loadData();
          }}
        />
      )}
    </div>
  );
}
