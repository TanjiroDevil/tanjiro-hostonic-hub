import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { User, Trash2, Shield, ShieldOff, RefreshCw } from 'lucide-react';
import { format } from 'date-fns';
import { adminApi, type AdminUser } from '../../lib/admin-api';

function formatDate(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : format(date, 'MMM d, yyyy');
}

export function AdminUsers() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.users();
      setUsers(data.users);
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

  const handleMakeAdmin = (uid: string) => run(uid, () => adminApi.setAdmin(uid, true));
  const handleRemoveAdmin = (uid: string) => run(uid, () => adminApi.setAdmin(uid, false));
  const handleDeleteUser = (uid: string, label: string) => {
    if (!window.confirm(`Delete ${label || uid}? This removes their document from the database.`)) return;
    void run(uid, () => adminApi.deleteUser(uid));
  };

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return users;
    return users.filter(
      (u) => u.email.toLowerCase().includes(term) || u.displayName.toLowerCase().includes(term) || u.uid.includes(term)
    );
  }, [users, query]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">Users Management</h1>
          <p className="text-gray-400 mt-1">{loading ? 'Loading…' : `${users.length} registered`}</p>
        </div>
        <div className="flex items-center space-x-4">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search users..."
            className="bg-gray-800/40 border border-gray-700/50 rounded-lg px-4 py-2 text-white focus:outline-none focus:border-blue-500"
          />
          <button
            onClick={() => void load()}
            className="inline-flex items-center gap-2 bg-gray-800/60 hover:bg-gray-700/60 border border-gray-700/50 text-gray-200 px-4 py-2 rounded-lg text-sm transition-colors"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 px-4 py-3 text-sm">
          {error}
        </div>
      )}

      <div className="bg-gray-800/40 backdrop-blur-sm rounded-xl border border-gray-700/50 overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-700/50">
              <th className="px-6 py-4 text-left text-sm font-semibold text-gray-300">User</th>
              <th className="px-6 py-4 text-left text-sm font-semibold text-gray-300">Role</th>
              <th className="px-6 py-4 text-left text-sm font-semibold text-gray-300">Joined</th>
              <th className="px-6 py-4 text-left text-sm font-semibold text-gray-300">Last sign-in</th>
              <th className="px-6 py-4 text-right text-sm font-semibold text-gray-300">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && !loading ? (
              <tr>
                <td colSpan={5} className="px-6 py-10 text-center text-gray-400">
                  No users yet. Anyone who signs in appears here.
                </td>
              </tr>
            ) : (
              visible.map((user) => (
                <tr key={user.uid} className="border-b border-gray-700/50 last:border-0">
                  <td className="px-6 py-4">
                    <div className="flex items-center">
                      <div className="h-10 w-10 rounded-full bg-gray-700 flex items-center justify-center overflow-hidden">
                        {user.photoURL ? (
                          <img src={user.photoURL} alt={user.displayName || user.email} className="h-10 w-10 rounded-full" />
                        ) : (
                          <User className="h-5 w-5 text-gray-400" />
                        )}
                      </div>
                      <div className="ml-4">
                        <div className="text-sm font-medium text-white">{user.displayName || 'Unnamed User'}</div>
                        <div className="text-sm text-gray-400">{user.email || user.uid}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4">
                    <span
                      className={`px-2 py-1 rounded text-xs font-medium ${
                        user.isAdmin ? 'bg-blue-500/20 text-blue-500' : 'bg-gray-500/20 text-gray-400'
                      }`}
                    >
                      {user.isAdmin ? 'Admin' : 'User'}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-sm text-gray-300">{formatDate(user.createdAt)}</td>
                  <td className="px-6 py-4 text-sm text-gray-300">{formatDate(user.lastLoginAt)}</td>
                  <td className="px-6 py-4">
                    <div className="flex items-center justify-end space-x-2">
                      {user.isAdmin ? (
                        <button
                          onClick={() => void handleRemoveAdmin(user.uid)}
                          disabled={busy === user.uid}
                          title="Remove admin"
                          className="p-2 rounded-lg text-gray-300 hover:text-amber-400 hover:bg-gray-700/50 transition-colors disabled:opacity-50"
                        >
                          <ShieldOff className="h-4 w-4" />
                        </button>
                      ) : (
                        <button
                          onClick={() => void handleMakeAdmin(user.uid)}
                          disabled={busy === user.uid}
                          title="Make admin"
                          className="p-2 rounded-lg text-gray-300 hover:text-blue-400 hover:bg-gray-700/50 transition-colors disabled:opacity-50"
                        >
                          <Shield className="h-4 w-4" />
                        </button>
                      )}
                      <button
                        onClick={() => handleDeleteUser(user.uid, user.displayName || user.email)}
                        disabled={busy === user.uid}
                        title="Delete user"
                        className="p-2 rounded-lg text-gray-300 hover:text-red-400 hover:bg-gray-700/50 transition-colors disabled:opacity-50"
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
  );
}
