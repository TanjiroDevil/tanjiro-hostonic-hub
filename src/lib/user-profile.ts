import { doc, getDoc, getFirestore, setDoc } from 'firebase/firestore';
import type { User } from 'firebase/auth';

/*
 * The admin panel reads users from Firestore, so every signed-in account keeps
 * one document of its own: users/{uid}. The security rules only let a user
 * touch their own document, which is exactly what this does. createdAt is set
 * on the first write only; lastLoginAt moves on every sign-in.
 */
export async function syncUserProfile(user: User | null | undefined): Promise<void> {
  if (!user || !user.uid) return;
  try {
    const db = getFirestore();
    const ref = doc(db, 'users', user.uid);
    const now = new Date().toISOString();
    const payload: Record<string, string> = {
      displayName: user.displayName || '',
      email: user.email || '',
      photoURL: user.photoURL || '',
      lastLoginAt: now,
    };
    const existing = await getDoc(ref);
    if (!existing.exists()) payload.createdAt = now;
    await setDoc(ref, payload, { merge: true });
  } catch (err) {
    // A profile sync problem must never block the page the user asked for.
    console.error('profile sync failed:', err);
  }
}
