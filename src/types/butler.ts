export type TabKey = 'calendar' | 'daily' | 'fitness' | 'ai';

export type CalendarCategory = '個人' | '工作' | '保養提醒' | '健康' | '聚會';

export interface CalendarEvent {
  id: string;
  title: string;
  eventDate: string; // YYYY-MM-DD
  startTime?: string; // HH:mm
  location?: string;
  category: CalendarCategory;
  notes?: string;
  completed: boolean;
  createdAt: string;
  updatedAt: string;
}

export type DailyCategory =
  | '汽機車保養'
  | '居家維修'
  | '醫療健康'
  | '消費換新'
  | '生活備忘';

export type VehicleType = '機車' | '汽車';

export interface DailyLog {
  id: string;
  title: string;
  logDate: string; // YYYY-MM-DD
  category: DailyCategory;
  cost?: number;
  mileage?: number;
  fuelLiters?: number; // Fuel volume in liters (L) for km/L calculation
  vehicle?: VehicleType; // Distinguishes motorcycle vs car mileage & fuel economy
  nextDueDate?: string; // YYYY-MM-DD
  tags: string[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export type FocusArea = '胸' | '背' | '腿' | '肩' | '手臂' | '有氧' | '核心' | '全身';

export type WeightUnit = 'kg' | 'lb';

export interface SingleSetRecord {
  weightKg: number; // Normalized kg for volume & charts
  inputWeight: number; // Raw weight entered in this set's unit
  unit?: WeightUnit; // Optional per-set unit (falls back to ExerciseSet.unit)
  reps: number;
}

export interface ExerciseSet {
  name: string;
  weightKg: number; // Top-set (max) normalized kg value for analytics/charts
  inputWeight?: number; // Top-set raw value entered by user in their chosen unit
  unit?: WeightUnit; // Defaults to 'kg' if omitted
  targetMuscle?: string; // Detailed muscle sub-group e.g. 上胸、背闊肌、股四頭肌
  reps: number; // Top-set reps (or uniform reps for legacy logs)
  sets: number; // Total number of sets
  setDetails?: SingleSetRecord[]; // Individual set-by-set weight & reps (Set 1, Set 2...)
}

export interface FitnessLog {
  id: string;
  workoutDate: string; // YYYY-MM-DD
  title: string;
  focusArea: FocusArea;
  subFocus?: string; // Optional detailed sub-focus e.g. 上胸 / 中胸
  durationMin: number;
  bodyWeightKg?: number;
  exercises: ExerciseSet[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShiftType {
  id: string;
  label: string;
  name: string;
  color: string;
  textColor?: string;
  timeRange?: string;
  isOff?: boolean;
}

export interface ShiftSchedule {
  shiftTypes: ShiftType[];
  assignments: Record<string, string>; // YYYY-MM-DD -> ShiftType.id
  updatedAt?: string;
}

export interface ButlerData {
  calendarEvents: CalendarEvent[];
  dailyLogs: DailyLog[];
  fitnessLogs: FitnessLog[];
  shiftSchedule?: ShiftSchedule;
}

export type AiProvider = 'local' | 'gemini' | 'openai';

export type ColorPalette = 'sky' | 'coral' | 'violet' | 'rose';

export interface AppSettings {
  theme: 'light' | 'dark';
  colorPalette?: ColorPalette;
  aiProvider: AiProvider;
  geminiApiKey: string;
  openaiApiKey: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  garminWorkerUrl?: string;
  garminSyncPin?: string;
  garminLastSyncedAt?: string;
}

export type SyncStatus = 'local' | 'syncing' | 'synced' | 'error';

export interface SearchHit {
  kind: 'calendar' | 'daily' | 'fitness';
  id: string;
  date: string;
  title: string;
  subtitle: string;
  score: number;
  badge: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  sources?: SearchHit[];
  providerLabel?: string;
}
