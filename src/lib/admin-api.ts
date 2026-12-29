import { auth } from '../config/firebase';

export interface AdminUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  createdAt: string;
  lastLoginAt: string;
  disabled: boolean;
  emailVerified: boolean;
  providers: string[];
  isAdmin: boolean;
  isOwner: boolean;
  /** True when the account exists in Firebase Authentication. */
  inAuth: boolean;
  /** True when the account has a document in the Firestore users collection. */
  inProfile: boolean;
}

export interface AdminUserList {
  users: AdminUser[];
  total: number;
  authTotal: number;
  profileOnly: number;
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
  users: () => call<AdminUserList>('/api/admin/users'),
  deleteUser: (uid: string, confirmEmail: string) =>
    call<{ uid: string; deletedFromAuth: boolean; deletedProfile: boolean }>('/api/admin/users/delete', {
      method: 'POST',
      body: JSON.stringify({ uid, confirmEmail }),
    }),
  tools: () => call<{ tools: Record<string, boolean> }>('/api/admin/tools'),
  toggleTool: (id: string, enabled: boolean) =>
    call<{ id: string; enabled: boolean }>('/api/admin/tools/toggle', {
      method: 'POST',
      body: JSON.stringify({ id, enabled }),
    }),
};
