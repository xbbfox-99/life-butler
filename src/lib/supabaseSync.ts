import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type {
  AppSettings,
  ButlerData,
  CalendarCategory,
  CalendarEvent,
  DailyCategory,
  DailyLog,
  ExerciseSet,
  FitnessLog,
  FocusArea,
} from '../types/butler';

let cachedClient: SupabaseClient | null = null;
let cachedConfigKey = '';

export function getSupabaseClient(settings: AppSettings): SupabaseClient | null {
  const url = settings.supabaseUrl.trim();
  const key = settings.supabaseAnonKey.trim();
  if (!url || !key) return null;

  const configKey = `${url}::${key}`;
  if (cachedClient && cachedConfigKey === configKey) {
    return cachedClient;
  }

  cachedClient = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
    },
  });
  cachedConfigKey = configKey;
  return cachedClient;
}

export async function getCurrentCloudUser(settings: AppSettings): Promise<User | null> {
  const client = getSupabaseClient(settings);
  if (!client) return null;
  const { data } = await client.auth.getUser();
  return data.user ?? null;
}

export async function signInCloud(
  settings: AppSettings,
  email: string,
  password: string
): Promise<User> {
  const client = getSupabaseClient(settings);
  if (!client) throw new Error('請先填寫 Supabase Project URL 與 Anon Key。');
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    throw new Error(error?.message || '登入失敗，請確認帳號與密碼。');
  }
  return data.user;
}

export async function signUpCloud(
  settings: AppSettings,
  email: string,
  password: string
): Promise<{ user: User | null; needsEmailConfirm: boolean }> {
  const client = getSupabaseClient(settings);
  if (!client) throw new Error('請先填寫 Supabase Project URL 與 Anon Key。');
  const { data, error } = await client.auth.signUp({ email, password });
  if (error) {
    throw new Error(error.message || '註冊失敗。');
  }
  return {
    user: data.user ?? null,
    needsEmailConfirm: !data.session,
  };
}

export async function signOutCloud(settings: AppSettings): Promise<void> {
  const client = getSupabaseClient(settings);
  if (!client) return;
  await client.auth.signOut();
}

function mergeByUpdatedAt<T extends { id: string; updatedAt: string }>(
  localItems: T[],
  remoteItems: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of localItems) {
    map.set(item.id, item);
  }
  for (const remote of remoteItems) {
    const existing = map.get(remote.id);
    if (!existing || new Date(remote.updatedAt).getTime() >= new Date(existing.updatedAt).getTime()) {
      map.set(remote.id, remote);
    }
  }
  return Array.from(map.values());
}

/**
 * Bidirectional sync with Supabase PostgreSQL.
 * Pulls remote rows, merges with local rows using latest `updatedAt`,
 * and upserts the merged dataset back to Supabase.
 */
