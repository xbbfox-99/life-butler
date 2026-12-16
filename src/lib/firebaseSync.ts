import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getFirestore,
  onSnapshot,
  setDoc,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { normalizeShiftSchedule } from './storage';
import type {
  AppSettings,
  ButlerData,
  CalendarEvent,
  DailyLog,
  FitnessLog,
  ShiftSchedule,
} from '../types/butler';

export interface CloudUserInfo {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
}

export interface DeletedMap {
  calendar: Record<string, string>;
  daily: Record<string, string>;
  fitness: Record<string, string>;
}

const DELETED_KEY = 'lifebutler_deleted_v1';
const USER_EDITED_KEY = 'lifebutler_has_user_edits_v1';
const CUSTOM_EX_KEY = 'lifebutler_custom_exercises_v1';
const CUSTOM_CARDIO_KEY = 'lifebutler_custom_cardio_v1';

// Public Firebase Web App config injected at build time via Vite env vars
// (Security is enforced by Firestore Security Rules: request.auth.uid == userId)
const ENV_FIREBASE_CONFIG = {
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (import.meta.env.VITE_FIREBASE_APP_ID || '').trim(),
};

export function isFirebaseConfigured(): boolean {
  return Boolean(
    ENV_FIREBASE_CONFIG.apiKey &&
      ENV_FIREBASE_CONFIG.authDomain &&
      ENV_FIREBASE_CONFIG.projectId &&
      ENV_FIREBASE_CONFIG.appId
  );
}

let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let cachedDb: Firestore | null = null;

function ensureFirebase(): { app: FirebaseApp; auth: Auth; db: Firestore } | null {
  if (!isFirebaseConfigured()) return null;
  if (!cachedApp) {
    cachedApp = getApps().length ? getApp() : initializeApp(ENV_FIREBASE_CONFIG);
  }
  if (!cachedAuth) {
    cachedAuth = getAuth(cachedApp);
    cachedAuth.languageCode = 'zh-TW';
  }
  if (!cachedDb) {
    cachedDb = getFirestore(cachedApp);
  }
  return { app: cachedApp, auth: cachedAuth, db: cachedDb };
}

function toUserInfo(user: User | null): CloudUserInfo | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: user.photoURL,
  };
}

export function markUserEdited(): void {
  try {
    localStorage.setItem(USER_EDITED_KEY, '1');
  } catch {
    // ignore
  }
}

export function hasUserEdits(): boolean {
  try {
    return localStorage.getItem(USER_EDITED_KEY) === '1';
  } catch {
    return false;
  }
}

export function loadDeletedMap(): DeletedMap {
  try {
    const raw = localStorage.getItem(DELETED_KEY);
    if (!raw) return { calendar: {}, daily: {}, fitness: {} };
    const parsed = JSON.parse(raw) as Partial<DeletedMap>;
    return {
      calendar: parsed.calendar || {},
      daily: parsed.daily || {},
      fitness: parsed.fitness || {},
    };
  } catch {
    return { calendar: {}, daily: {}, fitness: {} };
  }
}

export function saveDeletedMap(map: DeletedMap): void {
  try {
    localStorage.setItem(DELETED_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function recordDeletion(kind: keyof DeletedMap, id: string): DeletedMap {
  const map = loadDeletedMap();
  map[kind][id] = new Date().toISOString();
  saveDeletedMap(map);
  return map;
}

/**
 * Firestore rejects literal `undefined` field values, so strip them recursively before writing.
 */
function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return value;
}

function mergeDeletedMaps(
  local: Record<string, string>,
  remote: Record<string, string>
): Record<string, string> {
  const merged: Record<string, string> = { ...local };
  for (const [id, ts] of Object.entries(remote)) {
    if (!merged[id] || ts > merged[id]) {
      merged[id] = ts;
    }
  }
  return merged;
}

function mergeByIdWithDeletes<T extends { id: string; updatedAt: string }>(
  localItems: T[],
  remoteItems: T[],
  deleted: Record<string, string>
): T[] {
  const map = new Map<string, T>();
  for (const item of remoteItems) {
    const delTs = deleted[item.id];
    if (!delTs || item.updatedAt > delTs) {
      map.set(item.id, item);
    }
  }
  for (const item of localItems) {
    const delTs = deleted[item.id];
    if (delTs && delTs >= item.updatedAt) continue;
    const prev = map.get(item.id);
    if (!prev || item.updatedAt >= prev.updatedAt) {
      map.set(item.id, item);
    }
  }
  return [...map.values()].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
}

export async function signInWithGoogle(): Promise<CloudUserInfo | null> {
  const fb = ensureFirebase();
  if (!fb) {
    throw new Error('尚未綁定 Firebase 雲端專案設定');
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    const cred = await signInWithPopup(fb.auth, provider);
    return toUserInfo(cred.user);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(fb.auth, provider);
      return null;
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('已取消 Google 登入');
    }
    if (code === 'auth/unauthorized-domain') {
      throw new Error('此網址尚未加入 Firebase Authorized domains');
    }
    throw new Error(err instanceof Error ? err.message : 'Google 登入失敗');
  }
}

export async function signOutGoogle(): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;
  await signOut(fb.auth);
}

