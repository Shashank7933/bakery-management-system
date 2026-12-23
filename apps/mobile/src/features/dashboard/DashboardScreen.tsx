import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  canAccessRoute,
  canManageTeam,
  daysUntilExpiry,
  EXPIRY_WARNING_DAYS,
  formatQuantity,
  ROLE_META,
  type BatchStockRow,
  type IngredientUnit,
  type MovementReason,
  type PantryRow,
  type ProductCategory,
  type Profile,
} from '@bakery/shared';
import { supabase } from '../../lib/supabase';
import { colors, formatShortDate } from '../../lib/theme';

interface DashboardProduct {
  id: number;
  category: ProductCategory;
  yield_pieces: number | null;
  selling_price: number | null;
  recipe_items: {
    ingredient_id: number;
    quantity: number | null;
    ingredients: { track_stock: boolean } | null;
  }[];
}

interface RecentMovement {
  id: number;
  quantity: number;
  reason: MovementReason;
  created_at: string;
  batches: {
    ingredients: { name: string; unit: IngredientUnit } | null;
  } | null;
}

interface RecentProduction {
  id: number;
  batches_made: number;
  made_at: string;
  products: { yield_pieces: number | null } | null;
}

interface DashboardScreenProps {
  profile: Profile;
  onNavigate: (tab: 'stock' | 'alerts' | 'entry' | 'catalog') => void;
  onSignOut: () => void;
}

