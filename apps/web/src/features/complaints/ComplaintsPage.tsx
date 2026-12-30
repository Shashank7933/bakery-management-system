import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  MessageSquareWarning,
  Plus,
  RefreshCw,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  canManageComplaints,
  canViewAllComplaints,
  ROLE_META,
  type Complaint,
  type ComplaintCategory,
  type ComplaintPriority,
  type ComplaintStatus,
  type UserRole,
} from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { supabase } from '@/lib/supabase';

const CATEGORY_LABELS: Record<ComplaintCategory, string> = {
  stock: 'Stock / Pantry',
  equipment: 'Equipment',
  quality: 'Product Quality',
  hygiene: 'Hygiene / Safety',
  counter: 'Counter / Customer',
  delivery: 'Delivery',
  staff: 'Staff / Team',
  other: 'Other',
};

const PRIORITY_STYLE: Record<ComplaintPriority, string> = {
  low: 'bg-stone-100 text-stone-700',
  normal: 'bg-sky-100 text-sky-800',
  high: 'bg-amber-100 text-amber-800',
  urgent: 'bg-red-100 text-red-800',
};

const STATUS_STYLE: Record<ComplaintStatus, string> = {
  open: 'bg-red-100 text-red-800',
  in_progress: 'bg-amber-100 text-amber-800',
  resolved: 'bg-emerald-100 text-emerald-800',
  dismissed: 'bg-stone-200 text-stone-700',
};

const STATUS_LABEL: Record<ComplaintStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Solved',
  dismissed: 'Dismissed',
};

function formatRoleLabel(roleKey: string | null): string {
  if (!roleKey) return 'Staff';
  const meta = ROLE_META[roleKey as UserRole];
  return meta ? meta.label : roleKey;
}

