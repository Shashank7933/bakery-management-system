import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  formatQuantity,
  type PantryRow,
} from '@bakery/shared';
import { supabase } from '../../lib/supabase';
import { colors, formatShortDate } from '../../lib/theme';

export function AlertsScreen() {
  const [lowItems, setLowItems] = useState<PantryRow[]>([]);
  const [expiringItems, setExpiringItems] = useState<PantryRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const { data } = await supabase
      .from('pantry')
      .select('id, name, unit, in_stock, is_low, next_expiry')
      .order('name');
    const rows = (data ?? []) as PantryRow[];
    setLowItems(rows.filter((r) => r.is_low));
    setExpiringItems(
      rows
        .filter((r) => {
          const d = daysUntilExpiry(r.next_expiry);
          return d !== null && d <= EXPIRY_WARNING_DAYS;
        })
        .sort((a, b) => (a.next_expiry ?? '').localeCompare(b.next_expiry ?? '')),
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
    >
      <Text style={styles.title}>Alerts</Text>
      <Text style={styles.sub}>Low stock and batches expiring within {EXPIRY_WARNING_DAYS} days</Text>

      <Text style={styles.sectionTitle}>Expiring Soon ({expiringItems.length})</Text>
      {expiringItems.length === 0 ? (
        <View style={styles.okCard}>
          <Text style={styles.okText}>No expiring or expired batches right now.</Text>
        </View>
      ) : (
        expiringItems.map((item) => {
          const days = daysUntilExpiry(item.next_expiry);
          return (
            <View key={`exp-${item.id}`} style={[styles.alertCard, styles.warnBorder]}>
              <View>
                <Text style={styles.itemName}>{item.name}</Text>
                <Text style={styles.itemMeta}>
                  {formatQuantity(item.in_stock, item.unit)} · Exp {formatShortDate(item.next_expiry)}
                </Text>
              </View>
              <View style={[styles.pill, days !== null && days < 0 ? styles.dangerBg : styles.warnBg]}>
                <Text style={[styles.pillText, days !== null && days < 0 ? styles.dangerText : styles.warnText]}>
                  {days !== null && days < 0 ? 'Expired' : days === 0 ? 'Today' : `${days}d left`}
                </Text>
              </View>
            </View>
          );
        })
      )}

      <Text style={[styles.sectionTitle, { marginTop: 22 }]}>Low Stock ({lowItems.length})</Text>
      {lowItems.length === 0 ? (
        <View style={styles.okCard}>
          <Text style={styles.okText}>All tracked ingredients are above alert levels.</Text>
        </View>
      ) : (
        lowItems.map((item) => (
          <View key={`low-${item.id}`} style={[styles.alertCard, styles.dangerBorder]}>
            <View>
              <Text style={styles.itemName}>{item.name}</Text>
              <Text style={styles.itemMeta}>
                In stock: {formatQuantity(item.in_stock, item.unit)}
              </Text>
            </View>
            <View style={[styles.pill, styles.dangerBg]}>
              <Text style={[styles.pillText, styles.dangerText]}>Reorder</Text>
            </View>
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 32 },
  title: { fontSize: 22, fontWeight: '700', color: colors.text },
  sub: { fontSize: 13, color: colors.muted, marginTop: 2, marginBottom: 18 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  alertCard: {
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  warnBorder: { borderColor: '#fde68a' },
  dangerBorder: { borderColor: '#fecaca' },
  itemName: { fontSize: 15, fontWeight: '600', color: colors.text },
  itemMeta: { fontSize: 12, color: colors.muted, marginTop: 3 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  warnBg: { backgroundColor: colors.warnBg },
  warnText: { color: colors.warnText },
  dangerBg: { backgroundColor: colors.dangerBg },
  dangerText: { color: colors.dangerText },
  pillText: { fontSize: 11, fontWeight: '600' },
  okCard: { backgroundColor: colors.okBg, borderRadius: 14, padding: 14 },
  okText: { color: colors.okText, fontSize: 13, fontWeight: '500' },
});
