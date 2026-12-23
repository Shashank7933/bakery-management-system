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
  Package,
  ShieldCheck,
  Store,
  Truck,
  Users,
  Wallet,
  KeyRound,
} from 'lucide-react';
import {
  getRoleBySlug,
  ROLE_META,
  USER_ROLES,
  type RoleGroup,
  type UserRole,
} from '@bakery/shared';
import { isSupabaseConfigured } from '@/lib/supabase';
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

const roleColors: Record<UserRole, { chip: string; panel: string; button: string }> = {
  owner: {
    chip: 'bg-amber-100 text-amber-800',
    panel: 'bg-amber-50 border-amber-200',
    button: 'bg-amber-700 hover:bg-amber-800',
  },
  admin: {
    chip: 'bg-slate-200 text-slate-800',
    panel: 'bg-slate-50 border-slate-200',
    button: 'bg-slate-800 hover:bg-slate-900',
  },
  general_manager: {
    chip: 'bg-indigo-100 text-indigo-800',
    panel: 'bg-indigo-50 border-indigo-200',
    button: 'bg-indigo-700 hover:bg-indigo-800',
  },
  counter_manager: {
    chip: 'bg-sky-100 text-sky-800',
    panel: 'bg-sky-50 border-sky-200',
    button: 'bg-sky-700 hover:bg-sky-800',
  },
  kitchen_manager: {
    chip: 'bg-orange-100 text-orange-800',
    panel: 'bg-orange-50 border-orange-200',
    button: 'bg-orange-600 hover:bg-orange-700',
  },
  pantry_manager: {
    chip: 'bg-bakery-100 text-bakery-800',
    panel: 'bg-bakery-50 border-bakery-200',
    button: 'bg-bakery-600 hover:bg-bakery-700',
  },
  quality_manager: {
    chip: 'bg-teal-100 text-teal-800',
    panel: 'bg-teal-50 border-teal-200',
    button: 'bg-teal-700 hover:bg-teal-800',
  },
  accounts_manager: {
    chip: 'bg-emerald-100 text-emerald-800',
    panel: 'bg-emerald-50 border-emerald-200',
    button: 'bg-emerald-700 hover:bg-emerald-800',
  },
  delivery_manager: {
    chip: 'bg-violet-100 text-violet-800',
    panel: 'bg-violet-50 border-violet-200',
    button: 'bg-violet-700 hover:bg-violet-800',
  },
  staff: {
    chip: 'bg-lime-100 text-lime-800',
    panel: 'bg-lime-50 border-lime-200',
    button: 'bg-lime-700 hover:bg-lime-800',
  },
  manager: {
    chip: 'bg-sky-100 text-sky-800',
    panel: 'bg-sky-50 border-sky-200',
    button: 'bg-sky-700 hover:bg-sky-800',
  },
};

const groupOrder: { key: RoleGroup; title: string }[] = [
  { key: 'executive', title: 'Owner, Main Admin & General Manager' },
  { key: 'department', title: 'Department Managers' },
  { key: 'floor', title: 'Bakery Floor Team' },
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
    const theme = roleColors[activeRole];
    const Icon = roleIcons[activeRole];

    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-6">
        <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-sm">
          <div className={`${theme.panel} border-b md:border-b-0 md:border-r p-8 flex flex-col justify-between`}>
            <div>
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 hover:text-stone-900"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> All role login portals
              </Link>

              <div className="flex items-center gap-3 mt-8">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${theme.chip}`}>
                  <Icon className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-xs font-medium text-stone-500 uppercase tracking-wide">
                    Bakery Login Portal
                  </p>
                  <h1 className="text-xl font-semibold text-stone-900">{meta.label}</h1>
                </div>
              </div>

              <p className="text-sm text-stone-700 mt-4 leading-relaxed">{meta.description}</p>
            </div>

            <div className="mt-8">
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-2">
                Included Screens
              </p>
              <div className="flex flex-wrap gap-1.5">
                {meta.allowedRoutes.map((route) => (
                  <span
                    key={route}
                    className="px-2.5 py-1 rounded-full bg-white/90 border border-stone-200 text-xs font-medium text-stone-700 capitalize"
                  >
                    {route}
                  </span>
                ))}
              </div>
              <p className="text-xs text-stone-500 mt-4">
                Portal URL: <code className="font-mono bg-white/70 px-1 py-0.5 rounded">/login/{meta.slug}</code>
              </p>
            </div>
          </div>

          <div className="p-8 flex flex-col justify-center">
            <h2 className="text-xl font-semibold text-stone-900">Sign in as {meta.shortLabel}</h2>
            <p className="text-sm text-stone-500 mt-1">
              Enter your assigned {meta.label.toLowerCase()} email and password.
            </p>

            {!isSupabaseConfigured && (
              <div className="mt-4 bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm text-amber-900">
                Supabase isn&apos;t connected yet. Check <code className="font-mono text-xs">apps/web/.env</code>.
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="email" className="block text-sm font-medium text-stone-700 mb-1.5">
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
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>

              <div>
                <label htmlFor="password" className="block text-sm font-medium text-stone-700 mb-1.5">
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
                    placeholder="Enter your password"
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 pr-10 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-bakery-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2.5 text-sm text-red-800 space-y-1.5">
                  <p>{error}</p>
                  {suggestedRole && (
                    <Link
                      to={`/login/${ROLE_META[suggestedRole].slug}`}
                      onClick={() => {
                        setError(null);
                        setSuggestedRole(null);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-red-900 underline"
                    >
                      Go to {ROLE_META[suggestedRole].label} login <ArrowRight className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !isSupabaseConfigured}
                className={`w-full rounded-lg ${theme.button} disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium text-sm py-2.5 transition-colors`}
              >
                {submitting ? 'Signing in...' : `Sign in to ${meta.shortLabel} Portal`}
              </button>
            </form>

            <p className="text-xs text-stone-500 mt-6">
              Accounts are created and managed by the Owner or Main Admin.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Main role selection hub (/login)
  return (
    <div className="min-h-screen bg-stone-50 py-10 px-6">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-bakery-600 text-white flex items-center justify-center">
              <Croissant className="w-6 h-6" />
            </div>
            <span className="text-xl font-semibold text-stone-900">Bakery Manager</span>
          </div>
          <h1 className="text-3xl font-semibold text-stone-900">Choose your login portal</h1>
          <p className="text-sm text-stone-600 max-w-xl mx-auto">
            Each bakery role has its own dedicated login page and permissions enforced by Supabase Row Level Security.
          </p>
        </div>

        {groupOrder.map(({ key, title }) => {
          const roles = USER_ROLES.filter((r) => ROLE_META[r].group === key);
          return (
            <section key={key} className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-stone-500 px-1">
                {title}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {roles.map((role) => {
                  const meta = ROLE_META[role];
                  const Icon = roleIcons[role];
                  const theme = roleColors[role];
                  return (
                    <Link
                      key={role}
                      to={`/login/${meta.slug}`}
                      className="group bg-white border border-stone-200 hover:border-bakery-500 rounded-2xl p-5 flex flex-col justify-between gap-4 transition-all hover:shadow-sm"
                    >
                      <div className="flex items-start gap-3">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${theme.chip}`}>
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="font-semibold text-stone-900 text-sm">{meta.label}</h3>
                          <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                            {meta.description}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-xs pt-2 border-t border-stone-100">
                        <code className="font-mono text-stone-400">/login/{meta.slug}</code>
                        <span className="inline-flex items-center gap-1 font-medium text-bakery-700 group-hover:gap-1.5 transition-all">
                          Login <ArrowRight className="w-3.5 h-3.5" />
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
  );
}
