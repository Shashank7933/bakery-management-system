import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  formatQuantity,
  type BatchStockRow,
  type PantryRow,
} from '@bakery/shared';
import { supabase } from '../../lib/supabase';
import { colors, formatShortDate } from '../../lib/theme';

type StockFilter = 'all' | 'low' | 'expiring';

export function StockScreen() {
  const [rows, setRows] = useState<PantryRow[]>([]);
  const [batches, setBatches] = useState<BatchStockRow[]>([]);
  const [receivedMap, setReceivedMap] = useState<Record<number, string>>({});
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [selected, setSelected] = useState<PantryRow | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const [pantryRes, batchRes, metaRes] = await Promise.all([
      supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry').order('name'),
      supabase.from('batch_stock').select('batch_id, ingredient_id, expires_on, quantity'),
      supabase.from('batches').select('id, received_on'),
    ]);
    setRows((pantryRes.data ?? []) as PantryRow[]);
    setBatches((batchRes.data ?? []) as BatchStockRow[]);
    const map: Record<number, string> = {};
    for (const m of (metaRes.data ?? []) as { id: number; received_on: string }[]) {
      map[m.id] = m.received_on;
    }
    setReceivedMap(map);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const batchCounts = useMemo(() => {
    const map: Record<number, number> = {};
    for (const b of batches) {
      if (b.quantity > 0) map[b.ingredient_id] = (map[b.ingredient_id] ?? 0) + 1;
    }
    return map;
  }, [batches]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((item) => {
      const days = daysUntilExpiry(item.next_expiry);
      const expiring = days !== null && days <= EXPIRY_WARNING_DAYS;
      if (filter === 'low' && !item.is_low) return false;
      if (filter === 'expiring' && !expiring) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, filter, search]);

  const selectedBatches = useMemo(() => {
    if (!selected) return [];
    return batches
      .filter((b) => b.ingredient_id === selected.id && b.quantity > 0)
      .sort((a, b) => {
        if (!a.expires_on && !b.expires_on) return a.batch_id - b.batch_id;
        if (!a.expires_on) return 1;
        if (!b.expires_on) return -1;
        return a.expires_on.localeCompare(b.expires_on);
      });
  }, [batches, selected]);

  const firstUsableId = selectedBatches.find((b) => {
    const d = daysUntilExpiry(b.expires_on);
    return d === null || d >= 0;
  })?.batch_id;

  return (
    <View style={styles.root}>
      <Text style={styles.headerTitle}>Pantry Stock</Text>
      <Text style={styles.headerSub}>Tap any item to inspect batches & expiry dates</Text>

      <TextInput
        style={styles.search}
        placeholder="Search ingredient..."
        placeholderTextColor="#a8a29e"
        value={search}
        onChangeText={setSearch}
      />

      <View style={styles.tabs}>
        {([
          { id: 'all', label: `All (${rows.length})` },
          { id: 'low', label: `Low (${rows.filter((r) => r.is_low).length})` },
          {
            id: 'expiring',
            label: `Expiring (${rows.filter((r) => {
              const d = daysUntilExpiry(r.next_expiry);
              return d !== null && d <= EXPIRY_WARNING_DAYS;
            }).length})`,
          },
        ] as const).map((t) => (
          <Pressable
            key={t.id}
            onPress={() => setFilter(t.id)}
            style={[styles.tab, filter === t.id && styles.tabActive]}
          >
            <Text style={[styles.tabText, filter === t.id && styles.tabTextActive]}>
              {t.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item) => String(item.id)}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => {
          const days = daysUntilExpiry(item.next_expiry);
          const expiring = days !== null && days <= EXPIRY_WARNING_DAYS;
          const count = batchCounts[item.id] ?? 0;

          return (
            <Pressable style={styles.row} onPress={() => setSelected(item)}>
              <View style={styles.rowLeft}>
                <Text style={styles.rowName}>{item.name}</Text>
                <Text style={styles.rowMeta}>
                  {count > 1 ? `${count} batches · ` : ''}
                  {item.next_expiry ? `Exp ${formatShortDate(item.next_expiry)}` : 'No expiry'}
                </Text>
              </View>
              <View style={styles.rowRight}>
                <Text style={styles.rowQty}>{formatQuantity(item.in_stock, item.unit)}</Text>
                <View
                  style={[
                    styles.pill,
                    item.is_low
                      ? styles.pillDanger
                      : expiring
                        ? styles.pillWarn
                        : styles.pillOk,
                  ]}
                >
                  <Text
                    style={[
                      styles.pillText,
                      item.is_low
                        ? styles.pillTextDanger
                        : expiring
                          ? styles.pillTextWarn
                          : styles.pillTextOk,
                    ]}
                  >
                    {item.is_low ? 'Low' : expiring ? 'Expiring' : 'OK'}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          !loading ? <Text style={styles.empty}>No matching ingredients.</Text> : undefined
        }
      />

      <Modal visible={Boolean(selected)} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>{selected?.name}</Text>
                <Text style={styles.modalSub}>
                  Total: {selected ? formatQuantity(selected.in_stock, selected.unit) : ''}
                </Text>
              </View>
              <Pressable onPress={() => setSelected(null)} style={styles.closeBtn}>
                <Text style={styles.closeText}>Close</Text>
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 380 }}>
              {selectedBatches.length === 0 ? (
                <Text style={styles.empty}>No active batches yet.</Text>
              ) : (
                selectedBatches.map((batch) => {
                  const days = daysUntilExpiry(batch.expires_on);
                  const isNextUp = batch.batch_id === firstUsableId;
                  return (
                    <View
                      key={batch.batch_id}
                      style={[styles.batchCard, isNextUp && styles.batchCardActive]}
                    >
                      <View style={styles.batchTop}>
                        <View style={styles.batchQtyWrap}>
                          <Text style={styles.batchQty}>
                            {selected ? formatQuantity(batch.quantity, selected.unit) : batch.quantity}
                          </Text>
                          {isNextUp && (
                            <View style={styles.fefoBadge}>
                              <Text style={styles.fefoText}>Used 1st</Text>
                            </View>
                          )}
                        </View>
                        <Text
                          style={[
                            styles.daysText,
                            days !== null && days < 0
                              ? { color: colors.dangerText }
                              : days !== null && days <= EXPIRY_WARNING_DAYS
                                ? { color: colors.warnText }
                                : { color: colors.okText },
                          ]}
                        >
                          {days === null ? 'No expiry' : days < 0 ? 'Expired' : `${days}d left`}
                        </Text>
                      </View>

                      <View style={styles.batchDates}>
                        <View>
                          <Text style={styles.dateLabel}>Received</Text>
                          <Text style={styles.dateVal}>
                            {formatShortDate(receivedMap[batch.batch_id] ?? null)}
                          </Text>
                        </View>
                        <View>
                          <Text style={styles.dateLabel}>Expires</Text>
                          <Text style={styles.dateVal}>{formatShortDate(batch.expires_on)}</Text>
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 16, paddingTop: 12 },
  headerTitle: { fontSize: 22, fontWeight: '700', color: colors.text },
  headerSub: { fontSize: 13, color: colors.muted, marginTop: 2, marginBottom: 12 },
  search: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
  },
  tabs: { flexDirection: 'row', gap: 8, marginTop: 12, marginBottom: 12 },
  tab: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tabActive: { backgroundColor: colors.accentSoft, borderColor: colors.accent },
  tabText: { fontSize: 12, fontWeight: '600', color: colors.muted },
  tabTextActive: { color: colors.accentDark },
  listContent: { paddingBottom: 24, gap: 8 },
  row: {
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowLeft: { flex: 1, paddingRight: 12 },
  rowName: { fontSize: 15, fontWeight: '600', color: colors.text },
  rowMeta: { fontSize: 12, color: colors.muted, marginTop: 3 },
  rowRight: { alignItems: 'flex-end', gap: 4 },
  rowQty: { fontSize: 15, fontWeight: '700', color: colors.text },
  pill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  pillOk: { backgroundColor: colors.okBg },
  pillWarn: { backgroundColor: colors.warnBg },
  pillDanger: { backgroundColor: colors.dangerBg },
  pillText: { fontSize: 11, fontWeight: '600' },
  pillTextOk: { color: colors.okText },
  pillTextWarn: { color: colors.warnText },
  pillTextDanger: { color: colors.dangerText },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 28, fontSize: 14 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(28,25,23,0.45)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: 32,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  modalTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
  modalSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  closeBtn: {
    backgroundColor: colors.bg,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  closeText: { fontSize: 13, fontWeight: '600', color: colors.text },
  batchCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 10,
    backgroundColor: colors.bg,
  },
  batchCardActive: { borderColor: colors.accent, backgroundColor: '#fdf8f3' },
  batchTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  batchQtyWrap: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  batchQty: { fontSize: 16, fontWeight: '700', color: colors.text },
  fefoBadge: {
    backgroundColor: colors.accentSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  fefoText: { fontSize: 11, fontWeight: '600', color: colors.accentDark },
  daysText: { fontSize: 12, fontWeight: '600' },
  batchDates: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  dateLabel: { fontSize: 11, color: colors.muted },
  dateVal: { fontSize: 13, fontWeight: '600', color: colors.text, marginTop: 2 },
});
