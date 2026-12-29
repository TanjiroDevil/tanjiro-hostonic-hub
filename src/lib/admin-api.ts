import { auth } from '../config/firebase';

export interface AdminUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  createdAt: string;
  lastLoginAt: string;
  isAdmin: boolean;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  const token = await user.getIdToken();
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.success === false) {
    throw new Error((data && data.message) || `The request failed (${res.status}).`);
  }
  return data as T;
}

export const adminApi = {
  users: () => call<{ users: AdminUser[]; total: number }>('/api/admin/users'),
  deleteUser: (uid: string) =>
    call<{ uid: string }>('/api/admin/users/delete', { method: 'POST', body: JSON.stringify({ uid }) }),
  setAdmin: (uid: string, isAdmin: boolean) =>
    call<{ uid: string; isAdmin: boolean }>('/api/admin/users/toggle-admin', {
      method: 'POST',
      body: JSON.stringify({ uid, isAdmin }),
    }),
  tools: () => call<{ tools: Record<string, boolean> }>('/api/admin/tools'),
  toggleTool: (id: string, enabled: boolean) =>
    call<{ id: string; enabled: boolean }>('/api/admin/tools/toggle', {
      method: 'POST',
      body: JSON.stringify({ id, enabled }),
    }),
};