export async function syncButlerWithCloud(
  settings: AppSettings,
  localData: ButlerData
): Promise<ButlerData> {
  const client = getSupabaseClient(settings);
  if (!client) throw new Error('尚未設定 Supabase 連線資訊。');

  const { data: userRes, error: authErr } = await client.auth.getUser();
  if (authErr || !userRes.user) {
    throw new Error('請先登入雲端帳號再進行同步。');
  }
  const userId = userRes.user.id;

  const [calRes, dailyRes, fitRes] = await Promise.all([
    client.from('calendar_events').select('*').eq('user_id', userId),
    client.from('daily_logs').select('*').eq('user_id', userId),
    client.from('fitness_logs').select('*').eq('user_id', userId),
  ]);

  if (calRes.error) throw new Error(`讀取行事曆失敗：${calRes.error.message}`);
  if (dailyRes.error) throw new Error(`讀取日常記錄失敗：${dailyRes.error.message}`);
  if (fitRes.error) throw new Error(`讀取健身記錄失敗：${fitRes.error.message}`);

  const remoteCal: CalendarEvent[] = (calRes.data || []).map((row) => ({
    id: row.id,
    title: row.title,
    eventDate: row.event_date,
    startTime: row.start_time ?? undefined,
    location: row.location ?? undefined,
    category: (row.category || '個人') as CalendarCategory,
    notes: row.notes ?? undefined,
    completed: Boolean(row.completed),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  const remoteDaily: DailyLog[] = (dailyRes.data || []).map((row) => ({
    id: row.id,
    title: row.title,
    logDate: row.log_date,
    category: (row.category || '生活備忘') as DailyCategory,
    cost: row.cost !== null && row.cost !== undefined ? Number(row.cost) : undefined,
    mileage: row.mileage !== null && row.mileage !== undefined ? Number(row.mileage) : undefined,
    nextDueDate: row.next_due_date ?? undefined,
    tags: Array.isArray(row.tags) ? row.tags : [],
    notes: row.notes ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  const remoteFit: FitnessLog[] = (fitRes.data || []).map((row) => ({
    id: row.id,
    workoutDate: row.workout_date,
    title: row.title,
    focusArea: (row.focus_area || '胸') as FocusArea,
    subFocus: row.sub_focus ?? undefined,
    durationMin: Number(row.duration_min || 45),
    bodyWeightKg:
      row.body_weight_kg !== null && row.body_weight_kg !== undefined
        ? Number(row.body_weight_kg)
        : undefined,
    exercises: Array.isArray(row.exercises) ? (row.exercises as ExerciseSet[]) : [],
    notes: row.notes ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));

  const merged: ButlerData = {
    calendarEvents: mergeByUpdatedAt(localData.calendarEvents, remoteCal),
    dailyLogs: mergeByUpdatedAt(localData.dailyLogs, remoteDaily),
    fitnessLogs: mergeByUpdatedAt(localData.fitnessLogs, remoteFit),
  };

  // Upsert merged records back to Supabase
  if (merged.calendarEvents.length > 0) {
    const { error } = await client.from('calendar_events').upsert(
      merged.calendarEvents.map((e) => ({
        id: e.id,
        user_id: userId,
        title: e.title,
        event_date: e.eventDate,
        start_time: e.startTime ?? null,
        location: e.location ?? null,
        category: e.category,
        notes: e.notes ?? null,
        completed: e.completed,
        created_at: e.createdAt,
        updated_at: e.updatedAt,
      })),
      { onConflict: 'id' }
    );
    if (error) throw new Error(`同步行事曆失敗：${error.message}`);
  }

  if (merged.dailyLogs.length > 0) {
    const { error } = await client.from('daily_logs').upsert(
      merged.dailyLogs.map((d) => ({
        id: d.id,
        user_id: userId,
        title: d.title,
        log_date: d.logDate,
        category: d.category,
        cost: d.cost ?? null,
        mileage: d.mileage ?? null,
        next_due_date: d.nextDueDate ?? null,
        tags: d.tags,
        notes: d.notes ?? null,
        created_at: d.createdAt,
        updated_at: d.updatedAt,
      })),
      { onConflict: 'id' }
    );
    if (error) throw new Error(`同步日常記錄失敗：${error.message}`);
  }

  if (merged.fitnessLogs.length > 0) {
    const { error } = await client.from('fitness_logs').upsert(
      merged.fitnessLogs.map((f) => ({
        id: f.id,
        user_id: userId,
        workout_date: f.workoutDate,
        title: f.title,
        focus_area: f.focusArea,
        sub_focus: f.subFocus ?? null,
        duration_min: f.durationMin,
        body_weight_kg: f.bodyWeightKg ?? null,
        exercises: f.exercises,
        notes: f.notes ?? null,
        created_at: f.createdAt,
        updated_at: f.updatedAt,
      })),
      { onConflict: 'id' }
    );
    if (error) throw new Error(`同步健身記錄失敗：${error.message}`);
  }

  return merged;
}

export async function deleteRemoteRecord(
  settings: AppSettings,
  table: 'calendar_events' | 'daily_logs' | 'fitness_logs',
  id: string
): Promise<void> {
  const client = getSupabaseClient(settings);
  if (!client) return;
  const { data } = await client.auth.getUser();
  if (!data.user) return;
  await client.from(table).delete().eq('id', id).eq('user_id', data.user.id);
}
