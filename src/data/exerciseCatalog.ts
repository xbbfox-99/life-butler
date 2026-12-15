import type { ExerciseSet, FocusArea, WeightUnit } from '../types/butler';

export const LB_TO_KG = 0.45359237;
export const KG_TO_LB = 2.20462262;
const CUSTOM_EX_KEY = 'lifebutler_custom_exercises_v1';

export type MuscleRegionId =
  | 'chest_upper'
  | 'chest_mid'
  | 'delts_front'
  | 'delts_side'
  | 'delts_rear'
  | 'biceps'
  | 'triceps'
  | 'forearms'
  | 'abs'
  | 'obliques'
  | 'traps'
  | 'lats'
  | 'mid_back'
  | 'lower_back'
  | 'quads'
  | 'glutes'
  | 'hamstrings'
  | 'calves';

export function toKg(value: number, unit: WeightUnit = 'kg'): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return unit === 'lb' ? Number((value * LB_TO_KG).toFixed(1)) : Number(value.toFixed(1));
}

export function fromKg(kg: number, unit: WeightUnit = 'kg'): number {
  if (!Number.isFinite(kg) || kg <= 0) return 0;
  return unit === 'lb' ? Number((kg * KG_TO_LB).toFixed(1)) : Number(kg.toFixed(1));
}

export function getExerciseTopSet(ex: ExerciseSet): {
  value: number;
  unit: WeightUnit;
  kg: number;
  reps: number;
  totalSets: number;
} {
  const defaultUnit: WeightUnit = ex.unit || 'kg';
  if (ex.setDetails && ex.setDetails.length > 0) {
    const best = ex.setDetails.reduce((top, cur) => {
      const topUnit = top.unit || defaultUnit;
      const curUnit = cur.unit || defaultUnit;
      const topKg = top.weightKg > 0 ? top.weightKg : toKg(top.inputWeight, topUnit);
      const curKg = cur.weightKg > 0 ? cur.weightKg : toKg(cur.inputWeight, curUnit);
      if (curKg !== topKg) return curKg > topKg ? cur : top;
      return cur.reps > top.reps ? cur : top;
    }, ex.setDetails[0]);
    const bestUnit = best.unit || defaultUnit;
    const kg = best.weightKg > 0 ? best.weightKg : toKg(best.inputWeight, bestUnit);
    return {
      value: best.inputWeight,
      unit: bestUnit,
      kg,
      reps: best.reps,
      totalSets: ex.setDetails.length,
    };
  }
  const raw =
    typeof ex.inputWeight === 'number'
      ? ex.inputWeight
      : defaultUnit === 'lb'
        ? fromKg(ex.weightKg, 'lb')
        : ex.weightKg;
  const kg = ex.weightKg > 0 ? ex.weightKg : toKg(raw, defaultUnit);
  return { value: raw, unit: defaultUnit, kg, reps: ex.reps, totalSets: ex.sets };
}

export function getDisplayWeight(ex: ExerciseSet): {
  value: number;
  unit: WeightUnit;
  kg: number;
} {
  const top = getExerciseTopSet(ex);
  return { value: top.value, unit: top.unit, kg: top.kg };
}

export function getExerciseVolumeKg(ex: ExerciseSet): number {
  const defaultUnit: WeightUnit = ex.unit || 'kg';
  if (ex.setDetails && ex.setDetails.length > 0) {
    return ex.setDetails.reduce((sum, s) => {
      const sUnit = s.unit || defaultUnit;
      const kg = s.weightKg > 0 ? s.weightKg : toKg(s.inputWeight, sUnit);
      return sum + kg * s.reps;
    }, 0);
  }
  return getDisplayWeight(ex).kg * ex.reps * ex.sets;
}

export function formatExerciseWeight(ex: ExerciseSet): string {
  const { value, unit, kg } = getDisplayWeight(ex);
  if (value <= 0) return '';
  if (unit === 'lb') {
    return `${value} lb (≈${kg} kg)`;
  }
  return `${value} kg`;
}

export interface ExerciseSuggestion {
  id: string;
  name: string;
  nameEn?: string;
  focusArea: FocusArea;
  subMuscle: string;
  secondaryMuscles: string;
  primaryIds: MuscleRegionId[];
  secondaryIds: MuscleRegionId[];
  equipment: string;
  defaultUnit: WeightUnit;
  defaultWeight: number;
  defaultReps: number;
  defaultSets: number;
  imageUrl: string;
  gifUrl: string;
  steps?: string[];
  tip: string;
  isCustom?: boolean;
}

const XSW = 'https://fitness.xingshuwen.com/';

