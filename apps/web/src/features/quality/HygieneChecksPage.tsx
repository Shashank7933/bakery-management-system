import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  MessageSquareWarning,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  XCircle,
} from 'lucide-react';
import {
  daysUntilExpiry,
  formatQuantity,
  type BatchInspection,
  type BatchInspectionStatus,
  type BatchStockRow,
  type EquipmentType,
  type HygieneCheck,
  type HygieneShift,
  type HygieneStatus,
  type Ingredient,
  type TemperatureLog,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface TemplateItem {
  zone: string;
  checkpoint: string;
  standard: string;
}

const CHECKLIST_TEMPLATES: TemplateItem[] = [
  { zone: 'Personal Hygiene', checkpoint: 'Staff attire & hairnets', standard: 'Clean aprons, hair/beard covered, no jewelry, trimmed nails' },
  { zone: 'Personal Hygiene', checkpoint: 'Health & handwashing', standard: 'No illness/open cuts; blue plasters; handwash & sanitize' },
  { zone: 'Receiving & Storage', checkpoint: 'Dry stores & flour sacks', standard: 'Zero pests, moisture, lumps, or torn bags; FIFO followed' },
  { zone: 'Equipment & SSOP', checkpoint: 'Mixers, proofers & ovens', standard: 'Cleaned & sanitized with food-grade sanitizer' },
  { zone: 'Allergen Control', checkpoint: 'Utensil segregation', standard: 'Dedicated scoops for Dairy, Nuts, Egg & Gluten lines' },
  { zone: 'Pest & Facility', checkpoint: 'Traps, screens & drains', standard: 'Fly traps/air curtains OK; zero standing water or pests' },
];

const EQUIP_PRESETS: Record<EquipmentType, { label: string; unit: string; min: number | null; max: number | null; hint: string }> = {
  chiller: { label: 'Chiller / Dairy Fridge', unit: '°C', min: 0, max: 4, hint: '0°C to 4°C' },
  freezer: { label: 'Deep Freezer', unit: '°C', min: null, max: -18, hint: '≤ -18°C' },
  oven_core: { label: 'Baked Bread Core Temp', unit: '°C', min: 98, max: null, hint: '≥ 98°C' },
  cooling_room: { label: 'Cooling Rack Zone', unit: '°C', min: 15, max: 26, hint: '15°C to 26°C' },
  metal_detector: { label: 'Metal Detector Test (1=Pass, 0=Fail)', unit: 'flag', min: 1, max: 1, hint: '1 = Passed Fe/Non-Fe/SS' },
  calibration: { label: 'Weighing Scale / Probe Check (1=OK)', unit: 'flag', min: 1, max: 1, hint: '1 = Calibrated OK' },
};

type QaTab = 'checklist' | 'temps' | 'inspections';

interface InspectionRow extends BatchInspection {
  batches: {
    id: number;
    expires_on: string | null;
    ingredients: { name: string; unit: 'g' | 'ml' | 'pcs' } | null;
  } | null;
}

export function HygieneChecksPage() {
  const { canManageQuality } = useAuth();
  const [tab, setTab] = useState<QaTab>('checklist');
  const [shift, setShift] = useState<HygieneShift>('morning');

  const [checks, setChecks] = useState<HygieneCheck[]>([]);
  const [temps, setTemps] = useState<TemperatureLog[]>([]);
  const [inspections, setInspections] = useState<InspectionRow[]>([]);
  const [batches, setBatches] = useState<BatchStockRow[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Corrective action notes per template checkpoint
  const [actionDrafts, setActionDrafts] = useState<Record<string, string>>({});

  // Temp form
  const [equipType, setEquipType] = useState<EquipmentType>('chiller');
  const [zoneName, setZoneName] = useState('Dairy Chiller #1');
  const [readingVal, setReadingVal] = useState('');
  const [tempNote, setTempNote] = useState('');

  // Batch inspection form
  const [inspBatchId, setInspBatchId] = useState('');
  const [inspStatus, setInspStatus] = useState<BatchInspectionStatus>('pass');
  const [pestFree, setPestFree] = useState(true);
  const [packIntact, setPackIntact] = useState(true);
  const [tempOk, setTempOk] = useState(true);
  const [labelOk, setLabelOk] = useState(true);
  const [inspNote, setInspNote] = useState('');
  const [inspAction, setInspAction] = useState('');

  const todayStr = new Date().toISOString().slice(0, 10);

  const loadData = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const [chkRes, tmpRes, inspRes, batchRes, ingRes] = await Promise.all([
      supabase.from('hygiene_checks').select('*').order('created_at', { ascending: false }).limit(80),
      supabase.from('temperature_logs').select('*').order('logged_at', { ascending: false }).limit(50),
      supabase
        .from('batch_inspections')
        .select('*, batches(id, expires_on, ingredients(name, unit))')
        .order('inspected_at', { ascending: false })
        .limit(40),
      supabase.from('batch_stock').select('batch_id, ingredient_id, expires_on, quantity, is_quarantined, quarantine_reason'),
      supabase.from('ingredients').select('id, name, unit, low_stock_level, track_stock').order('name'),
    ]);
    const err = chkRes.error || tmpRes.error || inspRes.error || batchRes.error || ingRes.error;
    if (err) {
      setError(err.message);
    } else {
      setChecks((chkRes.data ?? []) as HygieneCheck[]);
      setTemps((tmpRes.data ?? []) as TemperatureLog[]);
      setInspections((inspRes.data ?? []) as unknown as InspectionRow[]);
      const active = ((batchRes.data ?? []) as BatchStockRow[]).filter((b) => b.quantity > 0);
      setBatches(active);
      setIngredients((ingRes.data ?? []) as Ingredient[]);
      setInspBatchId((prev) => (prev && active.some((b) => String(b.batch_id) === prev) ? prev : active[0] ? String(active[0].batch_id) : ''));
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

  const todayShiftChecks = useMemo(
    () => checks.filter((c) => c.check_date === todayStr && c.shift === shift),
    [checks, todayStr, shift],
  );

  const stats = useMemo(() => {
    const todayChecks = checks.filter((c) => c.check_date === todayStr);
    const todayFails = todayChecks.filter((c) => c.status === 'fail').length;
    const tempFails = temps.filter((t) => !t.is_pass).length;
    const qaHolds = inspections.filter((i) => i.status === 'fail' || i.status === 'hold').length;
    return { todayChecks: todayChecks.length, todayFails, tempFails, qaHolds };
  }, [checks, temps, inspections, todayStr]);

  async function logCheckpoint(tpl: TemplateItem, status: HygieneStatus) {
    if (!supabase || !canManageQuality) return;
    const key = `${tpl.zone}-${tpl.checkpoint}`;
    const action = actionDrafts[key]?.trim() || null;
    if (status === 'fail' && !action) {
      setError(`Add a quick corrective action note before marking "${tpl.checkpoint}" as Fail.`);
      return;
    }
    setBusyKey(key);
    setError(null);
    const { error: insErr } = await supabase.from('hygiene_checks').insert({
      check_date: todayStr,
      shift,
      zone: tpl.zone,
      checkpoint: tpl.checkpoint,
      standard_text: tpl.standard,
      status,
      corrective_action: action,
    });
    setBusyKey(null);
    if (insErr) {
      setError(insErr.message);
      return;
    }
    setNotice(`Logged ${tpl.checkpoint} (${shift}) as ${status === 'pass' ? 'Pass' : status === 'fail' ? 'Fail' : status}.`);
    setActionDrafts((prev) => ({ ...prev, [key]: '' }));
    await loadData();
  }

  async function escalateToGm(title: string, description: string, category: 'hygiene' | 'quality' = 'hygiene') {
    if (!supabase) return;
    setError(null);
    const { error: cErr } = await supabase.from('complaints').insert({
      title,
      description,
      category,
      priority: 'urgent',
    });
    if (cErr) {
      setError(cErr.message);
      return;
    }
    setNotice(`Escalated "${title}" as an URGENT complaint to the General Manager Inbox.`);
  }

  async function handleLogTemp(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !canManageQuality) return;
    const num = Number(readingVal);
    if (!Number.isFinite(num)) {
      setError('Enter a valid numeric reading.');
      return;
    }
    const preset = EQUIP_PRESETS[equipType];
    const wouldFail =
      (preset.min !== null && num < preset.min) || (preset.max !== null && num > preset.max);
    if (wouldFail && !tempNote.trim()) {
      setError(`Reading is outside safe limit (${preset.hint}). Add a corrective action note.`);
      return;
    }
    setBusyKey('temp');
    setError(null);
    const { error: insErr } = await supabase.from('temperature_logs').insert({
      zone_name: zoneName.trim() || preset.label,
      equipment_type: equipType,
      reading_value: num,
      unit: preset.unit,
      min_limit: preset.min,
      max_limit: preset.max,
      is_pass: !wouldFail,
      corrective_action: tempNote.trim() || null,
    });
    setBusyKey(null);
    if (insErr) {
      setError(insErr.message);
      return;
    }
    setReadingVal('');
    setTempNote('');
    setNotice(
      wouldFail
        ? `Logged out-of-range reading (${num} ${preset.unit}) — consider escalating to GM.`
        : `Logged ${zoneName}: ${num} ${preset.unit} (Pass).`,
    );
    await loadData();
  }

  async function handleRecordInspection(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !inspBatchId) return;
    setBusyKey('insp');
    setError(null);
    const { error: rpcErr } = await supabase.rpc('record_batch_inspection', {
      p_batch_id: Number(inspBatchId),
      p_status: inspStatus,
      p_pest_free: pestFree,
      p_pack_intact: packIntact,
      p_temp_ok: tempOk,
      p_label_ok: labelOk,
      p_checks_note: inspNote.trim() || null,
      p_corrective_action: inspAction.trim() || null,
    });
    setBusyKey(null);
    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }
    setInspNote('');
    setInspAction('');
    setNotice(
      inspStatus === 'pass'
        ? `Batch #${inspBatchId} passed QA inspection.`
        : `Batch #${inspBatchId} marked ${inspStatus === 'hold' ? 'Hold' : 'Fail'} and automatically quarantined from Kitchen FEFO.`,
    );
    await loadData();
  }

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-ink-secondary" strokeWidth={1.5} />
            Hygiene, HACCP &amp; Batch QA
          </h1>
          <p className="text-xs text-stone-500 mt-0.5">
            {canManageQuality
              ? 'Daily GMP checklists, cold-chain / baking CCP temperatures, and receiving inspections (auto-quarantine on fail).'
              : 'Read-only food-safety audit log for General Manager / Executive review.'}
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 text-stone-700 text-xs font-medium px-3 py-2"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Checks Logged Today</p>
          <p className="text-2xl font-semibold text-stone-900 mt-1">{stats.todayChecks}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">GMP Fails Today</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.todayFails > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {stats.todayFails}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Temp / CCP Failures</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.tempFails > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {stats.tempFails}
          </p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">QA Holds / Fails</p>
          <p className={`text-2xl font-semibold mt-1 ${stats.qaHolds > 0 ? 'text-amber-700' : 'text-stone-900'}`}>
            {stats.qaHolds}
          </p>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-xs text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="font-medium hover:underline">Dismiss</button>
        </div>
      )}

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Tabs */}
      <div className="inline-flex flex-wrap rounded-xl border border-stone-200 bg-white p-1 self-start shrink-0">
        {(
          [
            ['checklist', 'Daily GMP Checklist', ClipboardCheck],
            ['temps', 'Temperature & CCP Logs', Thermometer],
            ['inspections', 'Batch QA Inspections', ShieldAlert],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ledger-press ${
              tab === id ? 'bg-accent-soft text-accent border border-accent/15' : 'text-ink-secondary hover:text-ink border border-transparent'
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* TAB 1: Daily GMP Checklist */}
      {tab === 'checklist' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
          <div className="lg:col-span-7 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <h2 className="font-semibold text-sm text-stone-900">FSSAI / GMP Checkpoints ({todayStr})</h2>
              <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5 text-xs font-medium">
                {(['morning', 'midday', 'closing'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setShift(s)}
                    className={`px-2.5 py-1 rounded-md capitalize transition-colors ${
                      shift === s ? 'bg-surface text-accent shadow-card' : 'text-ink-secondary'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {CHECKLIST_TEMPLATES.map((tpl) => {
                const key = `${tpl.zone}-${tpl.checkpoint}`;
                const latest = todayShiftChecks.find((c) => c.checkpoint === tpl.checkpoint);
                return (
                  <div key={key} className="p-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-ink-muted">{tpl.zone}</p>
                        <p className="text-sm font-semibold text-stone-900">{tpl.checkpoint}</p>
                        <p className="text-xs text-stone-500 mt-0.5">{tpl.standard}</p>
                      </div>
                      {latest && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${
                            latest.status === 'pass'
                              ? 'bg-emerald-100 text-emerald-800'
                              : latest.status === 'fail'
                                ? 'bg-red-100 text-red-800'
                                : 'bg-stone-100 text-stone-600'
                          }`}
                        >
                          {latest.status}
                        </span>
                      )}
                    </div>
                    {canManageQuality && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={actionDrafts[key] ?? ''}
                          onChange={(e) => setActionDrafts((p) => ({ ...p, [key]: e.target.value }))}
                          placeholder="Note / corrective action (required if Fail)..."
                          className="flex-1 min-w-[180px] rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-accent/25"
                        />
                        <button
                          type="button"
                          disabled={busyKey === key}
                          onClick={() => logCheckpoint(tpl, 'pass')}
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium px-3 py-1.5"
                        >
                          Pass
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === key}
                          onClick={() => logCheckpoint(tpl, 'fail')}
                          className="rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium px-3 py-1.5"
                        >
                          Fail
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 shrink-0">
              <h2 className="font-semibold text-sm text-stone-900">Recent Check Sign-Offs</h2>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {checks.length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-500">No hygiene checks logged yet.</div>
              ) : (
                checks.slice(0, 25).map((c) => (
                  <div key={c.id} className="px-4 py-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-stone-900 truncate">{c.checkpoint}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${
                          c.status === 'pass' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                    <p className="text-xs text-stone-500 capitalize">
                      {c.shift} · {c.check_date} · {c.checked_by_name ?? 'QA'}
                    </p>
                    {c.corrective_action && (
                      <p className="text-xs text-stone-700 bg-stone-50 rounded px-2 py-1">{c.corrective_action}</p>
                    )}
                    {c.status === 'fail' && canManageQuality && (
                      <button
                        type="button"
                        onClick={() =>
                          escalateToGm(
                            `Hygiene Fail: ${c.checkpoint}`,
                            `Zone: ${c.zone} (${c.shift}, ${c.check_date}). Corrective action / issue: ${c.corrective_action ?? 'Needs immediate attention.'}`,
                            'hygiene',
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:underline pt-0.5"
                      >
                        <MessageSquareWarning className="w-3 h-3" /> Escalate Urgent → GM
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Temperature & CCP Logs */}
      {tab === 'temps' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
          {canManageQuality && (
            <form onSubmit={handleLogTemp} className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 space-y-4 self-start">
              <div>
                <h2 className="font-semibold text-sm text-stone-900">Log Temperature / CCP Check</h2>
                <p className="text-xs text-stone-500 mt-0.5">Pass/Fail is enforced server-side against HACCP safe limits.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Checkpoint type</label>
                <select
                  value={equipType}
                  onChange={(e) => {
                    const next = e.target.value as EquipmentType;
                    setEquipType(next);
                    setZoneName(EQUIP_PRESETS[next].label);
                  }}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  {(Object.keys(EQUIP_PRESETS) as EquipmentType[]).map((k) => (
                    <option key={k} value={k}>
                      {EQUIP_PRESETS[k].label} ({EQUIP_PRESETS[k].hint})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Zone / Equipment name</label>
                <input
                  type="text"
                  required
                  value={zoneName}
                  onChange={(e) => setZoneName(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Reading ({EQUIP_PRESETS[equipType].unit}) · Safe limit: {EQUIP_PRESETS[equipType].hint}
                </label>
                <input
                  type="number"
                  required
                  step="any"
                  value={readingVal}
                  onChange={(e) => setReadingVal(e.target.value)}
                  placeholder={equipType === 'freezer' ? '-19' : equipType === 'oven_core' ? '99' : equipType === 'chiller' ? '3.5' : '1'}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Note / corrective action (required if Fail)</label>
                <input
                  type="text"
                  value={tempNote}
                  onChange={(e) => setTempNote(e.target.value)}
                  placeholder="e.g. Door seal checked; technician called"
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={busyKey === 'temp'}
                className="w-full rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-sm font-medium py-2.5 ledger-press"
              >
                {busyKey === 'temp' ? 'Saving...' : 'Save Reading'}
              </button>
            </form>
          )}

          <div className={`${canManageQuality ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 overflow-hidden`}>
            <div className="px-4 py-3 border-b border-stone-200 shrink-0">
              <h2 className="font-semibold text-sm text-stone-900">Temperature &amp; CCP History</h2>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {temps.length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-500">No temperature or CCP logs recorded yet.</div>
              ) : (
                temps.map((t) => (
                  <div key={t.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-stone-900">{t.zone_name}</p>
                      <p className="text-xs text-stone-500">
                        {new Date(t.logged_at).toLocaleString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {t.logged_by_name ?? 'QA'}
                        {t.corrective_action ? ` · ${t.corrective_action}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-stone-900">
                        {t.reading_value} {t.unit}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${t.is_pass ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                        {t.is_pass ? 'Pass' : 'Fail'}
                      </span>
                      {!t.is_pass && canManageQuality && (
                        <button
                          type="button"
                          onClick={() =>
                            escalateToGm(
                              `CCP Temp Fail: ${t.zone_name}`,
                              `Reading: ${t.reading_value} ${t.unit} (out of HACCP safe limit). Action: ${t.corrective_action ?? 'Needs urgent attention.'}`,
                              'quality',
                            )
                          }
                          className="text-xs font-medium text-red-700 hover:underline"
                        >
                          Escalate
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Batch QA Inspections */}
      {tab === 'inspections' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
          {canManageQuality && (
            <form onSubmit={handleRecordInspection} className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-5 space-y-4 self-start">
              <div>
                <h2 className="font-semibold text-sm text-stone-900">Inspect Pantry Batch</h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Marking <strong>Hold</strong> or <strong>Fail</strong> automatically quarantines the batch so Kitchen cannot bake with it.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Active batch</label>
                <select
                  required
                  value={inspBatchId}
                  onChange={(e) => setInspBatchId(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
                >
                  {batches.map((b) => {
                    const ing = ingredientMap.get(b.ingredient_id);
                    const d = daysUntilExpiry(b.expires_on);
                    return (
                      <option key={b.batch_id} value={b.batch_id}>
                        Batch #{b.batch_id} — {ing?.name ?? 'Ingredient'} ({ing ? formatQuantity(b.quantity, ing.unit) : b.quantity}){d !== null && d < 0 ? ' [EXPIRED]' : ''}{b.is_quarantined ? ' [LOCKED]' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  ['Pest-free', pestFree, setPestFree],
                  ['Packaging intact', packIntact, setPackIntact],
                  ['Storage temp OK', tempOk, setTempOk],
                  ['Label / expiry clear', labelOk, setLabelOk],
                ].map(([label, checked, setter]) => (
                  <label key={label as string} className="flex items-center gap-2 rounded-lg border border-stone-200 px-3 py-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked as boolean}
                      onChange={(e) => (setter as (v: boolean) => void)(e.target.checked)}
                      className="rounded border-stone-300 text-accent"
                    />
                    {label as string}
                  </label>
                ))}
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">Decision</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['pass', 'hold', 'fail'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setInspStatus(st)}
                      className={`py-2 rounded-lg text-xs font-medium capitalize border ${
                        inspStatus === st
                          ? st === 'pass'
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : st === 'hold'
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-red-600 text-white border-red-600'
                          : 'bg-white text-stone-600 border-stone-300'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="text"
                value={inspNote}
                onChange={(e) => setInspNote(e.target.value)}
                placeholder="Observation notes (optional)"
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm"
              />
              {inspStatus !== 'pass' && (
                <input
                  type="text"
                  required
                  value={inspAction}
                  onChange={(e) => setInspAction(e.target.value)}
                  placeholder="Quarantine / supplier return reason (required)"
                  className="w-full rounded-lg border border-red-300 px-3 py-2 text-sm"
                />
              )}
              <button
                type="submit"
                disabled={busyKey === 'insp' || !inspBatchId}
                className="w-full rounded-lg bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-sm font-medium py-2.5"
              >
                {busyKey === 'insp' ? 'Recording...' : inspStatus === 'pass' ? 'Record Pass' : 'Record & Quarantine Batch'}
              </button>
            </form>
          )}

          <div className={`${canManageQuality ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white border border-stone-200 rounded-2xl flex flex-col lg:min-h-0 overflow-hidden`}>
            <div className="px-4 py-3 border-b border-stone-200 shrink-0">
              <h2 className="font-semibold text-sm text-stone-900">Batch QA Inspection Log</h2>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {inspections.length === 0 ? (
                <div className="p-6 text-center text-xs text-stone-500">No batch QA inspections logged yet.</div>
              ) : (
                inspections.map((i) => (
                  <div key={i.id} className="px-4 py-3 flex items-start justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <p className="font-semibold text-stone-900">
                        Batch #{i.batch_id} — {i.batches?.ingredients?.name ?? 'Ingredient'}
                      </p>
                      <p className="text-xs text-stone-500">
                        {new Date(i.inspected_at).toLocaleString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} · {i.inspected_by_name ?? 'QA'}
                      </p>
                      <div className="flex flex-wrap gap-1 text-xs">
                        {[
                          ['Pest-free', i.pest_free],
                          ['Pack OK', i.pack_intact],
                          ['Temp OK', i.temp_ok],
                          ['Label OK', i.label_ok],
                        ].map(([lbl, ok]) => (
                          <span key={lbl as string} className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded ${ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-800'}`}>
                            {ok ? <CheckCircle2 className="w-2.5 h-2.5" /> : <XCircle className="w-2.5 h-2.5" />}
                            {lbl as string}
                          </span>
                        ))}
                      </div>
                      {(i.corrective_action || i.checks_note) && (
                        <p className="text-xs text-stone-700">{i.corrective_action ?? i.checks_note}</p>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize shrink-0 ${
                        i.status === 'pass'
                          ? 'bg-emerald-100 text-emerald-800'
                          : i.status === 'hold'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-red-100 text-red-800'
                      }`}
                    >
                      {i.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
