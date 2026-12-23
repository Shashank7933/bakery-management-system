import { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  formatQuantity,
  ROLE_META,
  type IngredientUnit,
  type Product,
  type Profile,
} from '@bakery/shared';
import { supabase } from '../../lib/supabase';
import { colors } from '../../lib/theme';

interface CatalogProduct extends Product {
  recipe_items: {
    ingredient_id: number;
    quantity: number | null;
    ingredients: {
      name: string;
      unit: IngredientUnit;
    } | null;
  }[];
}

export function CatalogScreen({ profile, onSignOut }: { profile: Profile; onSignOut: () => void }) {
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const [bakedToday, setBakedToday] = useState(0);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<CatalogProduct | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const [prodRes, bakeRes] = await Promise.all([
      supabase
        .from('products')
        .select('id, name, category, yield_pieces, selling_price, recipe_items(ingredient_id, quantity, ingredients(name, unit))')
        .order('category')
        .order('name'),
      supabase
        .from('production')
        .select('batches_made')
        .gte('made_at', todayStart.toISOString()),
    ]);

    setProducts((prodRes.data ?? []) as unknown as CatalogProduct[]);
    const total = (bakeRes.data ?? []).reduce((sum, r) => sum + Number(r.batches_made), 0);
    setBakedToday(total);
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
      <View style={styles.profileCard}>
        <View>
          <Text style={styles.userName}>{profile.full_name || 'Bakery Member'}</Text>
          <Text style={styles.userRole}>{ROLE_META[profile.role].label}</Text>
        </View>
        <Pressable onPress={onSignOut} style={styles.signOutBtn}>
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </View>

      <View style={styles.summaryRow}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Baked Today</Text>
          <Text style={styles.summaryVal}>{bakedToday} batches</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Catalog Items</Text>
          <Text style={styles.summaryVal}>{products.length}</Text>
        </View>
      </View>

      <Text style={styles.sectionTitle}>Products & Recipes (View only)</Text>
      {products.map((p) => (
        <Pressable key={p.id} style={styles.row} onPress={() => setSelected(p)}>
          <View>
            <Text style={styles.rowName}>{p.name}</Text>
            <Text style={styles.rowMeta}>
              {p.category} · {p.yield_pieces ? `${p.yield_pieces} pcs` : 'No yield'}
            </Text>
          </View>
          <Text style={styles.price}>
            {p.selling_price !== null ? `₹${Number(p.selling_price).toFixed(0)}` : '—'}
          </Text>
        </Pressable>
      ))}

      <Modal visible={Boolean(selected)} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>{selected?.name}</Text>
                <Text style={styles.modalSub}>
                  {selected?.category} · {selected?.yield_pieces ?? '—'} pcs / batch
                </Text>
              </View>
              <Pressable onPress={() => setSelected(null)} style={styles.closeBtn}>
                <Text style={styles.closeText}>Close</Text>
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 360 }}>
              {selected?.recipe_items.map((ri) => (
                <View key={ri.ingredient_id} style={styles.ingRow}>
                  <Text style={styles.ingName}>{ri.ingredients?.name ?? 'Ingredient'}</Text>
                  <Text style={styles.ingQty}>
                    {ri.quantity !== null && ri.ingredients
                      ? formatQuantity(Number(ri.quantity), ri.ingredients.unit)
                      : '—'}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 32 },
  profileCard: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  userName: { fontSize: 16, fontWeight: '700', color: colors.text },
  userRole: { fontSize: 12, color: colors.accent, fontWeight: '600', marginTop: 2 },
  signOutBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  signOutText: { fontSize: 12, fontWeight: '600', color: colors.text },
  summaryRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  summaryCard: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  summaryLabel: { fontSize: 12, color: colors.muted },
  summaryVal: { fontSize: 18, fontWeight: '700', color: colors.text, marginTop: 4 },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.muted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  row: {
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    marginBottom: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowName: { fontSize: 15, fontWeight: '600', color: colors.text },
  rowMeta: { fontSize: 12, color: colors.muted, marginTop: 2, textTransform: 'capitalize' },
  price: { fontSize: 15, fontWeight: '700', color: colors.accentDark },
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
    marginBottom: 14,
  },
  modalTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
  modalSub: { fontSize: 13, color: colors.muted, marginTop: 2, textTransform: 'capitalize' },
  closeBtn: {
    backgroundColor: colors.bg,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  closeText: { fontSize: 13, fontWeight: '600', color: colors.text },
  ingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  ingName: { fontSize: 14, color: colors.text },
  ingQty: { fontSize: 14, fontWeight: '600', color: colors.accentDark },
});
