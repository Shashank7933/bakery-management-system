import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Check, RefreshCw, Wallet } from 'lucide-react';
import type { SalaryRecord } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

function formatINR(value: number): string {
  return `₹${Number(value).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function formatShortDate(iso: string | null): string {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function methodLabel(method: 'cash' | 'upi' | 'bank'): string {
  if (method === 'upi') return 'UPI';
  if (method === 'cash') return 'Cash';
  return 'Bank Transfer';
}

export function MySalaryPage() {
  const { user, profile } = useAuth();
  const [records, setRecords] = useState<SalaryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!supabase || !user?.id) return;
    setLoading(true);
    setError(null);
    const { data, error: fetchErr } = await supabase
      .from('salary_records')
      .select('*')
      .eq('profile_id', user.id)
      .order('pay_month', { ascending: false });
    if (fetchErr) {
      setError(fetchErr.message);
    } else {
      setRecords((data ?? []) as SalaryRecord[]);
    }
    setLoading(false);
  }, [user?.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const latest = records[0] ?? null;
  const latestNet = latest
    ? Math.max(0, Number(latest.base_salary) + Number(latest.bonus) - Number(latest.deductions))
    : 0;
  const latestDue = latest?.status === 'paid' ? 0 : Math.max(0, latestNet - Number(latest?.advances_paid ?? 0));

  return (
    <div className="space-y-6 pb-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-stone-400">
            Read-Only Payslips{profile?.full_name ? ` · ${profile.full_name}` : ''}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900 mt-0.5 inline-flex items-center gap-2">
            <Wallet className="w-6 h-6 text-emerald-600" />
            My Salary
          </h1>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-stone-600 p-2"
          title="Refresh"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-xs text-red-800 inline-flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {latest && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-stone-200/80 rounded-2xl p-5">
            <p className="text-xs text-stone-400">Latest Month ({latest.pay_month})</p>
            <p className="text-2xl font-semibold text-stone-900 mt-2">{formatINR(latestNet)}</p>
          </div>
          <div className="bg-white border border-stone-200/80 rounded-2xl p-5">
            <p className="text-xs text-stone-400">Advances Paid</p>
            <p className="text-2xl font-semibold text-sky-700 mt-2">{formatINR(Number(latest.advances_paid))}</p>
          </div>
          <div className="bg-white border border-stone-200/80 rounded-2xl p-5">
            <p className="text-xs text-stone-400">Balance Due</p>
            <p className={`text-2xl font-semibold mt-2 ${latestDue > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
              {formatINR(latestDue)}
            </p>
          </div>
          <div className="bg-white border border-stone-200/80 rounded-2xl p-5">
            <p className="text-xs text-stone-400">Delivery Status</p>
            <p className={`text-lg font-semibold mt-2 ${latest.status === 'paid' ? 'text-emerald-700' : 'text-amber-700'}`}>
              {latest.status === 'paid' ? 'Delivered ✓' : latest.status === 'partial' ? 'Partial' : 'Pending'}
            </p>
            {latest.paid_on && (
              <p className="text-[11px] text-stone-400 mt-1">{formatShortDate(latest.paid_on)} · {methodLabel(latest.payment_method)}</p>
            )}
          </div>
        </div>
      )}

      <div className="bg-white border border-stone-200/80 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-stone-100">
          <h2 className="text-sm font-semibold text-stone-900">Salary History</h2>
        </div>
        {loading ? (
          <div className="p-8 text-sm text-stone-400">Loading salary records...</div>
        ) : records.length === 0 ? (
          <div className="p-10 text-center text-sm text-stone-400">
            No salary records published yet for your account.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-stone-50 text-stone-500 border-b border-stone-100">
                <tr>
                  <th className="px-6 py-3 font-medium">Month</th>
                  <th className="px-3 py-3 font-medium text-right">Base</th>
                  <th className="px-3 py-3 font-medium text-right">Bonus</th>
                  <th className="px-3 py-3 font-medium text-right">Deductions</th>
                  <th className="px-3 py-3 font-medium text-right">Advances</th>
                  <th className="px-3 py-3 font-medium text-right">Net Payable</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {records.map((r) => {
                  const net = Math.max(0, Number(r.base_salary) + Number(r.bonus) - Number(r.deductions));
                  const isPaid = r.status === 'paid';
                  return (
                    <tr key={r.id} className={isPaid ? 'bg-emerald-50/30' : ''}>
                      <td className="px-6 py-3 font-semibold text-stone-900">{r.pay_month}</td>
                      <td className="px-3 py-3 text-right text-stone-700">{formatINR(Number(r.base_salary))}</td>
                      <td className="px-3 py-3 text-right text-stone-600">{formatINR(Number(r.bonus))}</td>
                      <td className="px-3 py-3 text-right text-stone-600">{formatINR(Number(r.deductions))}</td>
                      <td className="px-3 py-3 text-right text-sky-700">{formatINR(Number(r.advances_paid))}</td>
                      <td className="px-3 py-3 text-right font-semibold text-stone-900">{formatINR(net)}</td>
                      <td className="px-6 py-3">
                        {isPaid ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                              <Check className="w-3 h-3" /> Delivered
                            </span>
                            <p className="text-[10px] text-stone-500">
                              {formatShortDate(r.paid_on)} · {methodLabel(r.payment_method)}
                            </p>
                          </div>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 capitalize">
                            {r.status}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