export function subscribeGoogleAuth(
  onChange: (user: CloudUserInfo | null) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) {
    onChange(null);
    return () => {};
  }

  // Catch any pending redirect sign-in result on mobile browsers
  void getRedirectResult(fb.auth).catch(() => {
    // Ignore redirect errors if no redirect was pending
  });

  return onAuthStateChanged(fb.auth, (user) => {
    onChange(toUserInfo(user));
  });
}

interface CloudBucketDoc<T> {
  items?: T[];
  deletedIds?: Record<string, string>;
  updatedAt?: string;
}

interface CloudPreferencesDoc {
  theme?: 'light' | 'dark';
  colorPalette?: 'sky' | 'coral' | 'violet' | 'rose';
  aiProvider?: 'local' | 'gemini' | 'openai';
  geminiApiKey?: string;
  openaiApiKey?: string;
  garminWorkerUrl?: string;
  garminSyncPin?: string;
  garminLastSyncedAt?: string;
  customExercisesJson?: string;
  customCardioJson?: string;
  updatedAt?: string;
}

export interface SyncResult {
  data: ButlerData;
  settingsPatch?: Partial<AppSettings>;
}

/**
 * Full bidirectional merge between local device and Firestore (`users/{uid}/state/*`).
 * On a brand-new device with untouched demo data, prefers existing cloud data directly
 * so demo seed rows don't duplicate into the user's real cloud history.
 */
