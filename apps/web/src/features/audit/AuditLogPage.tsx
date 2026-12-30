import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, RefreshCw, Search } from 'lucide-react';
import { ROLE_META, type Profile } from '@bakery/shared';
import { btnIcon, PageHeader, TicketChip } from '@/components/ui/Ledger';
import { SlidingTabs } from '@/components/ui/Motion';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { supabase } from '@/lib/supabase';

type TableFilter = 'all' | 'profiles' | 'salary_records' | 'expenses';

interface AuditRow {
  id: number;
  actor_id: string | null;
  table_name: string;
  action: 'INSERT' | 'UPDATE' | 'DELETE';
  record_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  created_at: string;
}

const PAGE_SIZE = 25;

const TABLE_LABELS: Record<string, string> = {
  profiles: 'Team & roles',
  salary_records: 'Salaries',
  expenses: 'Expenses',
};

const ACTION_TONE: Record<AuditRow['action'], 'positive' | 'warning' | 'negative'> = {
  INSERT: 'positive',
  UPDATE: 'warning',
  DELETE: 'negative',
};

const IGNORED_DIFF_KEYS = new Set(['updated_at', 'created_at', 'reviewed_at']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ActorLookup = Map<string, { name: string; role: string }>;

function formatVal(v: unknown, actorMap?: ActorLookup): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string' && UUID_RE.test(v)) {
    return actorMap?.get(v)?.name ?? 'Team member';
  }
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function summarizeChanges(row: AuditRow, actorMap?: ActorLookup): string {
  if (row.action === 'INSERT') {
    const n = row.new_data ?? {};
    if (row.table_name === 'salary_records') {
      return `${n.staff_name ?? 'Staff'} · ${n.pay_month ?? ''} · ₹${n.base_salary ?? 0} (${n.status ?? 'pending'})`;
    }
    if (row.table_name === 'expenses') {
      return `${n.title ?? 'Expense'} · ₹${n.amount ?? 0} (${n.approval_status ?? 'pending'})`;
    }
    if (row.table_name === 'profiles') {
      return `${n.full_name ?? 'Member'} assigned ${n.role ?? 'role'}`;
    }
    return 'Created record';
  }

  if (row.action === 'DELETE') {
    const o = row.old_data ?? {};
    return `Deleted ${String(o.title ?? o.staff_name ?? o.full_name ?? `#${row.record_id ?? ''}`)}`;
  }

  const oldObj = row.old_data ?? {};
  const newObj = row.new_data ?? {};
  const keys = Array.from(new Set([...Object.keys(oldObj), ...Object.keys(newObj)]));
  const diffs: string[] = [];
  for (const k of keys) {
    if (IGNORED_DIFF_KEYS.has(k)) continue;
    const ov = formatVal(oldObj[k], actorMap);
    const nv = formatVal(newObj[k], actorMap);
    if (ov !== nv) {
      diffs.push(`${k.replace(/_/g, ' ')}: ${ov} → ${nv}`);
    }
  }
  return diffs.length > 0 ? diffs.slice(0, 3).join(' · ') + (diffs.length > 3 ? ` (+${diffs.length - 3} more)` : '') : 'Updated metadata';
}

