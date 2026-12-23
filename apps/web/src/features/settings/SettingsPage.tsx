import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Pencil,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { ROLE_META, USER_ROLES, type UserRole } from '@bakery/shared';
import { useAuth } from '@/features/auth/AuthContext';
import { supabase } from '@/lib/supabase';

interface TeamMember {
  id: string;
  full_name: string | null;
  role: UserRole;
  email: string;
  created_at: string | null;
}

export function SettingsPage() {
  const { user, isOwner, refreshProfile } = useAuth();
  const selectableRoles = isOwner
    ? USER_ROLES
    : USER_ROLES.filter((r) => r !== 'owner');
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newRole, setNewRole] = useState<UserRole>('staff');
  const [creating, setCreating] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('staff');
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const callManageTeam = useCallback(async <T,>(payload: Record<string, unknown>): Promise<T> => {
    if (!supabase) throw new Error('Supabase is not configured.');
    const { data, error: invokeError } = await supabase.functions.invoke('manage-team', {
      body: payload,
    });
    if (invokeError) {
      throw new Error(invokeError.message);
    }
    if (data && typeof data === 'object' && 'error' in data && data.error) {
      throw new Error(String((data as { error: unknown }).error));
    }
    return data as T;
  }, []);

  const loadMembers = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    try {
      const res = await callManageTeam<{ members: TeamMember[] }>({ action: 'list' });
      const roleOrder: Record<UserRole, number> = {
        owner: 0,
        admin: 1,
        general_manager: 2,
        counter_manager: 3,
        kitchen_manager: 4,
        pantry_manager: 5,
        quality_manager: 6,
        accounts_manager: 7,
        delivery_manager: 8,
        staff: 9,
        manager: 10,
      };
      const sorted = [...(res.members ?? [])].sort(
        (a, b) =>
          roleOrder[a.role] - roleOrder[b.role] ||
          (a.full_name ?? a.email).localeCompare(b.full_name ?? b.email),
      );
      setMembers(sorted);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load team members.');
    }
    setLoading(false);
  }, [callManageTeam]);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  async function handleQuickRoleChange(target: TeamMember, nextRole: UserRole) {
    setSavingId(target.id);
    setError(null);
    setNotice(null);
    try {
      await callManageTeam({ action: 'update', id: target.id, role: nextRole });
      setMembers((prev) => prev.map((m) => (m.id === target.id ? { ...m, role: nextRole } : m)));
      setNotice(`Updated role for ${target.full_name || target.email}.`);
      if (target.id === user?.id) await refreshProfile();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update role.');
    }
    setSavingId(null);
  }

  async function handleCreateMember(e: FormEvent) {
    e.preventDefault();
    setAddError(null);
    setNotice(null);
    if (newPassword.length < 8) {
      setAddError('Password must be at least 8 characters.');
      return;
    }

    setCreating(true);
    try {
      await callManageTeam({
        action: 'create',
        full_name: newName.trim(),
        email: newEmail.trim(),
        password: newPassword,
        role: newRole,
      });
      setAddOpen(false);
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('staff');
      setShowPassword(false);
      setNotice('Team member added.');
      await loadMembers();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Could not create team member.');
    }
    setCreating(false);
  }

  function openEdit(member: TeamMember) {
    setEditingMember(member);
    setEditName(member.full_name ?? '');
    setEditRole(member.role);
    setEditError(null);
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingMember) return;
    setEditSaving(true);
    setEditError(null);
    setNotice(null);
    try {
      await callManageTeam({
        action: 'update',
        id: editingMember.id,
        full_name: editName.trim(),
        role: editingMember.id === user?.id ? 'owner' : editRole,
      });
      setEditingMember(null);
      setNotice(`Updated ${editName.trim() || editingMember.email}.`);
      if (editingMember.id === user?.id) await refreshProfile();
      await loadMembers();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Could not update member.');
    }
    setEditSaving(false);
  }

  async function handleRemove(member: TeamMember) {
    if (member.id === user?.id) return;
    const confirmed = window.confirm(
      `Remove "${member.full_name || member.email}" from the bakery? They will no longer be able to sign in.`,
    );
    if (!confirmed) return;

    setSavingId(member.id);
    setError(null);
    setNotice(null);
    try {
      await callManageTeam({ action: 'delete', id: member.id });
      setNotice(`Removed ${member.full_name || member.email}.`);
      await loadMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove member.');
    }
    setSavingId(null);
  }

  return (
    <div className="space-y-6 pb-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-stone-900">Settings &amp; Team Roles</h1>
          <p className="text-sm text-stone-600 mt-1">
            Add, edit, or remove Owner, Counter Manager, and Worker accounts directly. Changes are enforced securely server-side.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setAddError(null);
            setAddOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-bakery-600 hover:bg-bakery-700 text-white text-sm font-medium px-4 py-2 transition-colors"
        >
          <UserPlus className="w-4 h-4" /> Add Team Member
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {USER_ROLES.map((role) => (
          <div key={role} className="bg-white border border-stone-200 rounded-xl p-3.5 flex flex-col justify-between gap-2">
            <div>
              <p className="font-medium text-xs text-stone-900">{ROLE_META[role].label}</p>
              <p className="text-[11px] text-stone-500 mt-1 line-clamp-2">{ROLE_META[role].description}</p>
            </div>
            <a
              href={`/login/${ROLE_META[role].slug}`}
              target="_blank"
              rel="noreferrer"
              className="text-[11px] font-mono text-bakery-700 hover:underline truncate"
            >
              /login/{ROLE_META[role].slug}
            </a>
          </div>
        ))}
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-800 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 text-sm text-emerald-900 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-medium text-emerald-800 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-bakery-700" />
            <h2 className="font-semibold text-sm text-stone-900">Team Members ({members.length})</h2>
          </div>
        </div>

        {loading ? (
          <div className="p-6 text-sm text-stone-500">Loading team members...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-stone-50 border-b border-stone-200 text-xs text-stone-600">
                <tr>
                  <th className="px-5 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-5 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {members.map((member) => {
                  const isSelf = member.id === user?.id;
                  const targetLockedForAdmin = !isOwner && member.role === 'owner';
                  const busy = savingId === member.id;
                  return (
                    <tr key={member.id} className="hover:bg-stone-50/70">
                      <td className="px-5 py-3.5 font-medium text-stone-900">
                        {member.full_name || 'Unnamed user'}
                        {isSelf && (
                          <span className="ml-2 text-xs font-normal text-stone-500">(you)</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-stone-600">{member.email || '—'}</td>
                      <td className="px-4 py-3.5">
                        <select
                          value={member.role}
                          disabled={busy || isSelf || targetLockedForAdmin}
                          onChange={(e) => handleQuickRoleChange(member, e.target.value as UserRole)}
                          className="rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm text-stone-800 disabled:opacity-60"
                        >
                          {(targetLockedForAdmin ? USER_ROLES : selectableRoles).map((r) => (
                            <option key={r} value={r}>
                              {ROLE_META[r].label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={busy || targetLockedForAdmin}
                            onClick={() => openEdit(member)}
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white hover:bg-stone-100 disabled:opacity-40 disabled:cursor-not-allowed px-2.5 py-1.5 text-xs font-medium text-stone-700"
                          >
                            <Pencil className="w-3.5 h-3.5" /> Edit
                          </button>
                          <button
                            type="button"
                            disabled={busy || isSelf || targetLockedForAdmin}
                            onClick={() => handleRemove(member)}
                            title={
                              isSelf
                                ? 'You cannot remove your own account'
                                : targetLockedForAdmin
                                  ? 'Only the Owner can remove an Owner account'
                                  : 'Remove member'
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed px-2.5 py-1.5 text-xs font-medium text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Remove
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Team Member Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
              <h2 className="font-semibold text-stone-900">Add Team Member</h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                aria-label="Close modal"
                className="text-stone-400 hover:text-stone-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateMember} className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Full name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Rahul Sharma"
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="e.g. rahul@yourbakery.com"
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">
                  Password (min 8 characters)
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Set login password"
                    className="w-full rounded-lg border border-stone-300 px-3 py-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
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
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Role</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                >
                  {selectableRoles.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_META[r].label}
                    </option>
                  ))}
                </select>
              </div>

              {addError && (
                <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-800">
                  {addError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white"
                >
                  {creating ? 'Adding...' : 'Create Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Team Member Modal */}
      {editingMember && (
        <div className="fixed inset-0 z-50 bg-stone-900/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-stone-200 w-full max-w-md shadow-lg">
            <div className="flex items-center justify-between px-5 py-4 border-b border-stone-200">
              <h2 className="font-semibold text-stone-900">Edit Team Member</h2>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                aria-label="Close modal"
                className="text-stone-400 hover:text-stone-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Email</label>
                <p className="text-sm text-stone-600 bg-stone-50 border border-stone-200 rounded-lg px-3 py-2">
                  {editingMember.email}
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Full name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-bakery-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-stone-700 mb-1">Role</label>
                <select
                  value={editRole}
                  disabled={editingMember.id === user?.id}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-bakery-500"
                >
                  {selectableRoles.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_META[r].label}
                    </option>
                  ))}
                </select>
              </div>

              {editError && (
                <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-sm text-red-800">
                  {editError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingMember(null)}
                  className="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="rounded-lg bg-bakery-600 hover:bg-bakery-700 disabled:opacity-50 px-4 py-2 text-sm font-medium text-white"
                >
                  {editSaving ? 'Saving...' : 'Save changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