function isToday(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

const reasonMeta: Record<MovementReason, { label: string; bg: string; text: string }> = {
  purchase: { label: 'In', bg: colors.okBg, text: colors.okText },
  production: { label: 'Bake', bg: colors.accentSoft, text: colors.accentDark },
  waste: { label: 'Waste', bg: colors.dangerBg, text: colors.dangerText },
  correction: { label: 'Adj', bg: colors.infoBg, text: colors.infoText },
};

export function DashboardScreen({ profile, onNavigate, onSignOut }: DashboardScreenProps) {
  const isOwner = canManageTeam(profile.role);
  const isManagerOrOwner =
    canAccessRoute(profile.role, 'costing') || canAccessRoute(profile.role, 'suppliers');

  const [pantry, setPantry] = useState<PantryRow[]>([]);
  const [batches, setBatches] = useState<BatchStockRow[]>([]);
  const [products, setProducts] = useState<DashboardProduct[]>([]);
  const [movements, setMovements] = useState<RecentMovement[]>([]);
  const [production, setProduction] = useState<RecentProduction[]>([]);
  const [latestCosts, setLatestCosts] = useState<Record<number, number>>({});
  const [supplierCount, setSupplierCount] = useState(0);
  const [memberCount, setMemberCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);

    const [pantryRes, batchRes, prodRes, moveRes, bakeRes, costRes, supRes, profRes] =
      await Promise.all([
        supabase.from('pantry').select('id, name, unit, in_stock, is_low, next_expiry').order('name'),
        supabase.from('batch_stock').select('batch_id, ingredient_id, expires_on, quantity'),
        supabase
          .from('products')
          .select('id, category, yield_pieces, selling_price, recipe_items(ingredient_id, quantity, ingredients(track_stock))'),
        supabase
          .from('stock_movements')
          .select('id, quantity, reason, created_at, batches(ingredients(name, unit))')
          .order('created_at', { ascending: false })
          .limit(6),
        supabase
          .from('production')
          .select('id, batches_made, made_at, products(yield_pieces)')
          .order('made_at', { ascending: false })
          .limit(50),
        supabase
          .from('batches')
          .select('ingredient_id, cost_per_unit, received_on, id')
          .not('cost_per_unit', 'is', null)
          .order('received_on', { ascending: false })
          .order('id', { ascending: false }),
        supabase.from('suppliers').select('id', { count: 'exact', head: true }),
        supabase.from('profiles').select('id', { count: 'exact', head: true }),
      ]);

    const firstError =
      pantryRes.error || batchRes.error || prodRes.error || moveRes.error || bakeRes.error;
    if (firstError) {
      setError(firstError.message);
    } else {
      setPantry((pantryRes.data ?? []) as PantryRow[]);
      setBatches((batchRes.data ?? []) as BatchStockRow[]);
      setProducts((prodRes.data ?? []) as unknown as DashboardProduct[]);
      setMovements((moveRes.data ?? []) as unknown as RecentMovement[]);
      setProduction((bakeRes.data ?? []) as unknown as RecentProduction[]);
      const costMap: Record<number, number> = {};
      for (const row of (costRes.data ?? []) as { ingredient_id: number; cost_per_unit: number | null }[]) {
        if (row.cost_per_unit !== null && costMap[row.ingredient_id] === undefined) {
          costMap[row.ingredient_id] = Number(row.cost_per_unit);
        }
      }
      setLatestCosts(costMap);
      setSupplierCount(supRes.count ?? 0);
      setMemberCount(profRes.count ?? 0);
      setUpdatedAt(new Date());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const metrics = useMemo(() => {
    const tracked = pantry.length;
    const stocked = pantry.filter((p) => p.in_stock > 0).length;
    const lowItems = pantry.filter((p) => p.is_low);
    const expiringItems = pantry
      .filter((p) => {
        const d = daysUntilExpiry(p.next_expiry);
        return d !== null && d <= EXPIRY_WARNING_DAYS;
      })
      .sort((a, b) => (a.next_expiry ?? '').localeCompare(b.next_expiry ?? ''));

    const activeBatches = batches.filter((b) => b.quantity > 0).length;
    const breads = products.filter((p) => p.category === 'bread').length;
    const biscuits = products.filter((p) => p.category === 'biscuit').length;
    const readyRecipes = products.filter(
      (p) => p.recipe_items.length > 0 && p.recipe_items.every((ri) => ri.quantity !== null && ri.quantity > 0),
    ).length;

    let todayBatches = 0;
    let todayPieces = 0;
    for (const r of production) {
      if (isToday(r.made_at)) {
        todayBatches += Number(r.batches_made);
        if (r.products?.yield_pieces) {
          todayPieces += Math.round(Number(r.batches_made) * r.products.yield_pieces);
        }
      }
    }

    const margins: number[] = [];
    for (const p of products) {
      if (!p.yield_pieces || !p.selling_price || p.selling_price <= 0) continue;
      let batchCost = 0;
      let ok = p.recipe_items.length > 0;
      for (const ri of p.recipe_items) {
        if (ri.ingredients?.track_stock === false) continue;
        const unitCost = latestCosts[ri.ingredient_id];
        if (ri.quantity === null || unitCost === undefined) {
          ok = false;
          break;
        }
        batchCost += Number(ri.quantity) * unitCost;
      }
      if (ok) {
        const cpp = batchCost / Number(p.yield_pieces);
        margins.push(((Number(p.selling_price) - cpp) / Number(p.selling_price)) * 100);
      }
    }
    const avgMargin = margins.length > 0 ? margins.reduce((a, b) => a + b, 0) / margins.length : null;

    return {
      tracked,
      stocked,
      stockPct: tracked > 0 ? Math.round((stocked / tracked) * 100) : 0,
      recipePct: products.length > 0 ? Math.round((readyRecipes / products.length) * 100) : 0,
      activeBatches,
      lowItems,
      expiringItems,
      breads,
      biscuits,
      readyRecipes,
      totalProducts: products.length,
      todayBatches,
      todayPieces,
      avgMargin,
    };
  }, [pantry, batches, products, production, latestCosts]);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.accent} />}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.greeting}>Hi, {profile.full_name || 'Team'}</Text>
          <Text style={styles.roleLine}>
            {ROLE_META[profile.role].label}
            {updatedAt ? ` · ${updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
          </Text>
        </View>
        <Pressable onPress={onSignOut} style={styles.signOutBtn}>
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </View>

      {error && (
        <View style={styles.errBox}>
          <Text style={styles.errText}>{error}</Text>
        </View>
      )}

      {/* 2x2 KPI Grid */}
      <View style={styles.kpiGrid}>
        <Pressable style={styles.kpiCard} onPress={() => onNavigate('stock')}>
          <Text style={styles.kpiLabel}>Stocked Items</Text>
          <Text style={styles.kpiVal}>
            {metrics.stocked}
            <Text style={styles.kpiDim}> / {metrics.tracked}</Text>
          </Text>
          <Text style={styles.kpiSub}>{metrics.activeBatches} active batches</Text>
        </Pressable>

        <Pressable style={styles.kpiCard} onPress={() => onNavigate('alerts')}>
          <Text style={styles.kpiLabel}>Low Stock</Text>
          <Text style={[styles.kpiVal, metrics.lowItems.length > 0 && { color: colors.dangerText }]}>
            {metrics.lowItems.length}
          </Text>
          <Text style={styles.kpiSub}>Need reorder</Text>
        </Pressable>

        <Pressable style={styles.kpiCard} onPress={() => onNavigate('alerts')}>
          <Text style={styles.kpiLabel}>Expiring ({EXPIRY_WARNING_DAYS}d)</Text>
          <Text style={[styles.kpiVal, metrics.expiringItems.length > 0 && { color: colors.warnText }]}>
            {metrics.expiringItems.length}
          </Text>
          <Text style={styles.kpiSub}>Check alerts</Text>
        </Pressable>

        <View style={styles.kpiCard}>
          <Text style={styles.kpiLabel}>Baked Today</Text>
          <Text style={styles.kpiVal}>
            {metrics.todayBatches}
            <Text style={styles.kpiDim}> batch{metrics.todayBatches === 1 ? '' : 'es'}</Text>
          </Text>
          <Text style={styles.kpiSub}>~{metrics.todayPieces} pcs</Text>
        </View>
      </View>

      {/* Progress Bars */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Readiness</Text>

        <View style={styles.barBlock}>
          <View style={styles.barHead}>
            <Text style={styles.barLabel}>Pantry stocked</Text>
            <Text style={styles.barPct}>{metrics.stockPct}%</Text>
          </View>
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { width: `${metrics.stockPct}%`, backgroundColor: '#16a34a' }]} />
          </View>
        </View>

        <View style={[styles.barBlock, { marginTop: 12 }]}>
          <View style={styles.barHead}>
            <Text style={styles.barLabel}>Recipes ready ({metrics.readyRecipes}/{metrics.totalProducts})</Text>
            <Text style={styles.barPct}>{metrics.recipePct}%</Text>
          </View>
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { width: `${metrics.recipePct}%`, backgroundColor: colors.accent }]} />
          </View>
        </View>
      </View>

      {/* Snapshot */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Bakery Snapshot</Text>
        <View style={styles.snapRow}>
          <Text style={styles.snapLabel}>Breads & Buns</Text>
          <Text style={styles.snapVal}>{metrics.breads}</Text>
        </View>
        <View style={styles.snapRow}>
          <Text style={styles.snapLabel}>Biscuits & Cookies</Text>
          <Text style={styles.snapVal}>{metrics.biscuits}</Text>
        </View>
        {isManagerOrOwner && (
          <>
            <View style={styles.snapRow}>
              <Text style={styles.snapLabel}>Avg. Margin</Text>
              <Text style={[styles.snapVal, { color: colors.okText }]}>
                {metrics.avgMargin !== null ? `${metrics.avgMargin.toFixed(1)}%` : '—'}
              </Text>
            </View>
            <View style={styles.snapRow}>
              <Text style={styles.snapLabel}>Suppliers</Text>
              <Text style={styles.snapVal}>{supplierCount}</Text>
            </View>
          </>
        )}
        {isOwner && (
          <View style={[styles.snapRow, { borderBottomWidth: 0 }]}>
            <Text style={styles.snapLabel}>Team Accounts</Text>
            <Text style={styles.snapVal}>{memberCount}</Text>
          </View>
        )}
      </View>

      {/* Quick Actions */}
      <View style={styles.actionRow}>
        <Pressable style={styles.actionPrimary} onPress={() => onNavigate('entry')}>
          <Text style={styles.actionPrimaryText}>+ Quick Add / Waste</Text>
        </Pressable>
        <Pressable style={styles.actionSecondary} onPress={() => onNavigate('catalog')}>
          <Text style={styles.actionSecondaryText}>View Catalog</Text>
        </Pressable>
      </View>

      {/* Alerts Preview */}
      <View style={styles.card}>
        <View style={styles.cardHead}>
          <Text style={styles.cardTitle}>Watchlist</Text>
          <Pressable onPress={() => onNavigate('alerts')}>
            <Text style={styles.linkText}>View all</Text>
          </Pressable>
        </View>
        {metrics.expiringItems.length === 0 && metrics.lowItems.length === 0 ? (
          <Text style={styles.mutedText}>All stock is healthy and fresh.</Text>
        ) : (
          <>
            {metrics.expiringItems.slice(0, 2).map((item) => {
              const days = daysUntilExpiry(item.next_expiry);
              return (
                <View key={`e-${item.id}`} style={styles.listRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{item.name}</Text>
                    <Text style={styles.itemSub}>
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
            })}
            {metrics.lowItems.slice(0, 3).map((item) => (
              <View key={`l-${item.id}`} style={styles.listRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemName}>{item.name}</Text>
                  <Text style={styles.itemSub}>In stock: {formatQuantity(item.in_stock, item.unit)}</Text>
                </View>
                <View style={[styles.pill, styles.dangerBg]}>
                  <Text style={[styles.pillText, styles.dangerText]}>Low</Text>
                </View>
              </View>
            ))}
          </>
        )}
      </View>

      {/* Recent Activity */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Recent Activity</Text>
        {movements.length === 0 ? (
          <Text style={styles.mutedText}>No stock movements recorded yet.</Text>
        ) : (
          movements.map((m) => {
            const ing = m.batches?.ingredients;
            const meta = reasonMeta[m.reason];
            return (
              <View key={m.id} style={styles.listRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemName}>{ing?.name ?? 'Ingredient'}</Text>
                  <Text style={styles.itemSub}>
                    {new Date(m.created_at).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Text>
                </View>
                <View style={styles.actRight}>
                  <Text style={styles.actQty}>
                    {m.quantity > 0 ? '+' : ''}
                    {ing ? formatQuantity(m.quantity, ing.unit) : m.quantity}
                  </Text>
                  <View style={[styles.pill, { backgroundColor: meta.bg }]}>
                    <Text style={[styles.pillText, { color: meta.text }]}>{meta.label}</Text>
                  </View>
                </View>
              </View>
            );
          })
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  greeting: { fontSize: 22, fontWeight: '700', color: colors.text },
  roleLine: { fontSize: 13, color: colors.muted, marginTop: 2 },
  signOutBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  signOutText: { fontSize: 12, fontWeight: '600', color: colors.text },
  errBox: { backgroundColor: colors.dangerBg, borderRadius: 12, padding: 12 },
  errText: { color: colors.dangerText, fontSize: 13 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpiCard: {
    width: '48%',
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
  },
  kpiLabel: { fontSize: 12, color: colors.muted, fontWeight: '500' },
  kpiVal: { fontSize: 22, fontWeight: '700', color: colors.text, marginTop: 6 },
  kpiDim: { fontSize: 13, fontWeight: '500', color: colors.muted },
  kpiSub: { fontSize: 11, color: colors.muted, marginTop: 3 },
  card: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: 10 },
  linkText: { fontSize: 12, fontWeight: '600', color: colors.accent },
  barBlock: {},
  barHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 },
  barLabel: { fontSize: 13, color: colors.text, fontWeight: '500' },
  barPct: { fontSize: 13, color: colors.text, fontWeight: '700' },
  barTrack: { height: 8, backgroundColor: '#f5f5f4', borderRadius: 999, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 999 },
  snapRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#f5f5f4',
  },
  snapLabel: { fontSize: 14, color: colors.muted },
  snapVal: { fontSize: 14, fontWeight: '700', color: colors.text },
  actionRow: { flexDirection: 'row', gap: 10 },
  actionPrimary: {
    flex: 1,
    backgroundColor: colors.accent,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  actionPrimaryText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  actionSecondary: {
    flex: 1,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 13,
    alignItems: 'center',
  },
  actionSecondaryText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#f5f5f4',
    gap: 10,
  },
  itemName: { fontSize: 14, fontWeight: '600', color: colors.text },
  itemSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  actRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actQty: { fontSize: 12, fontWeight: '600', color: colors.text },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  warnBg: { backgroundColor: colors.warnBg },
  warnText: { color: colors.warnText },
  dangerBg: { backgroundColor: colors.dangerBg },
  dangerText: { color: colors.dangerText },
  pillText: { fontSize: 11, fontWeight: '600' },
  mutedText: { fontSize: 13, color: colors.muted },
});
