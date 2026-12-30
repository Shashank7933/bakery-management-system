import { useEffect, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import {
  formatQuantity,
  INGREDIENT_UNITS,
  type BatchStockRow,
  type Ingredient,
  type IngredientUnit,
  type Supplier,
} from '@bakery/shared';
import { supabase } from '@/lib/supabase';

type EntryUnit = 'g' | 'kg' | 'ml' | 'L' | 'pcs';

function getUnitOptions(baseUnit: IngredientUnit): EntryUnit[] {
  if (baseUnit === 'g') return ['kg', 'g'];
  if (baseUnit === 'ml') return ['L', 'ml'];
  return ['pcs'];
}

function toBaseQuantity(value: number, entryUnit: EntryUnit): number {
  if (entryUnit === 'kg' || entryUnit === 'L') return value * 1000;
  return value;
}

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

function ModalShell({ title, subtitle, onClose, children }: ModalShellProps) {
  return (
    <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-modal overflow-hidden">
        <div className="flex items-start justify-between gap-2 px-5 py-4 border-b border-stone-200">
          <div>
            <h2 className="font-semibold text-stone-900">{title}</h2>
            {subtitle && <p className="text-xs text-stone-500 mt-0.5">{subtitle}</p>}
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
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

interface StockInModalProps {
  ingredients: Ingredient[];
  suppliers: Supplier[];
  initialIngredientId?: number | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function StockInModal({
  ingredients,
  suppliers,
  initialIngredientId,
  onClose,
  onSaved,
}: StockInModalProps) {
  const tracked = ingredients.filter((i) => i.track_stock);
  const defaultIng =
    tracked.find((i) => i.id === initialIngredientId) ?? tracked[0] ?? null;

  const [ingredientId, setIngredientId] = useState<string>(defaultIng ? String(defaultIng.id) : '');
  const [supplierId, setSupplierId] = useState('');
  const [amount, setAmount] = useState('');
  const [entryUnit, setEntryUnit] = useState<EntryUnit>(
    defaultIng ? getUnitOptions(defaultIng.unit)[0] : 'g',
  );
  const [receivedOn, setReceivedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [expiresOn, setExpiresOn] = useState('');
  const [costPerBaseUnit, setCostPerBaseUnit] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedIng = tracked.find((i) => String(i.id) === ingredientId) ?? null;

  useEffect(() => {
    if (selectedIng) {
      const options = getUnitOptions(selectedIng.unit);
      if (!options.includes(entryUnit)) {
        setEntryUnit(options[0]);
      }
    }
  }, [selectedIng, entryUnit]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !selectedIng) return;

    const rawAmount = Number(amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      setError('Enter a valid quantity greater than 0.');
      return;
    }

    const baseQty = toBaseQuantity(rawAmount, entryUnit);
    const parsedCost = costPerBaseUnit.trim() ? Number(costPerBaseUnit) : null;
    if (parsedCost !== null && (!Number.isFinite(parsedCost) || parsedCost < 0)) {
      setError('Cost per unit must be 0 or greater.');
      return;
    }

    if (expiresOn && expiresOn < receivedOn) {
      setError('Expiry date cannot be earlier than the received date.');
      return;
    }

    setSaving(true);
    setError(null);

    const { data: batch, error: batchError } = await supabase
      .from('batches')
      .insert({
        ingredient_id: selectedIng.id,
        supplier_id: supplierId ? Number(supplierId) : null,
        received_on: receivedOn,
        expires_on: expiresOn || null,
        cost_per_unit: parsedCost,
      })
      .select('id')
      .single();

    if (batchError || !batch) {
      setError(batchError?.message ?? 'Could not create batch.');
      setSaving(false);
      return;
    }

    const { error: moveError } = await supabase.from('stock_movements').insert({
      batch_id: batch.id,
      quantity: baseQty,
      reason: 'purchase',
    });

    if (moveError) {
      setError(moveError.message);
      setSaving(false);
      return;
    }

    setSaving(false);
    onSaved(`Added ${formatQuantity(baseQty, selectedIng.unit)} of ${selectedIng.name}.`);
  }

  return (
    <ModalShell
      title="Stock In (New Batch)"
      subtitle="Creates a tracked batch with expiry date and logs a purchase movement."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-stone-700 mb-1">Ingredient</label>
          <select
            required
            value={ingredientId}
            onChange={(e) => setIngredientId(e.target.value)}
            className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
          >
            {tracked.map((ing) => (
              <option key={ing.id} value={ing.id}>
                {ing.name} ({ing.unit})
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="col-span-2">
            <label className="block text-sm font-medium text-stone-700 mb-1">Quantity received</label>
            <input
              type="number"
              required
              min="0.01"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 50"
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
              {(selectedIng ? getUnitOptions(selectedIng.unit) : ['g']).map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Received on</label>
            <input
              type="date"
              required
              value={receivedOn}
              onChange={(e) => setReceivedOn(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Expires on</label>
            <input
              type="date"
              value={expiresOn}
              onChange={(e) => setExpiresOn(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Supplier (optional)</label>
            <select
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            >
              <option value="">None</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">
              Cost / {selectedIng?.unit ?? 'unit'} (₹)
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={costPerBaseUnit}
              onChange={(e) => setCostPerBaseUnit(e.target.value)}
              placeholder="Optional"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </div>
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
            disabled={saving || !selectedIng}
            className="rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white"
          >
            {saving ? 'Saving...' : 'Add stock'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

interface WasteModalProps {
  ingredients: Ingredient[];
  batches: BatchStockRow[];
  initialIngredientId?: number | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function WasteModal({
  ingredients,
  batches,
  initialIngredientId,
  onClose,
  onSaved,
}: WasteModalProps) {
  const inStockBatches = batches.filter((b) => b.quantity > 0);
  const availableIngredients = ingredients.filter(
    (ing) => ing.track_stock && inStockBatches.some((b) => b.ingredient_id === ing.id),
  );

  const defaultIng =
    availableIngredients.find((i) => i.id === initialIngredientId) ??
    availableIngredients[0] ??
    null;

  const [ingredientId, setIngredientId] = useState<string>(defaultIng ? String(defaultIng.id) : '');
  const [batchId, setBatchId] = useState<string>('');
  const [amount, setAmount] = useState('');
  const [entryUnit, setEntryUnit] = useState<EntryUnit>(
    defaultIng ? getUnitOptions(defaultIng.unit)[0] : 'g',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedIng = availableIngredients.find((i) => String(i.id) === ingredientId) ?? null;
  const matchingBatches = inStockBatches
    .filter((b) => selectedIng && b.ingredient_id === selectedIng.id)
    .sort((a, b) => {
      if (!a.expires_on && !b.expires_on) return a.batch_id - b.batch_id;
      if (!a.expires_on) return 1;
      if (!b.expires_on) return -1;
      return a.expires_on.localeCompare(b.expires_on);
    });

  useEffect(() => {
    if (selectedIng) {
      const options = getUnitOptions(selectedIng.unit);
      if (!options.includes(entryUnit)) {
        setEntryUnit(selectedIng.unit);
      }
      if (!matchingBatches.some((b) => String(b.batch_id) === batchId)) {
        setBatchId(matchingBatches[0] ? String(matchingBatches[0].batch_id) : '');
      }
    }
  }, [selectedIng, entryUnit, matchingBatches, batchId]);

  const selectedBatch = matchingBatches.find((b) => String(b.batch_id) === batchId) ?? null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase || !selectedIng || !selectedBatch) return;

    const rawAmount = Number(amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
      setError('Enter a valid waste quantity greater than 0.');
      return;
    }

    const baseQty = toBaseQuantity(rawAmount, entryUnit);
    if (baseQty > selectedBatch.quantity) {
      setError(
        `Cannot exceed batch remaining stock (${formatQuantity(selectedBatch.quantity, selectedIng.unit)}).`,
      );
      return;
    }

    setSaving(true);
    setError(null);

    const { error: moveError } = await supabase.from('stock_movements').insert({
      batch_id: selectedBatch.batch_id,
      quantity: -baseQty,
      reason: 'waste',
    });

    if (moveError) {
      setError(moveError.message);
      setSaving(false);
      return;
    }

    setSaving(false);
    onSaved(`Logged ${formatQuantity(baseQty, selectedIng.unit)} waste for ${selectedIng.name}.`);
  }

  return (
    <ModalShell
      title="Log Waste"
      subtitle="Deducts expired, damaged, or spilled stock from a specific batch."
      onClose={onClose}
    >
      {availableIngredients.length === 0 ? (
        <div className="space-y-4 text-sm text-stone-600">
          <p>No active batches have stock yet. Use <strong>Stock In</strong> first to add a batch.</p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Close
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Ingredient</label>
            <select
              required
              value={ingredientId}
              onChange={(e) => setIngredientId(e.target.value)}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            >
              {availableIngredients.map((ing) => (
                <option key={ing.id} value={ing.id}>
                  {ing.name} ({ing.unit})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Batch (earliest expiry first)</label>
            <select
              required
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            >
              {matchingBatches.map((b) => (
                <option key={b.batch_id} value={b.batch_id}>
                  Batch #{b.batch_id} — {formatQuantity(b.quantity, selectedIng?.unit ?? 'g')} left ({b.expires_on ? `exp ${b.expires_on}` : 'no expiry'})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label className="block text-sm font-medium text-stone-700 mb-1">Waste quantity</label>
              <input
                type="number"
                required
                min="0.01"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 250"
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
                {(selectedIng ? getUnitOptions(selectedIng.unit) : ['g']).map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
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
              disabled={saving || !selectedBatch}
              className="rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white"
            >
              {saving ? 'Logging...' : 'Log waste'}
            </button>
          </div>
        </form>
      )}
    </ModalShell>
  );
}

interface AddIngredientModalProps {
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function AddIngredientModal({ onClose, onSaved }: AddIngredientModalProps) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState<IngredientUnit>('g');
  const [lowStockLevel, setLowStockLevel] = useState('0');
  const [trackStock, setTrackStock] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    const trimmed = name.trim();
    if (!trimmed) {
      setError('Ingredient name is required.');
      return;
    }

    const level = Number(lowStockLevel);
    if (!Number.isFinite(level) || level < 0) {
      setError('Low stock threshold must be 0 or greater.');
      return;
    }

    setSaving(true);
    setError(null);

    const { error: insertError } = await supabase.from('ingredients').insert({
      name: trimmed,
      unit,
      low_stock_level: level,
      track_stock: trackStock,
    });

    if (insertError) {
      setError(insertError.message);
      setSaving(false);
      return;
    }

    setSaving(false);
    onSaved(`Added ingredient "${trimmed}".`);
  }

  return (
    <ModalShell
      title="Add Ingredient"
      subtitle="Owner only — adds a new item to your pantry catalog."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-stone-700 mb-1">Ingredient name</label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Margarine"
            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Base unit</label>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as IngredientUnit)}
              className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            >
              {INGREDIENT_UNITS.map((u) => (
                <option key={u} value={u}>
                  {u === 'g' ? 'g (grams)' : u === 'ml' ? 'ml (milliliters)' : 'pcs (pieces)'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-stone-700 mb-1">Low-stock alert ({unit})</label>
            <input
              type="number"
              min="0"
              step="any"
              value={lowStockLevel}
              onChange={(e) => setLowStockLevel(e.target.value)}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-stone-700">
          <input
            type="checkbox"
            checked={trackStock}
            onChange={(e) => setTrackStock(e.target.checked)}
            className="rounded border-stone-300 text-bakery-600 focus:ring-bakery-500"
          />
          Track stock levels for this ingredient
        </label>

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
            disabled={saving}
            className="rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white"
          >
            {saving ? 'Adding...' : 'Save ingredient'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