function formatIST(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AuditLogPage() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [tableFilter, setTableFilter] = useState<TableFilter>('all');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 200);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(
    async (offset: number, append: boolean) => {
      if (!supabase) return;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      let query = supabase
        .from('audit_logs')
        .select('id, actor_id, table_name, action, record_id, old_data, new_data, created_at', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(offset, offset + PAGE_SIZE - 1);

      if (tableFilter !== 'all') {
        query = query.eq('table_name', tableFilter);
      }

      const [logRes, profRes] = await Promise.all([
        query,
        append ? Promise.resolve({ data: null, error: null }) : supabase.from('profiles').select('id, full_name, role'),
      ]);

      if (logRes.error) {
        setError(logRes.error.message);
      } else {
        const incoming = (logRes.data ?? []) as AuditRow[];
        setRows((prev) => (append ? [...prev, ...incoming] : incoming));
        setTotalCount(logRes.count ?? incoming.length);
      }

      if (profRes.data) {
        setProfiles(profRes.data as Profile[]);
      }

      setLoading(false);
      setLoadingMore(false);
    },
    [tableFilter],
  );

  useEffect(() => {
    fetchPage(0, false);
  }, [fetchPage]);

  const actorMap = useMemo(() => {
    const map = new Map<string, { name: string; role: string }>();
    for (const p of profiles) {
      map.set(p.id, {
        name: p.full_name || 'Team member',
        role: ROLE_META[p.role]?.shortLabel ?? p.role,
      });
    }
    return map;
  }, [profiles]);

  const filtered = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) => {
      const actor = row.actor_id ? actorMap.get(row.actor_id) : null;
      const summary = summarizeChanges(row, actorMap);
      return [
        TABLE_LABELS[row.table_name] ?? row.table_name,
        row.action,
        row.record_id ?? '',
        actor?.name ?? '',
        summary,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [rows, debouncedSearch, actorMap]);

  const hasMore = rows.length < totalCount;

  return (
    <div className="space-y-5">
      <PageHeader
        meta={
          <>
            <span>Security &amp; history</span>
            <span>·</span>
            <span className="tabular-nums">{totalCount} logged events</span>
          </>
        }
        title="Audit log"
        subtitle="Read-only record of role changes, salary updates, and expense approvals."
        actions={
          <button
            type="button"
            onClick={() => fetchPage(0, false)}
            disabled={loading}
            title="Refresh"
            className={btnIcon}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.5} />
          </button>
        }
      />

      {error && (
        <div className="bg-negative-soft border border-negative/20 rounded-lg px-4 py-2.5 text-sm text-negative inline-flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.5} /> {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingTabs
          tabs={[
            { id: 'all', label: 'All events' },
            { id: 'profiles', label: 'Roles' },
            { id: 'salary_records', label: 'Salaries' },
            { id: 'expenses', label: 'Expenses' },
          ]}
          activeId={tableFilter}
          onChange={(nextId) => setTableFilter(nextId)}
        />

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" strokeWidth={1.5} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search actor or change"
            className="w-full h-9 rounded-lg border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted"
          />
        </div>
      </div>

      <div className="bg-surface border border-line rounded-xl shadow-card overflow-hidden">
        {loading ? (
          <TableSkeleton rows={8} />
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-ink-muted">
            No audit events match this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-sidebar border-b border-line text-ink-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium whitespace-nowrap">Time</th>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">Actor</th>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">Area</th>
                  <th className="px-3 py-2.5 font-medium whitespace-nowrap">Action</th>
                  <th className="px-4 py-2.5 font-medium min-w-[260px]">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((row) => {
                  const actor = row.actor_id ? actorMap.get(row.actor_id) : null;
                  return (
                    <tr key={row.id} className="hover:bg-raised/40 transition-colors">
                      <td className="px-4 py-3 font-mono text-ink-muted whitespace-nowrap">
                        {formatIST(row.created_at)}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <p className="font-medium text-ink">{actor?.name ?? 'System'}</p>
                        {actor && <p className="text-xs text-ink-muted">{actor.role}</p>}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap text-ink-secondary">
                        {TABLE_LABELS[row.table_name] ?? row.table_name}
                        {row.record_id && (
                          <span className="ml-1.5 font-mono text-ink-muted">#{row.record_id}</span>
                        )}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <TicketChip
                          code={row.action === 'INSERT' ? 'Added' : row.action === 'UPDATE' ? 'Changed' : 'Removed'}
                          tone={ACTION_TONE[row.action]}
                          showDot
                        />
                      </td>
                      <td className="px-4 py-3 text-ink-secondary leading-relaxed">
                        {summarizeChanges(row, actorMap)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {hasMore && !loading && (
          <div className="px-4 py-3 border-t border-line flex items-center justify-between gap-3 bg-sidebar/50">
            <span className="text-xs text-ink-muted font-mono tabular-nums">
              Showing {rows.length} of {totalCount}
            </span>
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => fetchPage(rows.length, true)}
              className="h-8 px-3.5 rounded-lg border border-line-strong bg-surface hover:bg-raised text-xs font-medium text-ink disabled:opacity-50 ledger-press"
            >
              {loadingMore ? 'Loading...' : 'Load more'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