export async function syncWithFirestore(
  uid: string,
  localData: ButlerData,
  localSettings: AppSettings
): Promise<SyncResult> {
  const fb = ensureFirebase();
  if (!fb) throw new Error('尚未設定 Firebase');

  const calRef = doc(fb.db, 'users', uid, 'state', 'calendar');
  const dailyRef = doc(fb.db, 'users', uid, 'state', 'daily');
  const fitRef = doc(fb.db, 'users', uid, 'state', 'fitness');
  const shiftRef = doc(fb.db, 'users', uid, 'state', 'shifts');
  const prefRef = doc(fb.db, 'users', uid, 'state', 'preferences');

  const [calSnap, dailySnap, fitSnap, shiftSnap, prefSnap] = await Promise.all([
    getDoc(calRef),
    getDoc(dailyRef),
    getDoc(fitRef),
    getDoc(shiftRef),
    getDoc(prefRef),
  ]);

  const cloudExists =
    calSnap.exists() || dailySnap.exists() || fitSnap.exists() || shiftSnap.exists();
  const deviceEdited = hasUserEdits();

  const localDeleted = loadDeletedMap();
  const remoteCal = (calSnap.data() as CloudBucketDoc<CalendarEvent> | undefined) || {};
  const remoteDaily = (dailySnap.data() as CloudBucketDoc<DailyLog> | undefined) || {};
  const remoteFit = (fitSnap.data() as CloudBucketDoc<FitnessLog> | undefined) || {};
  const remoteShift = shiftSnap.exists()
    ? normalizeShiftSchedule(shiftSnap.data() as Partial<ShiftSchedule>)
    : undefined;
  const localShift = normalizeShiftSchedule(localData.shiftSchedule);

  const nextDeleted: DeletedMap = {
    calendar: mergeDeletedMaps(localDeleted.calendar, remoteCal.deletedIds || {}),
    daily: mergeDeletedMaps(localDeleted.daily, remoteDaily.deletedIds || {}),
    fitness: mergeDeletedMaps(localDeleted.fitness, remoteFit.deletedIds || {}),
  };
  saveDeletedMap(nextDeleted);

  let mergedData: ButlerData;

  if (cloudExists && !deviceEdited) {
    // Fresh device signing in: adopt cloud data cleanly without uploading demo seed rows
    mergedData = {
      calendarEvents: remoteCal.items || [],
      dailyLogs: remoteDaily.items || [],
      fitnessLogs: remoteFit.items || [],
      shiftSchedule: remoteShift || localShift,
    };
    markUserEdited();
  } else {
    const chosenShift =
      remoteShift &&
      Object.keys(localShift.assignments).length === 0 &&
      Object.keys(remoteShift.assignments).length > 0
        ? remoteShift
        : remoteShift && (remoteShift.updatedAt || '') > (localShift.updatedAt || '')
          ? remoteShift
          : localShift;

    mergedData = {
      calendarEvents: mergeByIdWithDeletes(
        localData.calendarEvents,
        remoteCal.items || [],
        nextDeleted.calendar
      ),
      dailyLogs: mergeByIdWithDeletes(
        localData.dailyLogs,
        remoteDaily.items || [],
        nextDeleted.daily
      ),
      fitnessLogs: mergeByIdWithDeletes(
        localData.fitnessLogs,
        remoteFit.items || [],
        nextDeleted.fitness
      ),
      shiftSchedule: chosenShift,
    };

    const now = new Date().toISOString();
    await Promise.all([
      setDoc(
        calRef,
        stripUndefined({
          items: mergedData.calendarEvents,
          deletedIds: nextDeleted.calendar,
          updatedAt: now,
        })
      ),
      setDoc(
        dailyRef,
        stripUndefined({
          items: mergedData.dailyLogs,
          deletedIds: nextDeleted.daily,
          updatedAt: now,
        })
      ),
      setDoc(
        fitRef,
        stripUndefined({
          items: mergedData.fitnessLogs,
          deletedIds: nextDeleted.fitness,
          updatedAt: now,
        })
      ),
      setDoc(
        shiftRef,
        stripUndefined({
          ...chosenShift,
          updatedAt: chosenShift.updatedAt || now,
        })
      ),
    ]);
  }

  // Sync preferences (theme, palette, AI keys, custom exercises & cardio sports)
  let settingsPatch: Partial<AppSettings> | undefined;
  const remotePref = prefSnap.data() as CloudPreferencesDoc | undefined;
  if (remotePref && !deviceEdited) {
    settingsPatch = {
      theme: remotePref.theme || localSettings.theme,
      colorPalette: remotePref.colorPalette || localSettings.colorPalette,
      aiProvider: remotePref.aiProvider || localSettings.aiProvider,
      geminiApiKey: remotePref.geminiApiKey ?? localSettings.geminiApiKey,
      openaiApiKey: remotePref.openaiApiKey ?? localSettings.openaiApiKey,
      garminWorkerUrl: remotePref.garminWorkerUrl ?? localSettings.garminWorkerUrl,
      garminSyncPin: remotePref.garminSyncPin ?? localSettings.garminSyncPin,
      garminLastSyncedAt: remotePref.garminLastSyncedAt ?? localSettings.garminLastSyncedAt,
    };
    try {
      if (remotePref.customExercisesJson) {
        localStorage.setItem(CUSTOM_EX_KEY, remotePref.customExercisesJson);
      }
      if (remotePref.customCardioJson) {
        localStorage.setItem(CUSTOM_CARDIO_KEY, remotePref.customCardioJson);
      }
    } catch {
      // ignore
    }
  } else {
    // Also adopt cloud Garmin URL/PIN if local is blank
    if (
      remotePref &&
      !localSettings.garminWorkerUrl &&
      remotePref.garminWorkerUrl
    ) {
      settingsPatch = {
        garminWorkerUrl: remotePref.garminWorkerUrl,
        garminSyncPin: remotePref.garminSyncPin ?? localSettings.garminSyncPin,
        garminLastSyncedAt: remotePref.garminLastSyncedAt ?? localSettings.garminLastSyncedAt,
      };
    }
    await pushPreferencesToFirestore(uid, { ...localSettings, ...settingsPatch });
  }

  return { data: mergedData, settingsPatch };
}

export async function pushDataToFirestore(
  uid: string,
  data: ButlerData,
  deleted?: DeletedMap
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;

  const delMap = deleted || loadDeletedMap();
  const now = new Date().toISOString();
  const shiftData = normalizeShiftSchedule(data.shiftSchedule);

  await Promise.all([
    setDoc(
      doc(fb.db, 'users', uid, 'state', 'calendar'),
      stripUndefined({
        items: data.calendarEvents,
        deletedIds: delMap.calendar,
        updatedAt: now,
      })
    ),
    setDoc(
      doc(fb.db, 'users', uid, 'state', 'daily'),
      stripUndefined({
        items: data.dailyLogs,
        deletedIds: delMap.daily,
        updatedAt: now,
      })
    ),
    setDoc(
      doc(fb.db, 'users', uid, 'state', 'fitness'),
      stripUndefined({
        items: data.fitnessLogs,
        deletedIds: delMap.fitness,
        updatedAt: now,
      })
    ),
    setDoc(
      doc(fb.db, 'users', uid, 'state', 'shifts'),
      stripUndefined({
        ...shiftData,
        updatedAt: shiftData.updatedAt || now,
      })
    ),
  ]);
}

