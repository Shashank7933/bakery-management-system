import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  formatQuantity,
  type BatchStockRow,
  type Ingredient,
  type IngredientUnit,
} from '@bakery/shared';
import { supabase } from '../../lib/supabase';
import { colors } from '../../lib/theme';

type Mode = 'stock_in' | 'waste';

function toBase(qty: number, unit: string, base: IngredientUnit): number {
  if ((base === 'g' && unit === 'kg') || (base === 'ml' && unit === 'L')) {
    return qty * 1000;
  }
  return qty;
}

export function QuickEntryScreen() {
  const [mode, setMode] = useState<Mode>('stock_in');
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [batches, setBatches] = useState<BatchStockRow[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const [useLargeUnit, setUseLargeUnit] = useState(true);
  const [expiresOn, setExpiresOn] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    const [ingRes, batchRes] = await Promise.all([
      supabase
        .from('ingredients')
        .select('id, name, unit, low_stock_level, track_stock')
        .eq('track_stock', true)
        .order('name'),
      supabase.from('batch_stock').select('batch_id, ingredient_id, expires_on, quantity'),
    ]);
    const list = (ingRes.data ?? []) as Ingredient[];
    setIngredients(list);
    setBatches((batchRes.data ?? []) as BatchStockRow[]);
    setSelectedId((prev) => prev ?? list[0]?.id ?? null);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selected = ingredients.find((i) => i.id === selectedId) ?? null;
  const entryUnit =
    selected?.unit === 'g'
      ? useLargeUnit
        ? 'kg'
        : 'g'
      : selected?.unit === 'ml'
        ? useLargeUnit
          ? 'L'
          : 'ml'
        : 'pcs';

  async function handleSubmit() {
    if (!supabase || !selected) return;
    setMessage(null);
    setError(null);

    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a quantity greater than 0.');
      return;
    }

    const baseQty = toBase(parsed, entryUnit, selected.unit);
    setSubmitting(true);

    if (mode === 'stock_in') {
      const today = new Date().toISOString().slice(0, 10);
      const exp = expiresOn.trim() || null;
      const { data: batch, error: batchError } = await supabase
        .from('batches')
        .insert({ ingredient_id: selected.id, received_on: today, expires_on: exp })
        .select('id')
        .single();

      if (batchError || !batch) {
        setError(batchError?.message ?? 'Could not create batch.');
        setSubmitting(false);
        return;
      }

      const { error: moveError } = await supabase.from('stock_movements').insert({
        batch_id: batch.id,
        quantity: baseQty,
        reason: 'purchase',
      });

      if (moveError) {
        setError(moveError.message);
      } else {
        setMessage(`Added ${formatQuantity(baseQty, selected.unit)} of ${selected.name}.`);
        setAmount('');
        setExpiresOn('');
        await load();
      }
    } else {
      // Earliest expiry first for quick waste entry
      const usable = batches
        .filter((b) => b.ingredient_id === selected.id && b.quantity > 0)
        .sort((a, b) => {
          if (!a.expires_on && !b.expires_on) return a.batch_id - b.batch_id;
          if (!a.expires_on) return 1;
          if (!b.expires_on) return -1;
          return a.expires_on.localeCompare(b.expires_on);
        });
      const target = usable[0];
      if (!target) {
        setError(`No active batch of ${selected.name} has stock left.`);
        setSubmitting(false);
        return;
      }
      if (baseQty > target.quantity) {
        setError(
          `Exceeds earliest batch (${formatQuantity(target.quantity, selected.unit)} left).`,
        );
        setSubmitting(false);
        return;
      }

      const { error: moveError } = await supabase.from('stock_movements').insert({
        batch_id: target.batch_id,
        quantity: -baseQty,
        reason: 'waste',
      });

      if (moveError) {
        setError(moveError.message);
      } else {
        setMessage(
          `Logged ${formatQuantity(baseQty, selected.unit)} waste from Batch #${target.batch_id}.`,
        );
        setAmount('');
        await load();
      }
    }

    setSubmitting(false);
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Quick Entry</Text>
      <Text style={styles.sub}>Fast stock in or waste logging from the pantry</Text>

      <View style={styles.toggle}>
        <Pressable
          onPress={() => {
            setMode('stock_in');
            setError(null);
            setMessage(null);
          }}
          style={[styles.toggleBtn, mode === 'stock_in' && styles.toggleActive]}
        >
          <Text style={[styles.toggleText, mode === 'stock_in' && styles.toggleTextActive]}>
            Stock In
          </Text>
        </Pressable>
        <Pressable
          onPress={() => {
            setMode('waste');
            setError(null);
            setMessage(null);
          }}
          style={[styles.toggleBtn, mode === 'waste' && styles.toggleDanger]}
        >
          <Text style={[styles.toggleText, mode === 'waste' && styles.toggleTextDanger]}>
            Log Waste
          </Text>
        </Pressable>
      </View>

      <Text style={styles.label}>Ingredient</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
        {ingredients.map((ing) => (
          <Pressable
            key={ing.id}
            onPress={() => setSelectedId(ing.id)}
            style={[styles.chip, selectedId === ing.id && styles.chipActive]}
          >
            <Text style={[styles.chipText, selectedId === ing.id && styles.chipTextActive]}>
              {ing.name}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      <Text style={styles.label}>Quantity ({entryUnit})</Text>
      <View style={styles.qtyRow}>
        <TextInput
          style={[styles.input, { flex: 1 }]}
          keyboardType="decimal-pad"
          placeholder="e.g. 5"
          placeholderTextColor="#a8a29e"
          value={amount}
          onChangeText={setAmount}
        />
        {selected && selected.unit !== 'pcs' && (
          <Pressable
            style={styles.unitBtn}
            onPress={() => setUseLargeUnit((prev) => !prev)}
          >
            <Text style={styles.unitBtnText}>
              {entryUnit} ⇄
            </Text>
          </Pressable>
        )}
      </View>

      {mode === 'stock_in' && (
        <>
          <Text style={styles.label}>Expiry date (optional, YYYY-MM-DD)</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. 2027-01-15"
            placeholderTextColor="#a8a29e"
            value={expiresOn}
            onChangeText={setExpiresOn}
          />
        </>
      )}

      {message && (
        <View style={styles.okBox}>
          <Text style={styles.okText}>{message}</Text>
        </View>
      )}
      {error && (
        <View style={styles.errBox}>
          <Text style={styles.errText}>{error}</Text>
        </View>
      )}

      <Pressable
        style={[
          styles.submitBtn,
          mode === 'waste' && { backgroundColor: '#dc2626' },
          submitting && { opacity: 0.5 },
        ]}
        disabled={submitting || !selected}
        onPress={handleSubmit}
      >
        {submitting ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.submitText}>
            {mode === 'stock_in' ? 'Add Stock Batch' : 'Record Waste'}
          </Text>
        )}
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 32 },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  sub: { fontSize: 13, color: colors.muted, marginTop: 2, marginBottom: 16 },
  toggle: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
  },
  toggleBtn: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  toggleActive: { backgroundColor: colors.accentSoft },
  toggleDanger: { backgroundColor: colors.dangerBg },
  toggleText: { fontSize: 14, fontWeight: '600', color: colors.muted },
  toggleTextActive: { color: colors.accentDark },
  toggleTextDanger: { color: colors.dangerText },
  label: { fontSize: 13, fontWeight: '600', color: colors.text, marginBottom: 8, marginTop: 12 },
  chipRow: { marginBottom: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    marginRight: 8,
  },
  chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { fontSize: 13, fontWeight: '500', color: colors.text },
  chipTextActive: { color: '#fff' },
  qtyRow: { flexDirection: 'row', gap: 10 },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.text,
  },
  unitBtn: {
    backgroundColor: colors.accentSoft,
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  unitBtnText: { fontSize: 14, fontWeight: '700', color: colors.accentDark },
  okBox: { backgroundColor: colors.okBg, borderRadius: 12, padding: 12, marginTop: 16 },
  okText: { color: colors.okText, fontSize: 13, fontWeight: '500' },
  errBox: { backgroundColor: colors.dangerBg, borderRadius: 12, padding: 12, marginTop: 16 },
  errText: { color: colors.dangerText, fontSize: 13, fontWeight: '500' },
  submitBtn: {
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 22,
  },
  submitText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
