import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  canApprovePurchase as checkApprovePurchase,
  canLogStockEntry as checkLogStockEntry,
  canManageAccounts as checkManageAccounts,
  canManageCatalog as checkManageCatalog,
  canManageDeliveries as checkManageDeliveries,
  canManagePantry as checkManagePantry,
  canManageProduction as checkManageProduction,
  canManageQuality as checkManageQuality,
  canManageSales as checkManageSales,
  canManageSuppliers as checkManageSuppliers,
  canManageTeam as checkManageTeam,
  canQuarantineBatch as checkQuarantineBatch,
  canRequestPurchase as checkRequestPurchase,
  canViewDeliveries as checkViewDeliveries,
  canViewSales as checkViewSales,
  ROLE_META,
  type Profile,
  type UserRole,
} from '@bakery/shared';
import { supabase } from '@/lib/supabase';

interface SignInResult {
  error: string | null;
  wrongPortalRole?: UserRole;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  role: UserRole | null;
  loading: boolean;
  isOwner: boolean;
  isAdminOrOwner: boolean;
  isManagerOrOwner: boolean;
  canManageTeam: boolean;
  canManageCatalog: boolean;
  canManagePantry: boolean;
  canManageSuppliers: boolean;
  canManageProduction: boolean;
  canManageSales: boolean;
  canViewSales: boolean;
  canLogStockEntry: boolean;
  canRequestPurchase: boolean;
  canApprovePurchase: boolean;
  canQuarantineBatch: boolean;
  canManageQuality: boolean;
  canManageAccounts: boolean;
  canManageDeliveries: boolean;
  canViewDeliveries: boolean;
  signIn: (email: string, password: string, expectedRole?: UserRole) => Promise<SignInResult>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));

  const fetchProfile = useCallback(async (userId: string) => {
    if (!supabase) return null;
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, role')
      .eq('id', userId)
      .maybeSingle();
    if (error) {
      return null;
    }
    return (data as Profile | null) ?? null;
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      setSession(data.session);
      if (data.session?.user) {
        const nextProfile = await fetchProfile(data.session.user.id);
        if (active) setProfile(nextProfile);
      }
      if (active) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (nextSession?.user) {
        const nextProfile = await fetchProfile(nextSession.user.id);
        if (active) setProfile(nextProfile);
      } else {
        setProfile(null);
      }
      if (active) setLoading(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [fetchProfile]);

  const signIn = useCallback(
    async (email: string, password: string, expectedRole?: UserRole): Promise<SignInResult> => {
      if (!supabase) {
        return { error: 'Supabase is not configured yet.' };
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error || !data.user) {
        return { error: error?.message ?? 'Sign in failed.' };
      }

      if (expectedRole) {
        const nextProfile = await fetchProfile(data.user.id);
        if (nextProfile && nextProfile.role !== expectedRole) {
          const actualRole =
            nextProfile.role === 'manager' ? 'counter_manager' : nextProfile.role;
          if (actualRole !== expectedRole) {
            await supabase.auth.signOut();
            setProfile(null);
            setSession(null);
            return {
              error: `This account is assigned to ${ROLE_META[actualRole].label}. Use that login portal instead.`,
              wrongPortalRole: actualRole,
            };
          }
        }
      }

      return { error: null };
    },
    [fetchProfile],
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!session?.user) return;
    const nextProfile = await fetchProfile(session.user.id);
    setProfile(nextProfile);
  }, [fetchProfile, session]);

  const rawRole = profile?.role ?? null;
  const role: UserRole | null = rawRole === 'manager' ? 'counter_manager' : rawRole;

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        role,
        loading,
        isOwner: role === 'owner',
        isAdminOrOwner: role === 'owner' || role === 'admin',
        isManagerOrOwner:
          role === 'owner' || role === 'admin' || role === 'general_manager',
        canManageTeam: checkManageTeam(role),
        canManageCatalog: checkManageCatalog(role),
        canManagePantry: checkManagePantry(role),
        canManageSuppliers: checkManageSuppliers(role),
        canManageProduction: checkManageProduction(role),
        canManageSales: checkManageSales(role),
        canViewSales: checkViewSales(role),
        canLogStockEntry: checkLogStockEntry(role),
        canRequestPurchase: checkRequestPurchase(role),
        canApprovePurchase: checkApprovePurchase(role),
        canQuarantineBatch: checkQuarantineBatch(role),
        canManageQuality: checkManageQuality(role),
        canManageAccounts: checkManageAccounts(role),
        canManageDeliveries: checkManageDeliveries(role),
        canViewDeliveries: checkViewDeliveries(role),
        signIn,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
