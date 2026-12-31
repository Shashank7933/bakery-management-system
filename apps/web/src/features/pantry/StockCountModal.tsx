import { useEffect, useState, type FormEvent } from 'react';
import { ClipboardCheck, X } from 'lucide-react';
import { formatQuantity, type Ingredient, type IngredientUnit } from '@bakery/shared';
import { supabase } from '@/lib/supabase';

type EntryUnit = 'g' | 'kg' | 'ml' | 'L' | 'pcs';

function getUnitOptions(baseUnit: IngredientUnit): EntryUnit[] {
  if (baseUnit === 'g') return ['kg', 'g'];
  if (baseUnit === 'ml') return ['L', 'ml'];
  return ['pcs'];
}

function toBaseQty(value: number, unit: EntryUnit): number {
  if (unit === 'kg' || unit === 'L') return value * 1000;
  return value;
}

const REASON_PRESETS = [
  'Scale variance',
  'Spillage / dropped',
  'Damaged packaging',
  'Missing / unrecorded usage',
  'Expired discard',
  'Found extra stock',
];

interface StockCountModalProps {
  ingredient: Ingredient;
  systemUsableQty: number;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function StockCountModal({
  ingredient,
  systemUsableQty,
  onClose,
  onSaved,
}: StockCountModalProps) {
  const unitOptions = getUnitOptions(ingredient.unit);
  const [entryUnit, setEntryUnit] = useState<EntryUnit>(unitOptions[0]);
  const [counted, setCounted] = useState(() => {
    const val = unitOptions[0] === 'kg' || unitOptions[0] === 'L'
      ? systemUsableQty / 1000
      : systemUsableQty;
    return String(Number(val.toFixed(3)));
  });
  const [preset, setPreset] = useState(REASON_PRESETS[0]);
  const [extraNote, setExtraNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rawNum = Number(counted);
  const countedBase = Number.isFinite(rawNum) && rawNum >= 0 ? toBaseQty(rawNum, entryUnit) : null;
  const diff = countedBase !== null ? countedBase - systemUsableQty : null;

  useEffect(() => {
    const val = entryUnit === 'kg' || entryUnit === 'L' ? systemUsableQty / 1000 : systemUsableQty;
    setCounted(String(Number(val.toFixed(3))));
  }, [entryUnit, systemUsableQty]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || countedBase === null) {
      setError('Enter a valid counted quantity (0 or greater).');
      return;
    }

    const reasonText = extraNote.trim() ? `${preset}: ${extraNote.trim()}` : preset;
    if (!reasonText.trim()) {
      setError('Please select or enter a variance reason.');
      return;
    }

    setSaving(true);
    setError(null);
    const { data: appliedDiff, error: rpcErr } = await supabase.rpc('reconcile_stock_count', {
      p_ingredient_id: ingredient.id,
      p_counted_qty: countedBase,
      p_reason_note: reasonText,
    });
    setSaving(false);

    if (rpcErr) {
      setError(rpcErr.message);
      return;
    }

    const d = Number(appliedDiff ?? 0);
    if (d === 0) {
      onSaved(`${ingredient.name} matches system stock (${formatQuantity(systemUsableQty, ingredient.unit)}). No adjustment needed.`);
    } else {
      const sign = d > 0 ? '+' : '';
      onSaved(
        `Reconciled ${ingredient.name}: ${sign}${formatQuantity(d, ingredient.unit)} (${reasonText}).`,
      );
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-modal overflow-hidden">
        <div className="flex items-start justify-between gap-2 px-5 py-4 border-b border-stone-200">
          <div>
            <h2 className="font-semibold text-stone-900 inline-flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-bakery-600" />
              Physical Stock Count
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Compare shelf quantity of <strong>{ingredient.name}</strong> vs usable system stock.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-stone-400 hover:text-stone-700"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl bg-stone-50 border border-stone-200 p-3 flex items-center justify-between text-sm">
            <span className="text-stone-600">Current usable stock</span>
            <span className="font-semibold text-stone-900">
              {formatQuantity(systemUsableQty, ingredient.unit)}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-sm font-medium text-stone-700 mb-1">
                Physical count
              </label>
              <input
                type="number"
                required
                min="0"
                step="any"
                value={counted}
                onChange={(e) => setCounted(e.target.value)}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Unit</label>
              <select
                value={entryUnit}
                onChange={(e) => setEntryUnit(e.target.value as EntryUnit)}
                className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
              >
                {unitOptions.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {diff !== null && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center justify-between ${
                diff === 0
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : diff > 0
                    ? 'bg-sky-50 border-sky-200 text-sky-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <span>Adjustment to record</span>
              <strong className="text-sm">
                {diff === 0
                  ? 'No variance (0)'
                  : `${diff > 0 ? '+' : ''}${formatQuantity(diff, ingredient.unit)}`}
              </strong>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">
              Mandatory audit reason
            </label>
            <select
              value={preset}
              onChange={(e) => setPreset(e.target.value)}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            >
              {REASON_PRESETS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-600 mb-1">
              Additional details (optional)
            </label>
            <input
              type="text"
              value={extraNote}
              onChange={(e) => setExtraNote(e.target.value)}
              placeholder="e.g. Torn 1kg sack during morning shift"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || countedBase === null}
              className="rounded-lg bg-stone-900 hover:bg-stone-800 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white"
            >
              {saving ? 'Reconciling...' : 'Apply Stock Count'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
