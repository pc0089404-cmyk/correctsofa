import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { SavedSlip } from '../types';

// Validation constants synchronized verbatim with firebase-blueprint.json & firestore.rules
export const USERNAME_REGEX = /^[a-zA-Z0-9_]+$/;
export const SPORTY_NUMBER_REGEX = /^\+?[0-9]{7,15}$/;
export const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export interface CloudProfile {
  ownerId: string;
  username: string;
  sportyBetNumber: string;
  email?: string;
}

export function cleanSportyNumber(raw: string): string {
  return raw.replace(/[\s\-()]/g, '').slice(0, 16);
}

export async function getCloudProfile(uid: string): Promise<CloudProfile | null> {
  if (!uid || !ID_REGEX.test(uid)) return null;
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      ownerId: String(data.ownerId || uid),
      username: String(data.username || ''),
      sportyBetNumber: String(data.sportyBetNumber || ''),
      email: data.email ? String(data.email) : undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveCloudProfile(uid: string, username: string, sportyBetNumber: string): Promise<void> {
  const cleanUser = username.trim().slice(0, 24);
  const cleanPhone = cleanSportyNumber(sportyBetNumber);
  if (!USERNAME_REGEX.test(cleanUser) || cleanUser.length < 3) {
    throw new Error('Username must be 3–24 characters using letters, numbers, or underscores.');
  }
  if (!SPORTY_NUMBER_REGEX.test(cleanPhone)) {
    throw new Error('Enter a valid SportyBet number (7–15 digits).');
  }
  const path = `users/${uid}`;
  try {
    const existing = await getDoc(doc(db, 'users', uid));
    if (existing.exists()) {
      await updateDoc(doc(db, 'users', uid), {
        username: cleanUser,
        sportyBetNumber: cleanPhone,
        ...(auth.currentUser?.email ? { email: auth.currentUser.email.slice(0, 160) } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'users', uid), {
        ownerId: uid,
        username: cleanUser,
        sportyBetNumber: cleanPhone,
        ...(auth.currentUser?.email ? { email: auth.currentUser.email.slice(0, 160) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCloudSlips(uid: string): Promise<SavedSlip[]> {
  const path = `users/${uid}/slips`;
  try {
    const q = query(
      collection(db, 'users', uid, 'slips'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        matchId: String(data.matchId || ''),
        matchLabel: String(data.matchLabel || ''),
        leagueName: String(data.leagueName || ''),
        matchDate: String(data.matchDate || ''),
        homeName: String(data.homeName || ''),
        awayName: String(data.awayName || ''),
        firstHalfPick: String(data.firstHalfPick || ''),
        secondHalfPick: String(data.secondHalfPick || ''),
        fullTimePick: String(data.fullTimePick || ''),
        confidence: Number(data.confidence ?? 50),
        stakeNote: String(data.stakeNote || ''),
        status: (data.status === 'won' || data.status === 'lost' ? data.status : 'pending') as SavedSlip['status'],
        createdAt: data.createdAt?.toMillis?.() ?? Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addCloudSlip(uid: string, slip: Omit<SavedSlip, 'id' | 'ownerId' | 'status' | 'createdAt'>): Promise<SavedSlip> {
  const slipId = `slip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${uid}/slips/${slipId}`;
  const cleanPayload = {
    ownerId: uid,
    matchId: slip.matchId.slice(0, 32),
    matchLabel: slip.matchLabel.slice(0, 120),
    leagueName: slip.leagueName.slice(0, 80),
    matchDate: slip.matchDate.slice(0, 40),
    homeName: slip.homeName.slice(0, 60),
    awayName: slip.awayName.slice(0, 60),
    firstHalfPick: slip.firstHalfPick.slice(0, 12),
    secondHalfPick: slip.secondHalfPick.slice(0, 12),
    fullTimePick: slip.fullTimePick.slice(0, 12),
    confidence: Math.max(0, Math.min(100, Math.round(slip.confidence))),
    stakeNote: slip.stakeNote.slice(0, 140),
    status: 'pending' as const,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'users', uid, 'slips', slipId), cleanPayload);
    return {
      ...cleanPayload,
      id: slipId,
      createdAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudSlip(uid: string, slipId: string): Promise<void> {
  if (!ID_REGEX.test(slipId)) return;
  const path = `users/${uid}/slips/${slipId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'slips', slipId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadCloudFavorites(uid: string): Promise<string[]> {
  const path = `users/${uid}/favorites`;
  try {
    const q = query(
      collection(db, 'users', uid, 'favorites'),
      where('ownerId', '==', uid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => String(d.data().matchId || d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function toggleCloudFavorite(uid: string, matchId: string, add: boolean): Promise<void> {
  if (!ID_REGEX.test(matchId)) return;
  const path = `users/${uid}/favorites/${matchId}`;
  try {
    if (add) {
      await setDoc(doc(db, 'users', uid, 'favorites', matchId), {
        ownerId: uid,
        matchId: matchId.slice(0, 32),
        createdAt: serverTimestamp(),
      });
    } else {
      await deleteDoc(doc(db, 'users', uid, 'favorites', matchId));
    }
  } catch (error) {
    handleFirestoreError(error, add ? OperationType.CREATE : OperationType.DELETE, path);
  }
}
