import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  ChefHat,
  Croissant,
  Crown,
  Eye,
  EyeOff,
  KeyRound,
  Package,
  ShieldCheck,
  Store,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  getRoleBySlug,
  ROLE_META,
  USER_ROLES,
  type RoleGroup,
  type UserRole,
} from '@bakery/shared';
import { isSupabaseConfigured } from '@/lib/supabase';
import { MorphIcon } from '@/components/ui/Motion';
import { useAuth } from './AuthContext';

const roleIcons: Record<UserRole, typeof Crown> = {
  owner: Crown,
  admin: KeyRound,
  general_manager: Briefcase,
  counter_manager: Store,
  kitchen_manager: ChefHat,
  pantry_manager: Package,
  quality_manager: ShieldCheck,
  accounts_manager: Wallet,
  delivery_manager: Truck,
  staff: Users,
  manager: Store,
};

const groupOrder: { key: RoleGroup; title: string }[] = [
  { key: 'executive', title: 'Leadership' },
  { key: 'department', title: 'Department desks' },
  { key: 'floor', title: 'Bakery floor' },
];

export function LoginPage() {
  const { roleSlug } = useParams();
  const navigate = useNavigate();
  const { signIn } = useAuth();

  const activeRole = getRoleBySlug(roleSlug);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [suggestedRole, setSuggestedRole] = useState<UserRole | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuggestedRole(null);
    setSubmitting(true);
    const result = await signIn(email, password, activeRole ?? undefined);
    if (result.error) {
      setError(result.error);
      setSuggestedRole(result.wrongPortalRole ?? null);
    } else {
      navigate('/', { replace: true });
    }
    setSubmitting(false);
  }

  // Dedicated login page for a specific role (/login/:roleSlug)
  if (activeRole) {
    const meta = ROLE_META[activeRole];
    const Icon = roleIcons[activeRole];

    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
        <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 bg-surface border border-line rounded-2xl overflow-hidden shadow-card">
          <div className="bg-sidebar border-b md:border-b-0 md:border-r border-line p-8 flex flex-col justify-between gap-8">
            <div>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-secondary hover:text-ink transition-colors"
              >
                <ArrowLeft className="w-4 h-4" strokeWidth={1.5} />
                All portals
              </Link>

              <div className="flex items-center gap-3 mt-8">
                <div className="w-10 h-10 rounded-lg bg-surface border border-line flex items-center justify-center text-accent shrink-0">
                  <Icon className="w-[18px] h-[18px]" strokeWidth={1.5} />
                </div>
                <div>
                  <p className="text-xs text-ink-muted">Role portal</p>
                  <h1 className="text-xl font-medium tracking-[-0.01em] text-ink">{meta.label}</h1>
                </div>
              </div>

              <p className="text-sm text-ink-secondary mt-4 leading-relaxed">{meta.description}</p>
            </div>

            <div className="space-y-3">
              <p className="text-xs font-medium text-ink-muted">Included screens</p>
              <div className="flex flex-wrap gap-1.5">
                {meta.allowedRoutes.map((route) => (
                  <span key={route} className="ticket-chip">
                    {route.replace(/_/g, ' ')}
                  </span>
                ))}
              </div>
              <p className="text-xs text-ink-muted pt-2">
                Route <span className="ticket-chip ml-1">/login/{meta.slug}</span>
              </p>
            </div>
          </div>

          <div className="p-8 flex flex-col justify-center">
            <h2 className="text-xl font-medium tracking-[-0.01em] text-ink">
              Sign in as {meta.shortLabel}
            </h2>
            <p className="text-sm text-ink-secondary mt-1">
              Enter your assigned {meta.label.toLowerCase()} email and password
            </p>

            {!isSupabaseConfigured && (
              <div className="mt-4 bg-warning-soft border border-warning/20 rounded-lg p-3 text-sm text-warning">
                Supabase is not connected yet. Check <code className="font-mono text-xs">apps/web/.env</code>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="email" className="block text-[13px] font-medium text-ink-secondary mb-1.5">
                  Email
                </label>
                <input
                  id="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@yourbakery.com"
                  className="w-full h-10 rounded-lg border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-muted"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-[13px] font-medium text-ink-secondary mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full h-10 rounded-lg border border-line-strong bg-surface px-3 pr-10 text-sm text-ink placeholder:text-ink-muted"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink transition-colors ledger-press"
                  >
                    <MorphIcon
                      active={showPassword}
                      className="w-4 h-4"
                      first={<Eye className="w-4 h-4" strokeWidth={1.5} />}
                      second={<EyeOff className="w-4 h-4" strokeWidth={1.5} />}
                    />
                  </button>
                </div>
              </div>

              {error && (
                <div className="bg-negative-soft border border-negative/20 rounded-lg px-3 py-2.5 text-sm text-negative space-y-1.5">
                  <p>{error}</p>
                  {suggestedRole && (
                    <Link
                      to={`/login/${ROLE_META[suggestedRole].slug}`}
                      onClick={() => {
                        setError(null);
                        setSuggestedRole(null);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-negative underline"
                    >
                      Open {ROLE_META[suggestedRole].label} login
                      <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </Link>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !isSupabaseConfigured}
                className="w-full h-10 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 disabled:cursor-not-allowed text-white font-medium text-sm transition-colors active:scale-[0.98]"
              >
                {submitting ? 'Signing in...' : `Sign in to ${meta.shortLabel} portal`}
              </button>
            </form>

            <p className="text-xs text-ink-muted mt-6">
              Accounts are issued by the Owner or Main Admin
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Main role selection hub (/login)
  return (
    <div className="min-h-screen bg-canvas py-12 px-6">
      <div className="max-w-5xl mx-auto space-y-10">
        <header className="space-y-3">
          <div className="inline-flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-accent text-white flex items-center justify-center shrink-0">
              <Croissant className="w-[18px] h-[18px]" strokeWidth={1.5} />
            </div>
            <span className="text-base font-medium text-ink">Bakery Manager</span>
          </div>
          <h1 className="text-[32px] leading-[1.15] font-medium tracking-[-0.02em] text-ink">
            Role sign-in portals
          </h1>
          <p className="text-sm text-ink-secondary max-w-xl">
            Select your assigned desk. Each portal enforces separate screen and database permissions via Row Level Security.
          </p>
        </header>

        <div className="space-y-8">
          {groupOrder.map(({ key, title }) => {
            const roles = USER_ROLES.filter((r) => ROLE_META[r].group === key);
            return (
              <section key={key} className="space-y-3">
                <h2 className="text-xs font-medium text-ink-muted">{title}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {roles.map((role) => {
                    const meta = ROLE_META[role];
                    const Icon = roleIcons[role];
                    return (
                      <Link
                        key={role}
                        to={`/login/${meta.slug}`}
                        className="group bg-surface border border-line hover:border-line-strong rounded-xl p-5 flex flex-col justify-between gap-4 shadow-card transition-colors active:scale-[0.99]"
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-8 h-8 rounded-lg bg-raised border border-line flex items-center justify-center shrink-0 text-ink-secondary group-hover:text-accent transition-colors">
                            <Icon className="w-4 h-4" strokeWidth={1.5} />
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-medium text-ink text-sm">{meta.label}</h3>
                            <p className="text-[13px] text-ink-secondary mt-1 leading-snug">
                              {meta.description}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between pt-3 border-t border-line">
                          <span className="ticket-chip">/login/{meta.slug}</span>
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary group-hover:text-accent transition-colors">
                            Sign in
                            <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