export function ComplaintsPage() {
  const { role, user } = useAuth();
  const isResolver = canManageComplaints(role);
  const isReportViewer = canViewAllComplaints(role) && !isResolver;

  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 200);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showSolvedBox, setShowSolvedBox] = useState(true);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  // Resolution state
  const [resolutionNote, setResolutionNote] = useState('');
  const [savingUpdate, setSavingUpdate] = useState(false);

  // New complaint form
  const [showNewForm, setShowNewForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ComplaintCategory>('stock');
  const [priority, setPriority] = useState<ComplaintPriority>('normal');
  const [submitting, setSubmitting] = useState(false);

  const loadComplaints = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    const { data, error: fetchError } = await supabase
      .from('complaints')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (fetchError) {
      setError(fetchError.message);
    } else {
      const list = (data ?? []) as Complaint[];
      setComplaints(list);
      setSelectedId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        return list[0]?.id ?? null;
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadComplaints();
  }, [loadComplaints]);

  const counts = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let urgent = 0;
    let solved = 0;
    for (const c of complaints) {
      if (c.status === 'open') open++;
      if (c.status === 'in_progress') inProgress++;
      if (c.status === 'resolved' || c.status === 'dismissed') solved++;
      if (
        (c.status === 'open' || c.status === 'in_progress') &&
        (c.priority === 'urgent' || c.priority === 'high')
      ) {
        urgent++;
      }
    }
    return { open, inProgress, urgent, solved };
  }, [complaints]);

  const filteredComplaints = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return complaints;
    return complaints.filter((c) =>
      [c.title, c.description, c.submitted_by_name ?? '', c.category]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
  }, [complaints, debouncedSearch]);

  const activeComplaints = useMemo(
    () => filteredComplaints.filter((c) => c.status === 'open' || c.status === 'in_progress'),
    [filteredComplaints],
  );

  const solvedComplaints = useMemo(
    () => filteredComplaints.filter((c) => c.status === 'resolved' || c.status === 'dismissed'),
    [filteredComplaints],
  );

  const selected = useMemo(
    () =>
      complaints.find((c) => c.id === selectedId) ??
      activeComplaints[0] ??
      solvedComplaints[0] ??
      null,
    [complaints, activeComplaints, solvedComplaints, selectedId],
  );

  useEffect(() => {
    setResolutionNote(selected?.resolution_note ?? '');
  }, [selected?.id, selected?.resolution_note]);

  async function handleSubmitComplaint(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    if (!title.trim() || !description.trim()) {
      setError('Please enter both a subject and details for the complaint.');
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);

    const { error: insertError } = await supabase.from('complaints').insert({
      title: title.trim(),
      description: description.trim(),
      category,
      priority,
    });

    setSubmitting(false);

    if (insertError) {
      setError(insertError.message);
      return;
    }

    setTitle('');
    setDescription('');
    setCategory('stock');
    setPriority('normal');
    setShowNewForm(false);
    setNotice('Complaint submitted to the General Manager.');
    await loadComplaints();
  }

  /** One-click checkbox tick to move complaint between Active Box and Solved Box. */
  async function handleToggleSolved(complaint: Complaint, e: React.MouseEvent) {
    e.stopPropagation();
    if (!supabase || !isResolver) return;

    const isCurrentlySolved = complaint.status === 'resolved' || complaint.status === 'dismissed';
    const nextStatus: ComplaintStatus = isCurrentlySolved ? 'open' : 'resolved';

    setTogglingId(complaint.id);
    setError(null);
    setNotice(null);

    const { error: updateError } = await supabase
      .from('complaints')
      .update({
        status: nextStatus,
        resolved_by: nextStatus === 'resolved' ? user?.id ?? null : null,
        resolved_at: nextStatus === 'resolved' ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', complaint.id);

    setTogglingId(null);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    setShowSolvedBox(true);
    setNotice(
      nextStatus === 'resolved'
        ? `Complaint #${complaint.id} ticked and moved to Solved.`
        : `Complaint #${complaint.id} reopened and moved back to Active.`,
    );
    await loadComplaints();
  }

  async function handleStatusUpdate(nextStatus: ComplaintStatus) {
    if (!supabase || !selected || !isResolver) return;
    setSavingUpdate(true);
    setError(null);
    setNotice(null);

    const isClosing = nextStatus === 'resolved' || nextStatus === 'dismissed';
    const { error: updateError } = await supabase
      .from('complaints')
      .update({
        status: nextStatus,
        resolution_note: resolutionNote.trim() || null,
        resolved_by: isClosing ? user?.id ?? null : null,
        resolved_at: isClosing ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', selected.id);

    setSavingUpdate(false);

    if (updateError) {
      setError(updateError.message);
      return;
    }

    if (isClosing) setShowSolvedBox(true);
    setNotice(`Complaint #${selected.id} marked as ${STATUS_LABEL[nextStatus]}.`);
    await loadComplaints();
  }

  function renderComplaintRow(c: Complaint, solvedView: boolean) {
    const isBusy = togglingId === c.id;
    return (
      <div
        key={c.id}
        onClick={() => setSelectedId(c.id)}
        className={`w-full text-left px-3.5 py-3 flex items-start gap-3 cursor-pointer transition-colors ${
          selected?.id === c.id
            ? solvedView
              ? 'bg-emerald-50/70'
              : 'bg-bakery-50'
            : 'hover:bg-stone-50'
        }`}
      >
        {/* One-Click Tick Checkbox */}
        {isResolver ? (
          <button
            type="button"
            disabled={isBusy}
            onClick={(e) => handleToggleSolved(c, e)}
            title={solvedView ? 'Untick to move back to Active' : 'Tick to mark Solved'}
            aria-label={
              solvedView
                ? `Reopen complaint ${c.id}`
                : `Mark complaint ${c.id} as solved`
            }
            className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors disabled:opacity-50 ${
              solvedView
                ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                : 'bg-white border-stone-300 text-transparent hover:border-emerald-500 hover:bg-emerald-50'
            }`}
          >
            <Check className="w-3.5 h-3.5 stroke-[3]" />
          </button>
        ) : (
          <div
            className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
              solvedView
                ? 'bg-emerald-100 border-emerald-300 text-emerald-700'
                : 'bg-stone-50 border-stone-200 text-transparent'
            }`}
          >
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          </div>
        )}

        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <p
              className={`font-semibold text-sm line-clamp-1 ${
                solvedView ? 'line-through text-stone-500' : 'text-stone-900'
              }`}
            >
              #{c.id} · {c.title}
            </p>
            <span
              className={`shrink-0 px-2 py-0.5 rounded-full text-xs font-semibold uppercase ${STATUS_STYLE[c.status]}`}
            >
              {STATUS_LABEL[c.status]}
            </span>
          </div>

          <p className={`text-xs line-clamp-1 ${solvedView ? 'text-stone-400' : 'text-stone-600'}`}>
            {c.description}
          </p>

          <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-500">
            <span
              className={`px-1.5 py-0.5 rounded font-semibold capitalize ${PRIORITY_STYLE[c.priority]}`}
            >
              {c.priority}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">
              {CATEGORY_LABELS[c.category]}
            </span>
            <span className="truncate">
              · {c.submitted_by_name ?? 'Staff'} ({formatRoleLabel(c.submitted_by_role)})
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 lg:h-full lg:min-h-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900 inline-flex items-center gap-2.5">
            {isResolver
              ? 'Complaints Inbox'
              : isReportViewer
                ? 'Complaints Report'
                : 'Raise a Complaint'}
            {isReportViewer && (
              <span className="px-2 py-0.5 rounded-full bg-stone-200 text-stone-700 text-xs font-medium">
                Read-only
              </span>
            )}
          </h1>
          <p className="text-sm text-stone-500 mt-0.5">
            {isResolver
              ? 'Tick any complaint checkbox to move it straight into the Solved box.'
              : isReportViewer
                ? 'View-only report of all active & solved complaints. Only the General Manager can solve or modify them.'
                : 'Send an issue directly to the General Manager and track when it moves to Solved.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative hidden sm:block">
            <Search className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search complaints..."
              className="w-48 rounded-lg border border-stone-300 bg-white pl-8 pr-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
          </div>
          {!isReportViewer && (
            <button
              type="button"
              onClick={() => setShowNewForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-3.5 py-2 transition-colors"
            >
              <Plus className="w-4 h-4" />
              New Complaint
            </button>
          )}
          <button
            type="button"
            onClick={loadComplaints}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-sm font-medium px-3 py-2"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {notice && (
        <div className="shrink-0 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs font-medium hover:underline">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="shrink-0 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5 text-sm text-red-800 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </span>
          <button type="button" onClick={() => setError(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* New Complaint Form */}
      {showNewForm && !isReportViewer && (
        <form
          onSubmit={handleSubmitComplaint}
          className="shrink-0 bg-white border border-bakery-300 rounded-2xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm text-stone-900">Submit Issue to General Manager</h2>
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="text-stone-400 hover:text-stone-700"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Short subject (e.g. Oven #2 door latch loose)"
              className="sm:col-span-2 rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            >
              {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as ComplaintPriority)}
              className="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
            >
              <option value="low">Low Priority</option>
              <option value="normal">Normal Priority</option>
              <option value="high">High Priority</option>
              <option value="urgent">Urgent</option>
            </select>
          </div>

          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder="Describe the problem clearly so the General Manager can solve it quickly..."
            className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
          />

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 px-4 py-1.5 text-xs font-semibold text-white"
            >
              <Send className="w-3.5 h-3.5" />
              {submitting ? 'Sending...' : 'Send Complaint'}
            </button>
          </div>
        </form>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 shrink-0">
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">Active / Open</p>
          <p className="text-2xl font-semibold text-red-700 mt-0.5">{counts.open}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">In Progress</p>
          <p className="text-2xl font-semibold text-amber-700 mt-0.5">{counts.inProgress}</p>
        </div>
        <div className="bg-white border border-stone-200 rounded-xl p-3.5">
          <p className="text-xs text-stone-500">High / Urgent Active</p>
          <p className="text-2xl font-semibold text-stone-900 mt-0.5">{counts.urgent}</p>
        </div>
        <div className="bg-white border border-emerald-200 bg-emerald-50/40 rounded-xl p-3.5">
          <p className="text-xs text-emerald-800 font-medium">Solved Box</p>
          <p className="text-2xl font-semibold text-emerald-700 mt-0.5">{counts.solved}</p>
        </div>
      </div>

      {/* Main Split View: Two Separate Boxes (Active + Solved) on Left, Detail on Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:flex-1 lg:min-h-0 lg:overflow-hidden">
        <div className="lg:col-span-6 flex flex-col gap-3 lg:min-h-0 lg:h-full overflow-hidden">
          {/* Box 1: Active / Pending Complaints */}
          <div className="bg-white border border-stone-200 rounded-2xl flex flex-col flex-1 min-h-[160px] overflow-hidden">
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between shrink-0 bg-stone-50/70">
              <h2 className="font-semibold text-sm text-stone-900 inline-flex items-center gap-2">
                <MessageSquareWarning className="w-4 h-4 text-red-600" />
                Active Complaints ({activeComplaints.length})
              </h2>
              {isResolver && (
                <span className="text-xs text-stone-500">Tick checkbox to mark solved</span>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-stone-100">
              {loading ? (
                <div className="p-6 text-sm text-stone-500">Loading complaints...</div>
              ) : activeComplaints.length === 0 ? (
                <div className="p-8 text-center text-xs text-stone-400">
                  No active complaints pending
                </div>
              ) : (
                activeComplaints.map((c) => renderComplaintRow(c, false))
              )}
            </div>
          </div>

          {/* Box 2: Solved Box */}
          <div className="bg-white border border-emerald-200 rounded-2xl flex flex-col shrink-0 max-h-[45%] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowSolvedBox((prev) => !prev)}
              className="px-4 py-2.5 border-b border-emerald-100 bg-emerald-50/70 flex items-center justify-between w-full text-left shrink-0 hover:bg-emerald-50 transition-colors"
            >
              <h2 className="font-semibold text-sm text-emerald-900 inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                Solved Box ({solvedComplaints.length})
              </h2>
              <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-medium">
                {isResolver ? 'Untick checkbox to reopen' : ''}
                {showSolvedBox ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronUp className="w-4 h-4" />
                )}
              </span>
            </button>

            {showSolvedBox && (
              <div className="overflow-y-auto divide-y divide-emerald-100/70">
                {solvedComplaints.length === 0 ? (
                  <div className="p-5 text-center text-xs text-emerald-800/60">
                    Ticked / solved complaints will move here automatically.
                  </div>
                ) : (
                  solvedComplaints.map((c) => renderComplaintRow(c, true))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right Detail / Solve Panel */}
        <div className="lg:col-span-6 bg-white border border-stone-200 rounded-2xl p-5 lg:overflow-y-auto">
          {!selected ? (
            <div className="py-16 text-center text-sm text-stone-400">
              Select a complaint on the left to view details, add notes, or tick it as solved.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs text-stone-400">Complaint #{selected.id}</p>
                  <h2 className="text-lg font-semibold text-stone-900 mt-0.5">{selected.title}</h2>
                </div>
                <span
                  className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-semibold uppercase ${STATUS_STYLE[selected.status]}`}
                >
                  {STATUS_LABEL[selected.status]}
                </span>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <span
                  className={`px-2 py-0.5 rounded-full font-semibold capitalize ${PRIORITY_STYLE[selected.priority]}`}
                >
                  {selected.priority} priority
                </span>
                <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-700 font-medium">
                  {CATEGORY_LABELS[selected.category]}
                </span>
                <span className="inline-flex items-center gap-1 text-stone-500">
                  <Clock className="w-3.5 h-3.5" />
                  {new Date(selected.created_at).toLocaleString('en-IN')}
                </span>
              </div>

              <div className="bg-stone-50 border border-stone-200 rounded-xl p-3.5 text-xs space-y-1">
                <p className="text-stone-500">Submitted by</p>
                <p className="font-semibold text-stone-900">
                  {selected.submitted_by_name ?? 'Staff Member'}{' '}
                  <span className="font-normal text-stone-600">
                    ({formatRoleLabel(selected.submitted_by_role)})
                  </span>
                </p>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase text-stone-500">Details</p>
                <p className="text-sm text-stone-800 whitespace-pre-wrap leading-relaxed bg-stone-50/70 border border-stone-100 rounded-xl p-3.5">
                  {selected.description}
                </p>
              </div>

              {isResolver ? (
                <div className="pt-3 border-t border-stone-200 space-y-3">
                  <label className="flex flex-col gap-1 text-xs font-semibold text-stone-700">
                    Resolution Note (optional)
                    <textarea
                      rows={3}
                      value={resolutionNote}
                      onChange={(e) => setResolutionNote(e.target.value)}
                      placeholder="Write what was done to solve this issue..."
                      className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-bakery-500"
                    />
                  </label>

                  <div className="flex flex-wrap gap-2">
                    {selected.status === 'resolved' || selected.status === 'dismissed' ? (
                      <>
                        <button
                          type="button"
                          disabled={savingUpdate}
                          onClick={() => handleStatusUpdate('resolved')}
                          className="flex-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
                        >
                          Save Note
                        </button>
                        <button
                          type="button"
                          disabled={savingUpdate}
                          onClick={() => handleStatusUpdate('open')}
                          className="rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-amber-900"
                        >
                          Reopen to Active
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={savingUpdate}
                          onClick={() => handleStatusUpdate('in_progress')}
                          className="rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-amber-900"
                        >
                          Mark In Progress
                        </button>
                        <button
                          type="button"
                          disabled={savingUpdate}
                          onClick={() => handleStatusUpdate('resolved')}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
                        >
                          <Check className="w-4 h-4 stroke-[2.5]" />
                          Tick &amp; Move to Solved
                        </button>
                        <button
                          type="button"
                          disabled={savingUpdate}
                          onClick={() => handleStatusUpdate('dismissed')}
                          className="rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 px-3 py-2 text-xs font-medium text-stone-600"
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                selected.resolution_note && (
                  <div className="pt-3 border-t border-stone-200 space-y-1">
                    <p className="text-xs font-semibold uppercase text-emerald-700">
                      General Manager Response
                    </p>
                    <p className="text-sm text-emerald-950 bg-emerald-50 border border-emerald-200 rounded-xl p-3.5">
                      {selected.resolution_note}
                    </p>
                  </div>
                )
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
