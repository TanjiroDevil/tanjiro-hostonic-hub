import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Trash2, RefreshCw, AlertTriangle } from 'lucide-react';
import { format } from 'date-fns';
import { adminApi, type AdminUser, type AdminUserList } from '../../lib/admin-api';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';

function formatDate(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : format(date, 'MMM d, yyyy');
}

function initials(name: string, email: string): string {
  const source = (name || email || '?').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

// How each sign-in method is labelled. A person can have more than one, so the
// row shows a chip per provider instead of picking one.
const PROVIDERS: Record<string, { label: string; dot: string }> = {
  'google.com': { label: 'Google', dot: 'bg-[#EA4335]' },
  'github.com': { label: 'GitHub', dot: 'bg-gray-200' },
  password: { label: 'Email', dot: 'bg-blue-400' },
  'apple.com': { label: 'Apple', dot: 'bg-gray-300' },
  'facebook.com': { label: 'Facebook', dot: 'bg-[#1877F2]' },
  'microsoft.com': { label: 'Microsoft', dot: 'bg-[#00A4EF]' },
  'twitter.com': { label: 'X', dot: 'bg-gray-400' },
  phone: { label: 'Phone', dot: 'bg-emerald-400' },
};

function providerLabel(id: string): { label: string; dot: string } {
  const known = PROVIDERS[id];
  if (known) return known;
  const name = String(id || '').split('.')[0];
  return { label: name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Other', dot: 'bg-gray-400' };
}

function ProviderChips({ providers }: { providers: string[] }) {
  if (!providers || providers.length === 0) return null;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5">
      {providers.map((id) => {
        const meta = providerLabel(id);
        return (
          <span
            key={id}
            className="inline-flex items-center gap-1.5 rounded-full border border-gray-700/60 bg-gray-900/60 px-2 py-0.5 text-[11px] font-medium text-gray-300"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
            {meta.label}
          </span>
        );
      })}
    </div>
  );
}

function Avatar({ user }: { user: AdminUser }) {
  const [broken, setBroken] = useState(false);
  const showImage = user.photoURL && !broken;
  return (
    <div className="h-10 w-10 shrink-0 rounded-full bg-gradient-to-br from-blue-500/30 to-indigo-500/30 ring-1 ring-gray-700/60 flex items-center justify-center overflow-hidden">
      {showImage ? (
        <img
          src={user.photoURL}
          alt={user.displayName || user.email}
          onError={() => setBroken(true)}
          className="h-10 w-10 rounded-full object-cover"
        />
      ) : (
        <span className="text-xs font-semibold text-blue-200">{initials(user.displayName, user.email)}</span>
      )}
    </div>
  );
}

export function AdminUsers() {
  const [list, setList] = useState<AdminUserList | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<AdminUser | null>(null);
  const [confirmText, setConfirmText] = useState('');

  const users = list?.users ?? [];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.users();
      setList(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the users.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (uid: string, action: () => Promise<unknown>) => {
    setBusy(uid);
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That action failed.');
    } finally {
      setBusy(null);
    }
  };

  const openDelete = (user: AdminUser) => {
    setError(null);
    setConfirmText('');
    setPendingDelete(user);
  };

  const confirmDelete = async () => {
    const target = pendingDelete;
    if (!target) return;
    setPendingDelete(null);
    await run(target.uid, () => adminApi.deleteUser(target.uid, target.email || target.uid));
  };

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return users;
    return users.filter(
      (u) => u.email.toLowerCase().includes(term) || u.displayName.toLowerCase().includes(term) || u.uid.includes(term)
    );
  }, [users, query]);

  const deleteEmail = (pendingDelete?.email || pendingDelete?.uid || '').toLowerCase();
  const canDelete = !!pendingDelete && confirmText.trim().toLowerCase() === deleteEmail;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">Users Management</h1>
          <p className="text-gray-400 mt-1 text-sm">
            {loading
              ? 'Loading…'
              : `${list?.total ?? 0} accounts${list && list.profileOnly > 0 ? ` · ${list.profileOnly} without an account` : ''}`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search users..."
            className="w-full sm:w-64 bg-gray-800/40 border border-gray-700/50 rounded-lg px-4 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
          />
          <button
            onClick={() => void load()}
            className="inline-flex shrink-0 items-center gap-2 bg-gray-800/60 hover:bg-gray-700/60 border border-gray-700/50 text-gray-200 px-3 sm:px-4 py-2 rounded-lg text-sm transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 px-4 py-3 text-sm">
          {error}
        </div>
      )}

      <div className="bg-gray-800/40 backdrop-blur-sm rounded-xl border border-gray-700/50 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-700/50">
                <th className="px-4 sm:px-6 py-4 text-left text-sm font-semibold text-gray-300">User</th>
                <th className="hidden sm:table-cell px-4 sm:px-6 py-4 text-left text-sm font-semibold text-gray-300">Role</th>
                <th className="hidden md:table-cell px-6 py-4 text-left text-sm font-semibold text-gray-300">Joined</th>
                <th className="hidden md:table-cell px-6 py-4 text-left text-sm font-semibold text-gray-300">Last sign-in</th>
                <th className="px-4 sm:px-6 py-4 text-right text-sm font-semibold text-gray-300">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 && !loading ? (
                <tr>
                  <td colSpan={5} className="px-6 py-10 text-center text-gray-400">
                    No accounts yet.
                  </td>
                </tr>
              ) : (
                visible.map((user) => (
                  <tr key={user.uid} className="border-b border-gray-700/50 last:border-0 hover:bg-gray-800/30 transition-colors">
                    <td className="px-4 sm:px-6 py-4">
                      <div className="flex items-start sm:items-center gap-3">
                        <Avatar user={user} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-white truncate max-w-[12rem] sm:max-w-none">
                              {user.displayName || 'Unnamed User'}
                            </span>
                            {!user.inProfile && (
                              <span className="rounded-full border border-gray-700/60 bg-gray-900/60 px-2 py-0.5 text-[11px] font-medium text-gray-400">
                                No profile
                              </span>
                            )}
                            {!user.inAuth && (
                              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                                No account
                              </span>
                            )}
                            <span
                              className={`ml-auto sm:hidden rounded-full px-2 py-0.5 text-[11px] font-medium ${
                                user.isOwner ? 'bg-blue-500/20 text-blue-400' : 'bg-gray-500/20 text-gray-400'
                              }`}
                            >
                              {user.isOwner ? 'Admin' : 'User'}
                            </span>
                            {user.disabled && (
                              <span className="rounded-full border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[11px] font-medium text-red-300">
                                Disabled
                              </span>
                            )}
                          </div>
                          <div className="text-sm text-gray-400 truncate max-w-[14rem] sm:max-w-none">{user.email || user.uid}</div>
                          <ProviderChips providers={user.providers} />
                          <div className="mt-1 space-y-0.5 text-[11px] leading-tight text-gray-500 md:hidden">
                            <div>Joined {formatDate(user.createdAt)}</div>
                            <div>Last sign-in {formatDate(user.lastLoginAt)}</div>
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="hidden sm:table-cell px-4 sm:px-6 py-4">
                      <span
                        className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${
                          user.isOwner ? 'bg-blue-500/20 text-blue-400' : 'bg-gray-500/20 text-gray-400'
                        }`}
                      >
                        {user.isOwner ? 'Admin' : 'User'}
                      </span>
                    </td>
                    <td className="hidden md:table-cell px-6 py-4 text-sm text-gray-300 whitespace-nowrap">{formatDate(user.createdAt)}</td>
                    <td className="hidden md:table-cell px-6 py-4 text-sm text-gray-300 whitespace-nowrap">{formatDate(user.lastLoginAt)}</td>
                    <td className="px-2 sm:px-6 py-4">
                      <div className="flex items-center justify-end">
                        <button
                          onClick={() => openDelete(user)}
                          disabled={busy === user.uid || user.isOwner}
                          title={user.isOwner ? 'The admin account cannot be deleted here' : 'Delete user'}
                          className="p-2 rounded-lg text-gray-300 hover:text-red-400 hover:bg-gray-700/50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={!!pendingDelete} onOpenChange={(open) => { if (!open) setPendingDelete(null); }}>
        <DialogContent className="bg-gray-900 border border-gray-700/60 text-gray-100">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-white">
              <AlertTriangle className="h-5 w-5 text-red-400" />
              Delete this account?
            </DialogTitle>
            <DialogDescription className="text-gray-400">
              This deletes the Firebase account and its profile. The person will no longer be able to sign in, and this
              cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="rounded-lg border border-gray-700/60 bg-gray-800/60 px-4 py-3 text-sm text-gray-200">
              <div>{pendingDelete?.displayName || 'Unnamed User'}</div>
              <div className="text-gray-400">{pendingDelete?.email || pendingDelete?.uid}</div>
            </div>
            <label className="block text-sm text-gray-400">
              Type the email to confirm:
              <Input
                autoFocus
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={pendingDelete?.email || pendingDelete?.uid || ''}
                className="mt-2 bg-gray-800/60 border-gray-700 text-white"
              />
            </label>
          </div>
          <DialogFooter>
            <button
              onClick={() => setPendingDelete(null)}
              className="px-4 py-2 rounded-lg border border-gray-700/60 text-gray-200 hover:bg-gray-800/60 text-sm"
            >
              Cancel
            </button>
            <button
              onClick={() => void confirmDelete()}
              disabled={!canDelete}
              className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-sm disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Delete account
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