/** Core curated defaults available immediately before full 1,324 online catalog loads */
export const EXERCISE_CATALOG: ExerciseSuggestion[] = [
  {
    id: '0025',
    name: '槓鈴臥推',
    nameEn: 'barbell bench press',
    focusArea: '胸',
    subMuscle: '胸大肌',
    secondaryMuscles: '肱三頭肌、三角肌',
    primaryIds: ['chest_mid', 'chest_upper'],
    secondaryIds: ['triceps', 'delts_front'],
    equipment: '槓鈴',
    defaultUnit: 'kg',
    defaultWeight: 70,
    defaultReps: 8,
    defaultSets: 4,
    imageUrl: `${XSW}images/0025-EIeI8Vf.jpg`,
    gifUrl: `${XSW}videos/0025-EIeI8Vf.gif`,
    tip: '平躺長椅肩胛後收下壓，手肘內收約 45°，下放輕觸胸口後穩定推起。',
  },
  {
    id: '0314',
    name: '啞鈴上斜臥推',
    nameEn: 'dumbbell incline bench press',
    focusArea: '胸',
    subMuscle: '上胸大肌',
    secondaryMuscles: '前三角、肱三頭肌',
    primaryIds: ['chest_upper'],
    secondaryIds: ['chest_mid', 'delts_front', 'triceps'],
    equipment: '啞鈴',
    defaultUnit: 'kg',
    defaultWeight: 24,
    defaultReps: 10,
    defaultSets: 3,
    imageUrl: `${XSW}images/0314-0852.jpg`,
    gifUrl: `${XSW}videos/0314-0852.gif`,
    tip: '椅背調 30°–45°，專注鎖骨下方上胸發力收縮。',
  },
  {
    id: '0197',
    name: '繩索滑輪下拉',
    nameEn: 'cable pulldown',
    focusArea: '背',
    subMuscle: '背闊肌',
    secondaryMuscles: '中背、肱二頭肌',
    primaryIds: ['lats'],
    secondaryIds: ['mid_back', 'biceps', 'forearms'],
    equipment: '繩索',
    defaultUnit: 'lb',
    defaultWeight: 120,
    defaultReps: 10,
    defaultSets: 4,
    imageUrl: `${XSW}images/0197-5e6H2tN.jpg`,
    gifUrl: `${XSW}videos/0197-5e6H2tN.gif`,
    tip: '挺胸微後仰，手肘往腰側下壓拉至鎖骨上方。',
  },
  {
    id: '0861',
    name: '繩索坐姿划船',
    nameEn: 'cable seated row',
    focusArea: '背',
    subMuscle: '上背／菱形肌',
    secondaryMuscles: '背闊肌、二頭肌',
    primaryIds: ['mid_back', 'lats'],
    secondaryIds: ['delts_rear', 'biceps'],
    equipment: '繩索',
    defaultUnit: 'lb',
    defaultWeight: 110,
    defaultReps: 10,
    defaultSets: 4,
    imageUrl: `${XSW}images/0861-8892.jpg`,
    gifUrl: `${XSW}videos/0861-8892.gif`,
    tip: '拉向肚臍方向並夾緊肩胛骨，回放控制速度。',
  },
  {
    id: '0043',
    name: '槓鈴全程深蹲',
    nameEn: 'barbell full squat',
    focusArea: '腿',
    subMuscle: '股四頭肌、臀大肌',
    secondaryMuscles: '腿後側、核心',
    primaryIds: ['quads', 'glutes'],
    secondaryIds: ['hamstrings', 'lower_back', 'abs'],
    equipment: '槓鈴',
    defaultUnit: 'kg',
    defaultWeight: 95,
    defaultReps: 6,
    defaultSets: 4,
    imageUrl: `${XSW}images/0043-9281.jpg`,
    gifUrl: `${XSW}videos/0043-9281.gif`,
    tip: '核心吸氣繃緊，膝蓋對準腳尖方向下蹲至大腿平行地面。',
  },
  {
    id: '0334',
    name: '啞鈴側平舉',
    nameEn: 'dumbbell lateral raise',
    focusArea: '肩',
    subMuscle: '三角肌中束',
    secondaryMuscles: '斜方肌',
    primaryIds: ['delts_side'],
    secondaryIds: ['traps', 'delts_front'],
    equipment: '啞鈴',
    defaultUnit: 'lb',
    defaultWeight: 20,
    defaultReps: 14,
    defaultSets: 4,
    imageUrl: `${XSW}images/0334-4399.jpg`,
    gifUrl: `${XSW}videos/0334-4399.gif`,
    tip: '由手肘引導往兩側抬至與肩同高，避免聳肩代償。',
  },
  {
    id: '0200',
    name: '繩索三頭下壓',
    nameEn: 'cable pushdown (with rope attachment)',
    focusArea: '手臂',
    subMuscle: '肱三頭肌',
    secondaryMuscles: '前臂、核心',
    primaryIds: ['triceps'],
    secondaryIds: ['forearms', 'abs'],
    equipment: '繩索',
    defaultUnit: 'lb',
    defaultWeight: 50,
    defaultReps: 12,
    defaultSets: 3,
    imageUrl: `${XSW}images/0200-5992.jpg`,
    gifUrl: `${XSW}videos/0200-5992.gif`,
    tip: '大臂夾緊身體兩側固定不動，壓到底順勢將繩索往外分開。',
  },
  {
    id: '0175',
    name: '繩索跪姿捲腹',
    nameEn: 'cable kneeling crunch',
    focusArea: '核心',
    subMuscle: '腹直肌',
    secondaryMuscles: '腹斜肌',
    primaryIds: ['abs'],
    secondaryIds: ['obliques'],
    equipment: '繩索',
    defaultUnit: 'lb',
    defaultWeight: 70,
    defaultReps: 15,
    defaultSets: 3,
    imageUrl: `${XSW}images/0175-1824.jpg`,
    gifUrl: `${XSW}videos/0175-1824.gif`,
    tip: '固定骨盆不動，吐氣將肋骨往骨盆捲縮。',
  },
];