export async function pushPreferencesToFirestore(
  uid: string,
  settings: AppSettings
): Promise<void> {
  const fb = ensureFirebase();
  if (!fb) return;

  let customExercisesJson = '';
  let customCardioJson = '';
  try {
    customExercisesJson = localStorage.getItem(CUSTOM_EX_KEY) || '';
    customCardioJson = localStorage.getItem(CUSTOM_CARDIO_KEY) || '';
  } catch {
    // ignore
  }

  const payload: CloudPreferencesDoc = {
    theme: settings.theme,
    colorPalette: settings.colorPalette || 'sky',
    aiProvider: settings.aiProvider,
    geminiApiKey: settings.geminiApiKey,
    openaiApiKey: settings.openaiApiKey,
    garminWorkerUrl: settings.garminWorkerUrl || '',
    garminSyncPin: settings.garminSyncPin || '',
    garminLastSyncedAt: settings.garminLastSyncedAt || '',
    customExercisesJson,
    customCardioJson,
    updatedAt: new Date().toISOString(),
  };

  await setDoc(doc(fb.db, 'users', uid, 'state', 'preferences'), stripUndefined(payload), {
    merge: true,
  });
}

/**
 * Live real-time Firestore listeners so edits on phone appear on computer immediately.
 */
export function subscribeCloudData(
  uid: string,
  onRemoteBucket: (
    kind: 'calendar' | 'daily' | 'fitness',
    items: CalendarEvent[] | DailyLog[] | FitnessLog[],
    deletedIds: Record<string, string>
  ) => void,
  onRemotePrefs: (prefs: Partial<AppSettings>) => void,
  onRemoteShifts?: (shiftSchedule: ShiftSchedule) => void
): () => void {
  const fb = ensureFirebase();
  if (!fb) return () => {};

  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(doc(fb.db, 'users', uid, 'state', 'calendar'), (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      const d = snap.data() as CloudBucketDoc<CalendarEvent>;
      onRemoteBucket('calendar', d.items || [], d.deletedIds || {});
    })
  );

  unsubs.push(
    onSnapshot(doc(fb.db, 'users', uid, 'state', 'daily'), (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      const d = snap.data() as CloudBucketDoc<DailyLog>;
      onRemoteBucket('daily', d.items || [], d.deletedIds || {});
    })
  );

  unsubs.push(
    onSnapshot(doc(fb.db, 'users', uid, 'state', 'fitness'), (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      const d = snap.data() as CloudBucketDoc<FitnessLog>;
      onRemoteBucket('fitness', d.items || [], d.deletedIds || {});
    })
  );

  if (onRemoteShifts) {
    unsubs.push(
      onSnapshot(doc(fb.db, 'users', uid, 'state', 'shifts'), (snap) => {
        if (!snap.exists() || snap.metadata.hasPendingWrites) return;
        onRemoteShifts(normalizeShiftSchedule(snap.data() as Partial<ShiftSchedule>));
      })
    );
  }

  unsubs.push(
    onSnapshot(doc(fb.db, 'users', uid, 'state', 'preferences'), (snap) => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;
      const p = snap.data() as CloudPreferencesDoc;
      if (p.customExercisesJson) {
        try {
          localStorage.setItem(CUSTOM_EX_KEY, p.customExercisesJson);
        } catch {
          // ignore
        }
      }
      if (p.customCardioJson) {
        try {
          localStorage.setItem(CUSTOM_CARDIO_KEY, p.customCardioJson);
        } catch {
          // ignore
        }
      }
      onRemotePrefs({
        theme: p.theme,
        colorPalette: p.colorPalette,
        aiProvider: p.aiProvider,
        geminiApiKey: p.geminiApiKey,
        openaiApiKey: p.openaiApiKey,
        garminWorkerUrl: p.garminWorkerUrl,
        garminSyncPin: p.garminSyncPin,
        garminLastSyncedAt: p.garminLastSyncedAt,
      });
    })
  );

  return () => {
    for (const u of unsubs) u();
  };
}
