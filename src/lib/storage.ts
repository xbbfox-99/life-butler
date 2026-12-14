import { createSeedData } from '../data/seedData';
import type { AppSettings, ButlerData } from '../types/butler';

const DATA_KEY = 'lifebutler_data_v1';
const SETTINGS_KEY = 'lifebutler_settings_v1';

export function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function loadLocalData(): ButlerData {
  try {
    const raw = localStorage.getItem(DATA_KEY);
    if (!raw) {
      const seed = createSeedData();
      saveLocalData(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<ButlerData>;
    return {
      calendarEvents: Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents : [],
      dailyLogs: Array.isArray(parsed.dailyLogs) ? parsed.dailyLogs : [],
      fitnessLogs: Array.isArray(parsed.fitnessLogs) ? parsed.fitnessLogs : [],
    };
  } catch {
    return createSeedData();
  }
}

export function saveLocalData(data: ButlerData): void {
  try {
    localStorage.setItem(DATA_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

export function loadSettings(): AppSettings {
  const envSupabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
  const envSupabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';
  const envGeminiKey = import.meta.env.VITE_GEMINI_API_KEY || '';
  const envOpenAiKey = import.meta.env.VITE_OPENAI_API_KEY || '';

  const defaults: AppSettings = {
    theme: 'light',
    colorPalette: 'sky',
    aiProvider: envGeminiKey ? 'gemini' : envOpenAiKey ? 'openai' : 'local',
    geminiApiKey: envGeminiKey,
    openaiApiKey: envOpenAiKey,
    supabaseUrl: envSupabaseUrl,
    supabaseAnonKey: envSupabaseKey,
  };

  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...defaults,
      ...saved,
      supabaseUrl: saved.supabaseUrl || envSupabaseUrl,
      supabaseAnonKey: saved.supabaseAnonKey || envSupabaseKey,
    };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

export function exportButlerJson(data: ButlerData): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'LifeButler',
    version: 1,
    data,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lifebutler-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseImportedJson(text: string): ButlerData {
  const parsed = JSON.parse(text);
  const root = parsed.data ? parsed.data : parsed;
  if (
    !Array.isArray(root.calendarEvents) ||
    !Array.isArray(root.dailyLogs) ||
    !Array.isArray(root.fitnessLogs)
  ) {
    throw new Error('備份檔格式不符，請選擇生活管家匯出的 JSON 檔案。');
  }
  return {
    calendarEvents: root.calendarEvents,
    dailyLogs: root.dailyLogs,
    fitnessLogs: root.fitnessLogs,
  };
}