interface RawCatalogItem {
  id: string;
  name: string;
  nameEn: string;
  area: FocusArea;
  eq: string;
  sub: string;
  sec: string;
  p: MuscleRegionId[];
  s: MuscleRegionId[];
  unit: WeightUnit;
  img: string;
  gif: string;
  steps?: string[];
}

let cachedOnlineCatalog: ExerciseSuggestion[] | null = null;

/**
 * Lazily loads all 1,324 exercises from /exercises-catalog.json (online-only).
 */
export async function loadOnlineEncyclopedia(): Promise<ExerciseSuggestion[]> {
  if (cachedOnlineCatalog) return cachedOnlineCatalog;
  const resp = await fetch(`${import.meta.env.BASE_URL}exercises-catalog.json`);
  if (!resp.ok) throw new Error(`無法載入動作圖鑑（HTTP ${resp.status}）`);
  const rows = (await resp.json()) as RawCatalogItem[];
  cachedOnlineCatalog = rows.map((r) => ({
    id: r.id,
    name: r.name,
    nameEn: r.nameEn,
    focusArea: r.area,
    subMuscle: r.sub,
    secondaryMuscles: r.sec,
    primaryIds: r.p,
    secondaryIds: r.s,
    equipment: r.eq,
    defaultUnit: r.unit,
    defaultWeight: r.unit === 'lb' ? 60 : 30,
    defaultReps: 10,
    defaultSets: 3,
    imageUrl: r.img,
    gifUrl: r.gif,
    steps: r.steps,
    tip: (r.steps && r.steps[0]) || '保持核心穩定與呼吸節奏，專注目標肌群收縮。',
  }));
  return cachedOnlineCatalog;
}

export function loadCustomExercises(): ExerciseSuggestion[] {
  try {
    const raw = localStorage.getItem(CUSTOM_EX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomExercise(
  name: string,
  focusArea: FocusArea,
  defaultUnit: WeightUnit = 'kg'
): ExerciseSuggestion {
  const defaultMap: Record<FocusArea, { p: MuscleRegionId[]; s: MuscleRegionId[] }> = {
    胸: { p: ['chest_mid'], s: ['delts_front', 'triceps'] },
    背: { p: ['lats', 'mid_back'], s: ['biceps'] },
    腿: { p: ['quads', 'glutes'], s: ['hamstrings'] },
    肩: { p: ['delts_side', 'delts_front'], s: ['traps'] },
    手臂: { p: ['biceps', 'triceps'], s: ['forearms'] },
    核心: { p: ['abs'], s: ['obliques'] },
    有氧: { p: ['quads', 'calves'], s: ['abs'] },
    全身: { p: ['quads', 'chest_mid', 'lats'], s: ['abs'] },
  };
  const cfg = defaultMap[focusArea] || defaultMap['胸'];
  const entry: ExerciseSuggestion = {
    id: `custom-${Date.now().toString(36)}`,
    name: name.trim(),
    focusArea,
    subMuscle: `${focusArea}自訂動作`,
    secondaryMuscles: '核心穩定',
    primaryIds: cfg.p,
    secondaryIds: cfg.s,
    equipment: '自訂',
    defaultUnit,
    defaultWeight: defaultUnit === 'lb' ? 40 : 20,
    defaultReps: 10,
    defaultSets: 3,
    imageUrl: `${XSW}images/0025-EIeI8Vf.jpg`,
    gifUrl: `${XSW}videos/0025-EIeI8Vf.gif`,
    tip: '你自訂新增的專屬動作，已永久儲存至下拉選單。',
    isCustom: true,
  };
  const existing = loadCustomExercises();
  const next = [entry, ...existing.filter((e) => e.name !== entry.name)];
  try {
    localStorage.setItem(CUSTOM_EX_KEY, JSON.stringify(next));
  } catch {
    // ignore storage restrictions
  }
  return entry;
}

export function getAllExercises(
  customList: ExerciseSuggestion[],
  onlineList?: ExerciseSuggestion[] | null
): ExerciseSuggestion[] {
  const base = onlineList && onlineList.length > 0 ? onlineList : EXERCISE_CATALOG;
  return [...customList, ...base];
}
