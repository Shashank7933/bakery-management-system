import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import type { Session } from '@supabase/supabase-js';
import type { Profile } from '@bakery/shared';
import { AlertsScreen } from '../features/alerts/AlertsScreen';
import { LoginScreen } from '../features/auth/LoginScreen';
import { CatalogScreen } from '../features/catalog/CatalogScreen';
import { DashboardScreen } from '../features/dashboard/DashboardScreen';
import { QuickEntryScreen } from '../features/quick-entry/QuickEntryScreen';
import { StockScreen } from '../features/stock/StockScreen';
import { applyOtaUpdate, checkAndFetchOtaUpdate } from '../lib/otaUpdates';
import { supabase } from '../lib/supabase';
import { colors } from '../lib/theme';

type TabKey = 'home' | 'stock' | 'alerts' | 'entry' | 'catalog';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'home', label: 'Dashboard' },
  { key: 'stock', label: 'Stock' },
  { key: 'alerts', label: 'Alerts' },
  { key: 'entry', label: 'Add' },
  { key: 'catalog', label: 'Catalog' },
];

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [tab, setTab] = useState<TabKey>('home');
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    let active = true;
    checkAndFetchOtaUpdate().then((isReady) => {
      if (active && isReady) {
        setUpdateReady(true);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;

    async function loadProfile(userId: string) {
      if (!supabase) return null;
      const { data } = await supabase
        .from('profiles')
        .select('id, full_name, role')
        .eq('id', userId)
        .maybeSingle();
      return (data as Profile | null) ?? null;
    }

    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      if (data.session?.user) {
        setProfile(await loadProfile(data.session.user.id));
      }
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, next) => {
      if (!active) return;
      setSession(next);
      if (next?.user) {
        setProfile(await loadProfile(next.user.id));
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  async function handleSignOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
    setTab('home');
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.center}>
        <StatusBar style="dark" />
        <ActivityIndicator color={colors.accent} size="large" />
      </SafeAreaView>
    );
  }

  if (!session) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar style="dark" />
        <LoginScreen />
      </SafeAreaView>
    );
  }

  if (!profile) {
    return (
      <SafeAreaView style={styles.center}>
        <StatusBar style="dark" />
        <Text style={styles.pendingTitle}>Role Pending</Text>
        <Text style={styles.pendingText}>
          Ask the Owner to assign your account in Supabase profiles.
        </Text>
        <Pressable style={styles.pendingBtn} onPress={handleSignOut}>
          <Text style={styles.pendingBtnText}>Sign out</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      {updateReady && (
        <View style={styles.updateBanner}>
          <Text style={styles.updateBannerText}>New update ready</Text>
          <View style={styles.updateActions}>
            <Pressable style={styles.updateBtn} onPress={() => applyOtaUpdate()}>
              <Text style={styles.updateBtnText}>Restart</Text>
            </Pressable>
            <Pressable onPress={() => setUpdateReady(false)} hitSlop={8}>
              <Text style={styles.updateDismiss}>Later</Text>
            </Pressable>
          </View>
        </View>
      )}
      <View style={styles.body}>
        {tab === 'home' && (
          <DashboardScreen profile={profile} onNavigate={setTab} onSignOut={handleSignOut} />
        )}
        {tab === 'stock' && <StockScreen />}
        {tab === 'alerts' && <AlertsScreen />}
        {tab === 'entry' && <QuickEntryScreen />}
        {tab === 'catalog' && <CatalogScreen profile={profile} onSignOut={handleSignOut} />}
      </View>

      <View style={styles.tabBar}>
        {TABS.map((t) => (
          <Pressable
            key={t.key}
            style={[styles.tabItem, tab === t.key && styles.tabItemActive]}
            onPress={() => setTab(t.key)}
          >
            <Text numberOfLines={1} style={[styles.tabLabel, tab === t.key && styles.tabLabelActive]}>
              {t.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  center: {
    flex: 1,
    backgroundColor: colors.bg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  body: { flex: 1 },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: 8,
    paddingHorizontal: 8,
    gap: 4,
  },
  tabItem: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 12,
    alignItems: 'center',
  },
  tabItemActive: { backgroundColor: colors.accentSoft },
  tabLabel: { fontSize: 11, fontWeight: '600', color: colors.muted },
  tabLabelActive: { color: colors.accentDark },
  pendingTitle: { fontSize: 20, fontWeight: '700', color: colors.text },
  pendingText: { fontSize: 14, color: colors.muted, textAlign: 'center', marginTop: 8 },
  pendingBtn: {
    marginTop: 18,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: colors.accent,
  },
  pendingBtnText: { color: '#fff', fontWeight: '600' },
  updateBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.accentSoft,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  updateBannerText: { fontSize: 12, fontWeight: '600', color: colors.accentDark },
  updateActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  updateBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: colors.accent,
  },
  updateBtnText: { fontSize: 11, fontWeight: '700', color: '#fff' },
  updateDismiss: { fontSize: 11, fontWeight: '600', color: colors.muted },
});
