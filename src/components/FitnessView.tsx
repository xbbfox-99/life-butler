import { useEffect, useMemo, useState } from 'react';
import {
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  Watch,
  X,
} from 'lucide-react';
import {
  formatExerciseWeight,
  getAllExercises,
  getExerciseTopSet,
  getExerciseVolumeKg,
  loadCustomExercises,
  loadOnlineEncyclopedia,
  saveCustomExercise,
  toKg,
  type ExerciseSuggestion,
} from '../data/exerciseCatalog';
import { formatDateLocal } from '../data/seedData';
import { formatRelativeDays } from '../lib/aiSearch';
import type {
  ExerciseSet,
  FitnessLog,
  FocusArea,
  SingleSetRecord,
  WeightUnit,
} from '../types/butler';
import { BarbellMixCalculator } from './BarbellMixCalculator';
import { ExerciseIllustration } from './ExerciseIllustration';
import { FitnessCharts } from './FitnessCharts';
import { GarminMetricsPanel } from './GarminMetricsPanel';
import { MuscleDiagram } from './MuscleDiagram';
import { RestTimerCard, RestTimerMiniBar, useRestTimer } from './RestTimer';

interface FitnessViewProps {
  logs: FitnessLog[];
  highlightId: string | null;
  garminConfigured: boolean;
  garminLastSyncedAt?: string;
  garminSyncBusy: boolean;
  onSyncGarmin: (opts?: { limit?: number }) => Promise<void>;
  onLoadGarminSeries: (logId: string) => Promise<void>;
  onOpenSettings: () => void;
  onAddWorkout: (log: Omit<FitnessLog, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateWorkout: (id: string, log: Omit<FitnessLog, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onDeleteWorkout: (id: string) => void;
}

const STRENGTH_AREAS: ('全部' | FocusArea)[] = [
  '全部',
  '胸',
  '背',
  '腿',
  '肩',
  '手臂',
  '核心',
  '全身',
];

const DEFAULT_CARDIO_TYPES = [
  '跑步',
  '快走／健走',
  '羽球',
  '游泳',
  '單車',
  '籃球',
  '跳繩',
  '登山健行',
  '飛輪',
  '跑步機／滑步機',
  'HIIT／拳擊有氧',
];
const CARDIO_FILTER_TYPES = ['全部', '跑步', '羽球', '游泳', '單車', '籃球', '快走', '跳繩', '其他'];
const CUSTOM_CARDIO_KEY = 'lifebutler_custom_cardio_v1';

function loadCustomCardioTypes(): string[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_CARDIO_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.trim()) : [];
  } catch {
    return [];
  }
}

function saveCustomCardioType(name: string): string[] {
  const clean = name.trim();
  const prev = loadCustomCardioTypes();
  if (!clean || prev.includes(clean)) return prev;
  const next = [clean, ...prev];
  try {
    window.localStorage.setItem(CUSTOM_CARDIO_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota / sandbox errors
  }
  return next;
}

const GUIDE_AREAS: FocusArea[] = ['胸', '背', '腿', '肩', '手臂', '核心', '有氧'];
const ROW_AREAS: FocusArea[] = ['胸', '背', '腿', '肩', '手臂', '核心', '全身'];
const GUIDE_EQUIPMENTS = ['全部器械', '槓鈴', '啞鈴', '繩索', '徒手自重', '機械式', '史密斯機'];
const ADD_CUSTOM_VALUE = '__ADD_CUSTOM__';

interface DraftSetRow {
  weight: string;
  unit: WeightUnit;
  reps: string;
}

interface DraftExercise {
  area: FocusArea;
  name: string;
  unit: WeightUnit;
  targetMuscle: string;
  setRows: DraftSetRow[];
  showCalc?: boolean;
  addingCustom?: boolean;
  customDraftName?: string;
}

function makeDefaultSetRows(
  weight: number,
  reps: number,
  count: number,
  unit: WeightUnit = 'kg'
): DraftSetRow[] {
  const safeCount = Math.max(1, Math.min(8, count || 3));
  return Array.from({ length: safeCount }, () => ({
    weight: weight > 0 ? String(weight) : '',
    unit,
    reps: String(reps || 10),
  }));
}

function expandExerciseSetDetails(ex: ExerciseSet): SingleSetRecord[] {
  const defaultUnit: WeightUnit = ex.unit || 'kg';
  if (ex.setDetails && ex.setDetails.length > 0) {
    return ex.setDetails.map((s) => ({
      inputWeight: s.inputWeight,
      unit: s.unit || defaultUnit,
      weightKg: s.weightKg > 0 ? s.weightKg : toKg(s.inputWeight, s.unit || defaultUnit),
      reps: s.reps,
    }));
  }
  const rawW =
    typeof ex.inputWeight === 'number' ? ex.inputWeight : ex.weightKg > 0 ? ex.weightKg : 0;
  const wKg = ex.weightKg > 0 ? ex.weightKg : toKg(rawW, defaultUnit);
  const count = Math.max(1, ex.sets || 1);
  return Array.from({ length: count }, () => ({
    inputWeight: rawW,
    unit: defaultUnit,
    weightKg: wKg,
    reps: ex.reps || 10,
  }));
}

function mergeExerciseSets(existing: ExerciseSet[], incoming: ExerciseSet[]): ExerciseSet[] {
  const result: ExerciseSet[] = existing.map((e) => ({ ...e }));
  for (const inc of incoming) {
    const idx = result.findIndex((e) => e.name.trim() === inc.name.trim());
    if (idx === -1) {
      result.push(inc);
      continue;
    }
    const combined = [...expandExerciseSetDetails(result[idx]), ...expandExerciseSetDetails(inc)];
    const topSet = combined.reduce((best, cur) => {
      if (cur.weightKg !== best.weightKg) return cur.weightKg > best.weightKg ? cur : best;
      return cur.reps > best.reps ? cur : best;
    }, combined[0]);
    result[idx] = {
      ...result[idx],
      inputWeight: topSet.inputWeight,
      unit: topSet.unit || result[idx].unit || inc.unit || 'kg',
      weightKg: topSet.weightKg,
      reps: topSet.reps,
      sets: combined.length,
      setDetails: combined,
    };
  }
  return result;
}

function getCardioMeta(log: FitnessLog) {
  const sport = log.subFocus || log.exercises[0]?.name || '有氧運動';
  const ex0 = log.exercises[0];
  const distanceKm =
    ex0 && typeof ex0.inputWeight === 'number' && ex0.inputWeight > 0
      ? ex0.inputWeight
      : undefined;
  const calories =
    ex0 && typeof ex0.reps === 'number' && ex0.reps >= 20 ? ex0.reps : undefined;
  let paceLabel: string | undefined;
  if (distanceKm && distanceKm > 0 && log.durationMin > 0 && /(跑|快走|健行)/.test(sport)) {
    const totalSec = Math.round((log.durationMin * 60) / distanceKm);
    const mm = Math.floor(totalSec / 60);
    const ss = String(totalSec % 60).padStart(2, '0');
    paceLabel = `${mm}'${ss}"/km`;
  }
  return { sport, distanceKm, calories, paceLabel };
}

export function FitnessView({
  logs,
  highlightId,
  garminConfigured,
  garminLastSyncedAt,
  garminSyncBusy,
  onSyncGarmin,
  onLoadGarminSeries,
  onOpenSettings,
  onAddWorkout,
  onUpdateWorkout,
  onDeleteWorkout,
}: FitnessViewProps) {
  const [subTab, setSubTab] = useState<'cardio' | 'strength' | 'guide'>('strength');
  const restTimer = useRestTimer(90);
  const [activeArea, setActiveArea] = useState<'全部' | FocusArea>('全部');
  const [activeCardioType, setActiveCardioType] = useState<string>('全部');
  const [guideArea, setGuideArea] = useState<FocusArea>('胸');
  const [guideEquipment, setGuideEquipment] = useState<string>('全部器械');
  const [guideSearch, setGuideSearch] = useState('');
  const [guideLimit, setGuideLimit] = useState(24);
  const [onlineCatalog, setOnlineCatalog] = useState<ExerciseSuggestion[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [detailExercise, setDetailExercise] = useState<ExerciseSuggestion | null>(null);
  const [detailVisualTab, setDetailVisualTab] = useState<'pose' | 'muscle'>('pose');
  const [guideTargetDate, setGuideTargetDate] = useState(() => formatDateLocal(new Date()));
  const [customExercises, setCustomExercises] = useState<ExerciseSuggestion[]>(() =>
    loadCustomExercises()
  );
  const [customCardioTypes, setCustomCardioTypes] = useState<string[]>(() =>
    loadCustomCardioTypes()
  );
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [editingStrengthId, setEditingStrengthId] = useState<string | null>(null);
  const [showCardioSheet, setShowCardioSheet] = useState(false);
  const [editingCardioId, setEditingCardioId] = useState<string | null>(null);
  const [expandedLogIds, setExpandedLogIds] = useState<Record<string, boolean>>({});
  const [loadingSeriesIds, setLoadingSeriesIds] = useState<Record<string, boolean>>({});
  const [seriesErrorMap, setSeriesErrorMap] = useState<Record<string, string | null>>({});

  async function triggerLoadGarminSeries(logId: string) {
    setLoadingSeriesIds((prev) => ({ ...prev, [logId]: true }));
    setSeriesErrorMap((prev) => ({ ...prev, [logId]: null }));
    try {
      await onLoadGarminSeries(logId);
    } catch (err) {
      setSeriesErrorMap((prev) => ({
        ...prev,
        [logId]: err instanceof Error ? err.message : '無法載入運動變化圖',
      }));
    } finally {
      setLoadingSeriesIds((prev) => ({ ...prev, [logId]: false }));
    }
  }

  function toggleExpandLog(id: string) {
    setExpandedLogIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  // Strength workout form state
  const [title, setTitle] = useState('');
  const [workoutDate, setWorkoutDate] = useState(() => formatDateLocal(new Date()));
  const [durationMin, setDurationMin] = useState('55');
  const [bodyWeightKg, setBodyWeightKg] = useState('');
  const [notes, setNotes] = useState('');
  const [exercises, setExercises] = useState<DraftExercise[]>([
    {
      area: '胸',
      name: '槓鈴臥推',
      unit: 'kg',
      targetMuscle: '胸大肌',
      setRows: makeDefaultSetRows(60, 10, 3),
    },
  ]);

  // Cardio workout form state
  const [cardioSport, setCardioSport] = useState('跑步');
  const [cardioAddingCustom, setCardioAddingCustom] = useState(false);
  const [cardioCustomSport, setCardioCustomSport] = useState('');
  const [cardioDate, setCardioDate] = useState(() => formatDateLocal(new Date()));
  const [cardioDuration, setCardioDuration] = useState('35');
  const [cardioDistance, setCardioDistance] = useState('');
  const [cardioCalories, setCardioCalories] = useState('');
  const [cardioTitle, setCardioTitle] = useState('');
  const [cardioBw, setCardioBw] = useState('');
  const [cardioNotes, setCardioNotes] = useState('');

  const allCardioOptions = useMemo(
    () => Array.from(new Set([...customCardioTypes, ...DEFAULT_CARDIO_TYPES])),
    [customCardioTypes]
  );

  // Lazily load all 1,324 online exercises when user opens 動作圖鑑 or Add Strength modal
  useEffect(() => {
    if (onlineCatalog || (subTab !== 'guide' && !showAddSheet)) return;
    let mounted = true;
    loadOnlineEncyclopedia()
      .then((list) => {
        if (mounted) setOnlineCatalog(list);
      })
      .catch((err) => {
        if (mounted) setCatalogError(err instanceof Error ? err.message : '線上動作庫載入失敗');
      });
    return () => {
      mounted = false;
    };
  }, [subTab, showAddSheet, onlineCatalog]);

  const allExercises = useMemo(
    () => getAllExercises(customExercises, onlineCatalog),
    [customExercises, onlineCatalog]
  );

  const sortedLogs = useMemo(
    () => [...logs].sort((a, b) => b.workoutDate.localeCompare(a.workoutDate)),
    [logs]
  );

  const cardioLogs = useMemo(
    () => sortedLogs.filter((l) => l.focusArea === '有氧'),
    [sortedLogs]
  );

  const strengthLogs = useMemo(
    () => sortedLogs.filter((l) => l.focusArea !== '有氧'),
    [sortedLogs]
  );

  const filteredCardioLogs = useMemo(() => {
    if (activeCardioType === '全部') return cardioLogs;
    return cardioLogs.filter((l) => {
      const sport = getCardioMeta(l).sport;
      if (activeCardioType === '其他') {
        return !['跑步', '羽球', '游泳', '單車', '籃球', '快走', '跳繩'].some((k) =>
          sport.includes(k)
        );
      }
      return sport.includes(activeCardioType) || l.title.includes(activeCardioType);
    });
  }, [cardioLogs, activeCardioType]);

  const filteredStrengthLogs = useMemo(
    () =>
      activeArea === '全部'
        ? strengthLogs
        : strengthLogs.filter((l) => l.focusArea === activeArea),
    [strengthLogs, activeArea]
  );

  const guideExercises = useMemo(() => {
    const q = guideSearch.trim().toLowerCase();
    return allExercises.filter((ex) => {
      if (!q && ex.focusArea !== guideArea) return false;
      if (guideEquipment !== '全部器械' && ex.equipment !== guideEquipment) return false;
      if (!q) return true;
      return (
        ex.name.toLowerCase().includes(q) ||
        (ex.nameEn || '').toLowerCase().includes(q) ||
        ex.subMuscle.toLowerCase().includes(q) ||
        ex.equipment.toLowerCase().includes(q)
      );
    });
  }, [allExercises, guideArea, guideEquipment, guideSearch]);

  function getExercisesForArea(area: FocusArea): ExerciseSuggestion[] {
    const matched = allExercises.filter((ex) => ex.focusArea === area);
    return (matched.length > 0 ? matched : allExercises).slice(0, 80);
  }

  const currentMonth = formatDateLocal(new Date()).slice(0, 7);

  const monthStrength = useMemo(
    () => strengthLogs.filter((l) => l.workoutDate.startsWith(currentMonth)),
    [strengthLogs, currentMonth]
  );
  const monthStrengthMins = useMemo(
    () => monthStrength.reduce((sum, l) => sum + l.durationMin, 0),
    [monthStrength]
  );

  const monthCardio = useMemo(
    () => cardioLogs.filter((l) => l.workoutDate.startsWith(currentMonth)),
    [cardioLogs, currentMonth]
  );
  const monthCardioMins = useMemo(
    () => monthCardio.reduce((sum, l) => sum + l.durationMin, 0),
    [monthCardio]
  );
  const monthCardioKm = useMemo(
    () =>
      Number(
        monthCardio
          .reduce((sum, l) => sum + (getCardioMeta(l).distanceKm || 0), 0)
          .toFixed(1)
      ),
    [monthCardio]
  );

  const latestWeight = useMemo(
    () => sortedLogs.find((l) => typeof l.bodyWeightKg === 'number')?.bodyWeightKg,
    [sortedLogs]
  );

  function mapLogToDraftExercises(log: FitnessLog): DraftExercise[] {
    const fallbackArea: FocusArea = ROW_AREAS.includes(log.focusArea) ? log.focusArea : '全身';
    if (log.exercises.length === 0) return [];
    return log.exercises.map((ex) => {
      const matched = allExercises.find((e) => e.name === ex.name);
      const area: FocusArea =
        matched && ROW_AREAS.includes(matched.focusArea) ? matched.focusArea : fallbackArea;
      const defaultUnit: WeightUnit = ex.unit || 'kg';
      let setRows: DraftSetRow[];
      if (ex.setDetails && ex.setDetails.length > 0) {
        setRows = ex.setDetails.map((s) => ({
          weight: s.inputWeight > 0 ? String(s.inputWeight) : '',
          unit: s.unit || defaultUnit,
          reps: String(s.reps || 0),
        }));
      } else {
        const rawWeight =
          typeof ex.inputWeight === 'number'
            ? ex.inputWeight
            : ex.weightKg > 0
              ? ex.weightKg
              : 0;
        setRows = makeDefaultSetRows(rawWeight, ex.reps || 10, ex.sets || 3, defaultUnit);
      }
      return {
        area,
        name: ex.name,
        unit: defaultUnit,
        targetMuscle: ex.targetMuscle || matched?.subMuscle || '',
        setRows,
      };
    });
  }

  function openAddWithSuggestion(sug: ExerciseSuggestion, targetDate: string) {
    const chosenDate = targetDate || formatDateLocal(new Date());
    const sugArea: FocusArea = ROW_AREAS.includes(sug.focusArea) ? sug.focusArea : '全身';
    const newDraft: DraftExercise = {
      area: sugArea,
      name: sug.name,
      unit: sug.defaultUnit,
      targetMuscle: sug.subMuscle,
      setRows: makeDefaultSetRows(
        sug.defaultWeight,
        sug.defaultReps,
        sug.defaultSets,
        sug.defaultUnit
      ),
    };

    const existingSameDay = strengthLogs.find((l) => l.workoutDate === chosenDate);
    setDetailExercise(null);

    if (existingSameDay) {
      setEditingStrengthId(existingSameDay.id);
      setTitle(existingSameDay.title);
      setWorkoutDate(existingSameDay.workoutDate);
      setDurationMin(String(existingSameDay.durationMin || 55));
      setBodyWeightKg(
        typeof existingSameDay.bodyWeightKg === 'number'
          ? String(existingSameDay.bodyWeightKg)
          : ''
      );
      setNotes(existingSameDay.notes || '');
      setExercises([...mapLogToDraftExercises(existingSameDay), newDraft]);
    } else {
      setEditingStrengthId(null);
      setTitle(`${sugArea}訓練`);
      setWorkoutDate(chosenDate);
      setDurationMin('55');
      setBodyWeightKg('');
      setNotes('');
      setExercises([newDraft]);
    }
    setShowAddSheet(true);
  }

  function handleChangeRowArea(idx: number, nextArea: FocusArea) {
    const opts = getExercisesForArea(nextArea);
    const first = opts[0];
    setExercises((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              area: nextArea,
              name: first ? first.name : '',
              unit: first ? first.defaultUnit : item.unit,
              targetMuscle: first ? first.subMuscle : '',
              setRows: first
                ? makeDefaultSetRows(
                    first.defaultWeight,
                    first.defaultReps,
                    first.defaultSets,
                    first.defaultUnit
                  )
                : item.setRows,
              addingCustom: false,
            }
          : item
      )
    );
  }

  function handleSelectExercise(idx: number, selectedValue: string) {
    if (selectedValue === ADD_CUSTOM_VALUE) {
      setExercises((prev) =>
        prev.map((item, i) =>
          i === idx ? { ...item, addingCustom: true, customDraftName: '' } : item
        )
      );
      return;
    }
    const found = allExercises.find((e) => e.name === selectedValue);
    setExercises((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              name: selectedValue,
              unit: found ? found.defaultUnit : item.unit,
              targetMuscle: found ? found.subMuscle : item.targetMuscle,
              setRows: found
                ? makeDefaultSetRows(
                    found.defaultWeight,
                    found.defaultReps,
                    found.defaultSets,
                    found.defaultUnit
                  )
                : item.setRows,
              addingCustom: false,
            }
          : item
      )
    );
  }

  function confirmAddCustomExercise(idx: number) {
    const row = exercises[idx];
    const newName = (row.customDraftName || '').trim();
    if (!newName) return;
    const saved = saveCustomExercise(newName, row.area, row.unit);
    setCustomExercises(loadCustomExercises());
    setExercises((prev) =>
      prev.map((item, i) =>
        i === idx
          ? {
              ...item,
              name: saved.name,
              targetMuscle: saved.subMuscle,
              addingCustom: false,
              customDraftName: '',
            }
          : item
      )
    );
  }

  function updateExercise(idx: number, patch: Partial<DraftExercise>) {
    setExercises((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  }

  function setExerciseUnitAll(exIdx: number, nextUnit: WeightUnit) {
    setExercises((prev) =>
      prev.map((item, i) =>
        i === exIdx
          ? {
              ...item,
              unit: nextUnit,
              setRows: item.setRows.map((s) => ({ ...s, unit: nextUnit })),
            }
          : item
      )
    );
  }

  function applyCalcToExercise(
    exIdx: number,
    targetSetIdx: number | 'all',
    weight: number,
    unit: WeightUnit
  ) {
    setExercises((prev) =>
      prev.map((item, i) => {
        if (i !== exIdx) return item;
        const wStr = String(weight);
        return {
          ...item,
          unit: targetSetIdx === 'all' ? unit : item.unit,
          setRows: item.setRows.map((s, si) =>
            targetSetIdx === 'all' || si === targetSetIdx ? { ...s, weight: wStr, unit } : s
          ),
        };
      })
    );
  }

  function updateSetRow(exIdx: number, setIdx: number, patch: Partial<DraftSetRow>) {
    setExercises((prev) =>
      prev.map((item, i) =>
        i === exIdx
          ? {
              ...item,
              setRows: item.setRows.map((s, si) => (si === setIdx ? { ...s, ...patch } : s)),
            }
          : item
      )
    );
  }

  function addSetRow(exIdx: number) {
    setExercises((prev) =>
      prev.map((item, i) => {
        if (i !== exIdx) return item;
        const last = item.setRows[item.setRows.length - 1] || {
          weight: '20',
          unit: item.unit,
          reps: '10',
        };
        return {
          ...item,
          setRows: [...item.setRows, { weight: last.weight, unit: last.unit, reps: last.reps }],
        };
      })
    );
  }

  function removeSetRow(exIdx: number, setIdx: number) {
    setExercises((prev) =>
      prev.map((item, i) => {
        if (i !== exIdx || item.setRows.length <= 1) return item;
        return {
          ...item,
          setRows: item.setRows.filter((_, si) => si !== setIdx),
        };
      })
    );
  }

  function addExerciseRow() {
    const lastArea: FocusArea = exercises[exercises.length - 1]?.area || '胸';
    const opts = getExercisesForArea(lastArea);
    const defaultEx = opts[0] || allExercises[0];
    const u: WeightUnit = defaultEx?.defaultUnit || 'kg';
    setExercises((prev) => [
      ...prev,
      {
        area: lastArea,
        name: defaultEx?.name || '',
        unit: u,
        targetMuscle: defaultEx?.subMuscle || '',
        setRows: makeDefaultSetRows(
          defaultEx?.defaultWeight || 20,
          defaultEx?.defaultReps || 10,
          defaultEx?.defaultSets || 3,
          u
        ),
      },
    ]);
  }

  function removeExerciseRow(idx: number) {
    setExercises((prev) => prev.filter((_, i) => i !== idx));
  }

  function openNewStrengthSheet() {
    setEditingStrengthId(null);
    setTitle('');
    setWorkoutDate(formatDateLocal(new Date()));
    setDurationMin('55');
    setBodyWeightKg('');
    setNotes('');
    setExercises([
      {
        area: '胸',
        name: '槓鈴臥推',
        unit: 'kg',
        targetMuscle: '胸大肌',
        setRows: makeDefaultSetRows(60, 10, 3, 'kg'),
      },
    ]);
    setShowAddSheet(true);
  }

  function openEditStrengthSheet(log: FitnessLog) {
    setEditingStrengthId(log.id);
    setTitle(log.title);
    setWorkoutDate(log.workoutDate);
    setDurationMin(String(log.durationMin || 45));
    setBodyWeightKg(typeof log.bodyWeightKg === 'number' ? String(log.bodyWeightKg) : '');
    setNotes(log.notes || '');

    const fallbackArea: FocusArea = ROW_AREAS.includes(log.focusArea) ? log.focusArea : '全身';
    const mapped: DraftExercise[] =
      log.exercises.length > 0
        ? log.exercises.map((ex) => {
            const matched = allExercises.find((e) => e.name === ex.name);
            const area: FocusArea =
              matched && ROW_AREAS.includes(matched.focusArea) ? matched.focusArea : fallbackArea;
            const defaultUnit: WeightUnit = ex.unit || 'kg';
            let setRows: DraftSetRow[];
            if (ex.setDetails && ex.setDetails.length > 0) {
              setRows = ex.setDetails.map((s) => ({
                weight: s.inputWeight > 0 ? String(s.inputWeight) : '',
                unit: s.unit || defaultUnit,
                reps: String(s.reps || 0),
              }));
            } else {
              const rawWeight =
                typeof ex.inputWeight === 'number'
                  ? ex.inputWeight
                  : ex.weightKg > 0
                    ? ex.weightKg
                    : 0;
              setRows = makeDefaultSetRows(rawWeight, ex.reps || 10, ex.sets || 3, defaultUnit);
            }
            return {
              area,
              name: ex.name,
              unit: defaultUnit,
              targetMuscle: ex.targetMuscle || matched?.subMuscle || '',
              setRows,
            };
          })
        : [
            {
              area: fallbackArea,
              name: '槓鈴臥推',
              unit: 'kg',
              targetMuscle: '',
              setRows: makeDefaultSetRows(60, 10, 3, 'kg'),
            },
          ];

    setExercises(mapped);
    setShowAddSheet(true);
  }

  function openNewCardioSheet() {
    setEditingCardioId(null);
    setCardioSport('跑步');
    setCardioAddingCustom(false);
    setCardioCustomSport('');
    setCardioDate(formatDateLocal(new Date()));
    setCardioDuration('35');
    setCardioDistance('');
    setCardioCalories('');
    setCardioTitle('');
    setCardioBw('');
    setCardioNotes('');
    setShowCardioSheet(true);
  }

  function openEditCardioSheet(log: FitnessLog) {
    const meta = getCardioMeta(log);
    setEditingCardioId(log.id);
    if (!allCardioOptions.includes(meta.sport)) {
      setCustomCardioTypes(saveCustomCardioType(meta.sport));
    }
    setCardioSport(meta.sport);
    setCardioAddingCustom(false);
    setCardioCustomSport('');
    setCardioDate(log.workoutDate);
    setCardioDuration(String(log.durationMin || 30));
    setCardioDistance(meta.distanceKm !== undefined ? String(meta.distanceKm) : '');
    setCardioCalories(meta.calories !== undefined ? String(meta.calories) : '');
    setCardioTitle(log.title);
    setCardioBw(typeof log.bodyWeightKg === 'number' ? String(log.bodyWeightKg) : '');
    setCardioNotes(log.notes || '');
    setShowCardioSheet(true);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const validRows = exercises.filter((ex) => ex.name.trim().length > 0 && !ex.addingCustom);
    if (validRows.length === 0) return;

    const validExercises: ExerciseSet[] = validRows.map((ex) => {
      const setDetails: SingleSetRecord[] = ex.setRows
        .map((row) => {
          const w = Number(row.weight) || 0;
          const r = Number(row.reps) || 0;
          return {
            inputWeight: w,
            unit: row.unit,
            weightKg: toKg(w, row.unit),
            reps: r,
          };
        })
        .filter((s) => s.inputWeight > 0 || s.reps > 0);

      const safeSets: SingleSetRecord[] =
        setDetails.length > 0
          ? setDetails
          : [{ inputWeight: 0, unit: ex.unit, weightKg: 0, reps: 10 }];

      const topSet = safeSets.reduce((best, cur) => {
        if (cur.weightKg !== best.weightKg) return cur.weightKg > best.weightKg ? cur : best;
        return cur.reps > best.reps ? cur : best;
      }, safeSets[0]);

      return {
        name: ex.name.trim(),
        inputWeight: topSet.inputWeight,
        unit: topSet.unit || ex.unit,
        weightKg: topSet.weightKg,
        targetMuscle: ex.targetMuscle.trim() || undefined,
        reps: topSet.reps,
        sets: safeSets.length,
        setDetails: safeSets,
      };
    });

    const uniqueAreas = Array.from(new Set(validRows.map((r) => r.area)));
    const primaryArea: FocusArea = uniqueAreas[0] || '全身';
    const autoTitle =
      uniqueAreas.length > 1
        ? `${uniqueAreas.slice(0, 2).join('・')}訓練`
        : `${primaryArea}訓練（${validExercises[0].name}）`;

    const payload: Omit<FitnessLog, 'id' | 'createdAt' | 'updatedAt'> = {
      title: title.trim() || autoTitle,
      workoutDate,
      focusArea: primaryArea,
      durationMin: Number(durationMin) || 45,
      bodyWeightKg: bodyWeightKg ? Number(bodyWeightKg) : undefined,
      exercises: validExercises,
      notes: notes.trim() || undefined,
    };

    const sameDayOther = strengthLogs.find(
      (l) => l.workoutDate === workoutDate && l.id !== editingStrengthId
    );

    if (sameDayOther) {
      // Merge into the existing strength workout for that date so same-day training stays ONE record
      const mergedExercises = mergeExerciseSets(sameDayOther.exercises, validExercises);
      const mergedNotes =
        [sameDayOther.notes, notes.trim()]
          .filter((s): s is string => Boolean(s && s.trim()))
          .filter((v, i, arr) => arr.indexOf(v) === i)
          .join(' / ') || undefined;
      const mergedTitle =
        title.trim() && title.trim() !== autoTitle
          ? title.trim()
          : sameDayOther.title || autoTitle;

      const mergedPayload: Omit<FitnessLog, 'id' | 'createdAt' | 'updatedAt'> = {
        title: mergedTitle,
        workoutDate,
        focusArea: sameDayOther.focusArea || primaryArea,
        durationMin: Math.max(sameDayOther.durationMin || 0, Number(durationMin) || 45),
        bodyWeightKg: bodyWeightKg ? Number(bodyWeightKg) : sameDayOther.bodyWeightKg,
        exercises: mergedExercises,
        notes: mergedNotes,
      };

      onUpdateWorkout(sameDayOther.id, mergedPayload);
      if (editingStrengthId) {
        onDeleteWorkout(editingStrengthId);
      }
    } else if (editingStrengthId) {
      onUpdateWorkout(editingStrengthId, payload);
    } else {
      onAddWorkout(payload);
    }
    setEditingStrengthId(null);
    setTitle('');
    setNotes('');
    setShowAddSheet(false);
    setSubTab('strength');
  }

  function loadExistingDayIntoDraft(existing: FitnessLog) {
    setEditingStrengthId(existing.id);
    setTitle(existing.title);
    setDurationMin(String(existing.durationMin || 55));
    setBodyWeightKg(
      typeof existing.bodyWeightKg === 'number' ? String(existing.bodyWeightKg) : bodyWeightKg
    );
    setNotes(
      [existing.notes, notes.trim()].filter(Boolean).join(' / ')
    );
    setExercises((prev) => [...mapLogToDraftExercises(existing), ...prev]);
  }

  function confirmAddCustomCardio() {
    const clean = cardioCustomSport.trim();
    if (!clean) return;
    const next = saveCustomCardioType(clean);
    setCustomCardioTypes(next);
    setCardioSport(clean);
    setCardioAddingCustom(false);
    setCardioCustomSport('');
  }

  function handleCardioSubmit(e: React.FormEvent) {
    e.preventDefault();
    let sportName = cardioSport;
    if (cardioAddingCustom) {
      const clean = cardioCustomSport.trim();
      if (clean) {
        setCustomCardioTypes(saveCustomCardioType(clean));
        sportName = clean;
      } else {
        sportName = '有氧運動';
      }
    }
    const distNum = cardioDistance ? Number(cardioDistance) : 0;
    const calNum = cardioCalories ? Number(cardioCalories) : 0;
    const autoTitle = distNum > 0 ? `${sportName} ${distNum} km` : sportName;

    const existingCardio = editingCardioId
      ? logs.find((l) => l.id === editingCardioId)
      : undefined;

    const payload: Omit<FitnessLog, 'id' | 'createdAt' | 'updatedAt'> = {
      title: cardioTitle.trim() || autoTitle,
      workoutDate: cardioDate,
      focusArea: '有氧',
      subFocus: sportName,
      durationMin: Number(cardioDuration) || 30,
      bodyWeightKg: cardioBw ? Number(cardioBw) : undefined,
      exercises: [
        {
          name: sportName,
          weightKg: 0,
          inputWeight: distNum,
          unit: 'kg',
          targetMuscle:
            [distNum > 0 ? `${distNum} km` : '', calNum > 0 ? `${calNum} kcal` : '']
              .filter(Boolean)
              .join(' · ') || undefined,
          reps: calNum,
          sets: 1,
        },
      ],
      notes: cardioNotes.trim() || undefined,
      garminMetrics: existingCardio?.garminMetrics,
    };

    if (editingCardioId) {
      onUpdateWorkout(editingCardioId, payload);
    } else {
      onAddWorkout(payload);
    }
    setEditingCardioId(null);
    setCardioTitle('');
    setCardioDistance('');
    setCardioCalories('');
    setCardioAddingCustom(false);
    setCardioCustomSport('');
    setCardioNotes('');
    setShowCardioSheet(false);
    setSubTab('cardio');
  }

  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div className="underline-tabs" role="tablist">
          <button
            type="button"
            className={`underline-tab ${subTab === 'cardio' ? 'active' : ''}`}
            onClick={() => setSubTab('cardio')}
          >
            有氧運動
          </button>
          <button
            type="button"
            className={`underline-tab ${subTab === 'strength' ? 'active' : ''}`}
            onClick={() => setSubTab('strength')}
          >
            重訓
          </button>
          <button
            type="button"
            className={`underline-tab ${subTab === 'guide' ? 'active' : ''}`}
            onClick={() => setSubTab('guide')}
          >
            動作圖鑑
          </button>
        </div>
        <button
          type="button"
          id="btn-add-fitness-log"
          className="btn btn-primary btn-sm"
          style={{ flexShrink: 0 }}
          onClick={() =>
            subTab === 'cardio' ? openNewCardioSheet() : openNewStrengthSheet()
          }
        >
          <Plus size={14} /> {subTab === 'cardio' ? '記錄有氧' : '記錄重訓'}
        </button>
      </div>

      {subTab === 'guide' ? (
        <>
          <div className="quick-bar" style={{ padding: '7px 12px' }}>
            <Search size={16} style={{ color: 'var(--ink-faint)', alignSelf: 'center' }} />
            <input
              value={guideSearch}
              onChange={(e) => {
                setGuideSearch(e.target.value);
                setGuideLimit(24);
              }}
              placeholder="搜尋 1,324 個中／英文動作（例：臥推、squat、下拉）"
            />
          </div>

          {!guideSearch.trim() && (
            <div className="chip-row" aria-label="部位分類">
              {GUIDE_AREAS.map((area) => (
                <button
                  key={area}
                  type="button"
                  className={`chip ${guideArea === area ? 'active' : ''}`}
                  onClick={() => {
                    setGuideArea(area);
                    setGuideLimit(24);
                  }}
                >
                  {area}
                </button>
              ))}
            </div>
          )}

          <div className="chip-row" aria-label="器械篩選">
            {GUIDE_EQUIPMENTS.map((eq) => (
              <button
                key={eq}
                type="button"
                className={`chip ${guideEquipment === eq ? 'active' : ''}`}
                style={{ fontSize: 12, padding: '4px 11px' }}
                onClick={() => {
                  setGuideEquipment(eq);
                  setGuideLimit(24);
                }}
              >
                {eq}
              </button>
            ))}
          </div>

          {catalogError && (
            <div className="section-meta" style={{ color: 'var(--danger)' }}>
              {catalogError}（目前顯示精選預設動作）
            </div>
          )}

          <div className="section-meta">
            共 {guideExercises.length} 個動作 · 點擊卡片檢視動畫演示與肌肉感受圖
          </div>

          <div className="gallery-grid">
            {guideExercises.slice(0, guideLimit).map((sug) => (
              <button
                key={sug.id}
                type="button"
                className="gallery-card"
                onClick={() => {
                  setDetailExercise(sug);
                  setDetailVisualTab('pose');
                }}
              >
                <div className="gallery-card-media" style={{ background: '#FFFFFF' }}>
                  <ExerciseIllustration
                    imageUrl={sug.imageUrl}
                    gifUrl={sug.gifUrl}
                    title={sug.name}
                  />
                </div>
                <div className="gallery-card-info">
                  <div className="gallery-card-title">{sug.name}</div>
                  <div className="gallery-card-sub">
                    {sug.subMuscle} · {sug.equipment}
                  </div>
                </div>
              </button>
            ))}
          </div>

          {guideExercises.length > guideLimit && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setGuideLimit((n) => n + 24)}
            >
              載入更多動作（還有 {guideExercises.length - guideLimit} 個）
            </button>
          )}
        </>
      ) : subTab === 'cardio' ? (
        <>
          <div
            className="card"
            style={{
              padding: '10px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
              <span
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 10,
                  background: 'var(--brand-soft)',
                  color: 'var(--brand)',
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                <Watch size={16} />
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, lineHeight: 1.25 }}>
                  Garmin 手錶有氧同步
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  {garminConfigured
                    ? garminLastSyncedAt
                      ? `上次同步：${new Date(garminLastSyncedAt).toLocaleString('zh-TW', {
                          month: 'numeric',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                          hour12: false,
                        })}`
                      : '已連線 · 點擊右側立即拉取最新紀錄'
                    : '串接你的 Cloudflare Worker 即可一鍵同步'}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {garminConfigured ? (
                <>
                  <button
                    type="button"
                    id="btn-sync-garmin"
                    className="btn btn-primary btn-sm"
                    onClick={() => void onSyncGarmin({ limit: 30 })}
                    disabled={garminSyncBusy}
                    style={{ gap: 5 }}
                  >
                    <RefreshCw
                      size={13}
                      style={
                        garminSyncBusy
                          ? { animation: 'spin 0.9s linear infinite' }
                          : undefined
                      }
                    />
                    {garminSyncBusy ? '同步中…' : '同步 Garmin'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={onOpenSettings}
                    aria-label="Garmin 連線設定"
                    title="Garmin 連線設定"
                    style={{ padding: '7px 9px' }}
                  >
                    <Settings size={14} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  id="btn-setup-garmin"
                  className="btn btn-secondary btn-sm"
                  onClick={onOpenSettings}
                >
                  <Settings size={13} /> 設定連線
                </button>
              )}
            </div>
          </div>

          <div className="summary-strip" aria-label="本月有氧運動統計">
            <div className="summary-cell">
              <span className="summary-num">{monthCardio.length}</span>
              <span className="summary-label">本月有氧（次）</span>
            </div>
            <div className="summary-cell">
              <span className="summary-num">{monthCardioMins}</span>
              <span className="summary-label">累計時長（分）</span>
            </div>
            <div className="summary-cell">
              <span className="summary-num">{monthCardioKm > 0 ? monthCardioKm : '—'}</span>
              <span className="summary-label">本月距離（km）</span>
            </div>
          </div>

          <div className="chip-row" role="tablist" aria-label="有氧運動類型篩選">
            {CARDIO_FILTER_TYPES.map((sport) => (
              <button
                key={sport}
                type="button"
                className={`chip ${activeCardioType === sport ? 'active' : ''}`}
                onClick={() => setActiveCardioType(sport)}
              >
                {sport}
              </button>
            ))}
          </div>

          {filteredCardioLogs.length === 0 ? (
            <div className="empty-state">這個分類還沒有有氧運動紀錄</div>
          ) : (
            <div className="record-list">
              {filteredCardioLogs.map((log) => {
                const meta = getCardioMeta(log);
                const isGarmin = log.id.startsWith('garmin-');
                const gm =
                  log.garminMetrics ||
                  (isGarmin ? { activityId: log.id.slice('garmin-'.length) } : undefined);
                const hasMetrics = Boolean(gm);
                const isExpanded =
                  hasMetrics && (Boolean(expandedLogIds[log.id]) || highlightId === log.id);
                const displayPace = gm?.avgPaceLabel || meta.paceLabel;

                return (
                  <article
                    key={log.id}
                    className={`record-item ${highlightId === log.id ? 'highlight' : ''}`}
                    style={hasMetrics ? { cursor: 'pointer' } : undefined}
                    onClick={hasMetrics ? () => toggleExpandLog(log.id) : undefined}
                  >
                    <div className="record-top">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="record-meta" style={{ marginBottom: 4 }}>
                          <span className="badge badge-fit">{meta.sport}</span>
                          {isGarmin && (
                            <span
                              className="badge"
                              style={{
                                background: 'var(--brand-soft)',
                                color: 'var(--brand)',
                                fontSize: 10.5,
                              }}
                            >
                              Garmin
                            </span>
                          )}
                          <span>
                            {log.workoutDate}（{formatRelativeDays(log.workoutDate)}）
                          </span>
                          <span>· {log.durationMin} 分鐘</span>
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <h3 className="record-title">{log.title}</h3>
                          {hasMetrics && (
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                                fontSize: 12,
                                fontWeight: 600,
                                color: 'var(--brand)',
                              }}
                            >
                              {isExpanded ? (
                                <>
                                  收合表現 <ChevronUp size={14} />
                                </>
                              ) : (
                                <>
                                  運動表現 <ChevronDown size={14} />
                                </>
                              )}
                            </span>
                          )}
                        </div>
                      </div>
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ border: 'none', padding: 6, borderRadius: 8 }}
                          onClick={() => openEditCardioSheet(log)}
                          aria-label="編輯有氧紀錄"
                          title="編輯"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ border: 'none', padding: 6, borderRadius: 8, color: 'var(--danger)' }}
                          onClick={() => onDeleteWorkout(log.id)}
                          aria-label="刪除有氧紀錄"
                          title="刪除"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {(meta.distanceKm || displayPace || meta.calories || gm?.averageHR) && (
                      <div className="record-meta">
                        {meta.distanceKm && <span>距離 {meta.distanceKm} km</span>}
                        {displayPace && <span>配速 {displayPace}</span>}
                        {!displayPace && gm?.avgSpeedKmh && <span>均速 {gm.avgSpeedKmh} km/h</span>}
                        {gm?.averageHR && <span>均心率 {gm.averageHR} bpm</span>}
                        {meta.calories && <span>{meta.calories} kcal</span>}
                        {gm?.trainingEffectLabel && (
                          <span style={{ color: 'var(--brand)', fontWeight: 600 }}>
                            {gm.trainingEffectLabel}
                          </span>
                        )}
                      </div>
                    )}

                    {isExpanded && gm && (
                      <GarminMetricsPanel
                        title={log.title}
                        workoutDate={log.workoutDate}
                        durationMin={log.durationMin}
                        metrics={gm}
                        sportName={meta.sport}
                        canLoadSeries={garminConfigured}
                        loadingSeries={Boolean(loadingSeriesIds[log.id])}
                        seriesError={seriesErrorMap[log.id] || null}
                        onLoadSeries={() => void triggerLoadGarminSeries(log.id)}
                      />
                    )}

                    {log.notes && !isExpanded && <p className="record-notes">{log.notes}</p>}
                  </article>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>
          <RestTimerCard timer={restTimer} />

          <div className="summary-strip" aria-label="本月重訓統計">
            <div className="summary-cell">
              <span className="summary-num">{monthStrength.length}</span>
              <span className="summary-label">本月重訓（次）</span>
            </div>
            <div className="summary-cell">
              <span className="summary-num">{monthStrengthMins}</span>
              <span className="summary-label">累計時長（分）</span>
            </div>
            <div className="summary-cell">
              <span className="summary-num">{latestWeight ?? '—'}</span>
              <span className="summary-label">最新體重（kg）</span>
            </div>
          </div>

          <FitnessCharts logs={logs} />

          <div className="chip-row" role="tablist" aria-label="重訓部位篩選">
            {STRENGTH_AREAS.map((area) => (
              <button
                key={area}
                type="button"
                className={`chip ${activeArea === area ? 'active' : ''}`}
                onClick={() => setActiveArea(area)}
              >
                {area}
              </button>
            ))}
          </div>

          {filteredStrengthLogs.length === 0 ? (
            <div className="empty-state">這個部位還沒有重訓紀錄</div>
          ) : (
            <div className="record-list">
              {filteredStrengthLogs.map((log) => {
                const totalVolumeKg = Math.round(
                  log.exercises.reduce((sum, ex) => sum + getExerciseVolumeKg(ex), 0)
                );
                const totalSets = log.exercises.reduce(
                  (sum, ex) => sum + (ex.setDetails?.length || ex.sets || 0),
                  0
                );
                const isExpanded = Boolean(expandedLogIds[log.id]) || highlightId === log.id;
                return (
                  <article
                    key={log.id}
                    className={`record-item ${highlightId === log.id ? 'highlight' : ''}`}
                    style={{ cursor: 'pointer' }}
                    onClick={() => toggleExpandLog(log.id)}
                  >
                    <div className="record-top">
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="record-meta" style={{ marginBottom: 4 }}>
                          <span className="badge badge-fit">{log.focusArea}</span>
                          <span>
                            {log.workoutDate}（{formatRelativeDays(log.workoutDate)}）
                          </span>
                          <span>· {log.durationMin} 分</span>
                          {totalVolumeKg > 0 && <span>· {totalVolumeKg.toLocaleString()} kg</span>}
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <h3 className="record-title">{log.title}</h3>
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                              fontSize: 12,
                              fontWeight: 600,
                              color: 'var(--brand)',
                            }}
                          >
                            {isExpanded ? (
                              <>
                                收合 <ChevronUp size={14} />
                              </>
                            ) : (
                              <>
                                {log.exercises.length} 動作 · {totalSets} 組{' '}
                                <ChevronDown size={14} />
                              </>
                            )}
                          </span>
                        </div>
                      </div>
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ border: 'none', padding: 6, borderRadius: 8 }}
                          onClick={() => openEditStrengthSheet(log)}
                          aria-label="編輯重訓紀錄"
                          title="編輯"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          style={{ border: 'none', padding: 6, borderRadius: 8, color: 'var(--danger)' }}
                          onClick={() => onDeleteWorkout(log.id)}
                          aria-label="刪除重訓紀錄"
                          title="刪除"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>

                    {isExpanded && log.exercises.length > 0 && (
                      <div
                        className="exercise-list"
                        style={{ marginTop: 4 }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {log.exercises.map((ex, idx) => {
                          const defaultUnit = ex.unit || 'kg';
                          const details = ex.setDetails;
                          const hasVariedSets =
                            Boolean(details && details.length > 1) &&
                            details!.some(
                              (s) =>
                                s.inputWeight !== details![0].inputWeight ||
                                s.reps !== details![0].reps ||
                                (s.unit || defaultUnit) !== (details![0].unit || defaultUnit)
                            );
                          const top = getExerciseTopSet(ex);
                          const weightLabel = formatExerciseWeight(ex);

                          if (hasVariedSets && details) {
                            return (
                              <div
                                key={`${log.id}-ex-${idx}`}
                                className="exercise-row"
                                style={{ flexDirection: 'column', alignItems: 'stretch', gap: 6 }}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    alignItems: 'center',
                                    gap: 8,
                                  }}
                                >
                                  <span style={{ fontWeight: 600 }}>{ex.name}</span>
                                  <span className="exercise-metrics" style={{ fontSize: 12 }}>
                                    最重 {top.value} {top.unit} · 共 {details.length} 組
                                  </span>
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                                  {details.map((s, si) => {
                                    const sUnit = s.unit || defaultUnit;
                                    return (
                                      <span
                                        key={si}
                                        style={{
                                          fontSize: 11.5,
                                          padding: '2px 7px',
                                          borderRadius: 7,
                                          background: 'var(--surface)',
                                          border: '1px solid var(--border)',
                                          color: 'var(--ink-muted)',
                                          fontVariantNumeric: 'tabular-nums',
                                        }}
                                      >
                                        #{si + 1}{' '}
                                        <strong style={{ color: 'var(--ink)' }}>
                                          {s.inputWeight > 0 ? `${s.inputWeight}${sUnit}` : '徒手'}
                                        </strong>{' '}
                                        × {s.reps}下
                                      </span>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div key={`${log.id}-ex-${idx}`} className="exercise-row">
                              <span>{ex.name}</span>
                              <span className="exercise-metrics">
                                {weightLabel ? `${weightLabel} × ` : ''}
                                {top.reps}×{top.totalSets}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {isExpanded && log.notes && <p className="record-notes">{log.notes}</p>}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Exercise Detail Sheet: Animated GIF + Sculpted Muscle Diagram + Step-by-step */}
      {detailExercise && (
        <div className="sheet-backdrop" onClick={() => setDetailExercise(null)}>
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <div>
                <h3 className="sheet-title">{detailExercise.name}</h3>
                <div className="section-meta" style={{ marginTop: 2 }}>
                  {detailExercise.nameEn ? `${detailExercise.nameEn} · ` : ''}
                  {detailExercise.equipment} · 建議 {detailExercise.defaultUnit.toUpperCase()}
                </div>
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setDetailExercise(null)}
                aria-label="關閉"
              >
                <X size={17} />
              </button>
            </div>

            <div className="segmented" role="tablist">
              <button
                type="button"
                className={`seg-btn ${detailVisualTab === 'pose' ? 'active' : ''}`}
                onClick={() => setDetailVisualTab('pose')}
              >
                動作動畫演示
              </button>
              <button
                type="button"
                className={`seg-btn ${detailVisualTab === 'muscle' ? 'active' : ''}`}
                onClick={() => setDetailVisualTab('muscle')}
              >
                肌肉感受圖
              </button>
            </div>

            {detailVisualTab === 'pose' ? (
              <ExerciseIllustration
                imageUrl={detailExercise.imageUrl}
                gifUrl={detailExercise.gifUrl}
                title={detailExercise.name}
                animate
              />
            ) : (
              <MuscleDiagram
                primary={detailExercise.primaryIds}
                secondary={detailExercise.secondaryIds}
              />
            )}

            <div className="exercise-list">
              <div className="exercise-row">
                <span style={{ color: 'var(--ink-muted)' }}>主要受力肌群</span>
                <span style={{ fontWeight: 600 }}>{detailExercise.subMuscle}</span>
              </div>
              <div className="exercise-row">
                <span style={{ color: 'var(--ink-muted)' }}>輔助協同肌群</span>
                <span>{detailExercise.secondaryMuscles}</span>
              </div>
            </div>

            {detailExercise.steps && detailExercise.steps.length > 0 ? (
              <ol
                className="record-notes"
                style={{ paddingLeft: 26, display: 'flex', flexDirection: 'column', gap: 5 }}
              >
                {detailExercise.steps.map((st, idx) => (
                  <li key={idx}>{st}</li>
                ))}
              </ol>
            ) : (
              <p className="record-notes">{detailExercise.tip}</p>
            )}

            <div
              style={{
                background: 'var(--surface-subtle)',
                borderRadius: 14,
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <label
                  htmlFor="guide-target-date"
                  style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)', flexShrink: 0 }}
                >
                  加入訓練日期
                </label>
                <input
                  id="guide-target-date"
                  type="date"
                  className="input"
                  style={{ width: 'auto', minWidth: 150, padding: '6px 10px', background: 'var(--surface)' }}
                  value={guideTargetDate}
                  onChange={(e) => setGuideTargetDate(e.target.value)}
                />
              </div>
              {(() => {
                const existingDay = strengthLogs.find((l) => l.workoutDate === guideTargetDate);
                if (!existingDay) return null;
                return (
                  <div style={{ fontSize: 12, color: 'var(--brand)', fontWeight: 600 }}>
                    ✓ {guideTargetDate} 已有重訓紀錄（{existingDay.exercises.length} 個動作），加入後會合併為同一筆！
                  </div>
                );
              })()}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => openAddWithSuggestion(detailExercise, guideTargetDate)}
              >
                加入訓練
              </button>
            </div>

            <div className="section-meta" style={{ textAlign: 'center', fontSize: 11 }}>
              動作動畫與圖解資料來源：GymVisual / fitness.xingshuwen.com（線上載入）
            </div>
          </div>
        </div>
      )}

      {/* Add Workout Sheet with Exercise Dropdown + Permanent Custom Exercise */}
      {showAddSheet && (
        <div className="sheet-backdrop" onClick={() => setShowAddSheet(false)}>
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <h3 className="sheet-title">{editingStrengthId ? '編輯重訓紀錄' : '記錄重訓'}</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setShowAddSheet(false);
                  setEditingStrengthId(null);
                }}
                aria-label="關閉"
              >
                <X size={17} />
              </button>
            </div>
            <RestTimerMiniBar timer={restTimer} />
            <form
              onSubmit={handleSubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="fit-date">日期</label>
                  <input
                    id="fit-date"
                    type="date"
                    className="input"
                    value={workoutDate}
                    onChange={(e) => setWorkoutDate(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="fit-min">時間（分鐘）</label>
                  <input
                    id="fit-min"
                    type="number"
                    className="input"
                    value={durationMin}
                    onChange={(e) => setDurationMin(e.target.value)}
                  />
                </div>
              </div>

              {(() => {
                const sameDay = strengthLogs.find(
                  (l) => l.workoutDate === workoutDate && l.id !== editingStrengthId
                );
                if (!sameDay) return null;
                return (
                  <div
                    style={{
                      background: 'var(--brand-soft)',
                      border: '1px solid color-mix(in srgb, var(--brand) 25%, transparent)',
                      borderRadius: 12,
                      padding: '8px 11px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ fontSize: 12, color: 'var(--brand)', fontWeight: 600 }}>
                      {workoutDate} 已有重訓紀錄（{sameDay.exercises.length} 個動作），儲存後將自動合併為同一筆
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ minHeight: 26, padding: '0 9px', fontSize: 11, background: 'var(--surface)' }}
                      onClick={() => loadExistingDayIntoDraft(sameDay)}
                    >
                      載入當天動作一起編輯
                    </button>
                  </div>
                );
              })()}

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="fit-title">標題（留空自動命名）</label>
                  <input
                    id="fit-title"
                    className="input"
                    placeholder="例如：胸＋手臂推日"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="fit-bw">體重 kg（選填）</label>
                  <input
                    id="fit-bw"
                    type="number"
                    step="0.1"
                    className="input"
                    placeholder="71.5"
                    value={bodyWeightKg}
                    onChange={(e) => setBodyWeightKg(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label>動作細項（先選部位，再選動作）</label>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={addExerciseRow}
                  >
                    + 加動作
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {exercises.map((ex, idx) => {
                    const rowOptions = getExercisesForArea(ex.area);
                    const hasSelected =
                      !ex.name || rowOptions.some((opt) => opt.name === ex.name);
                    return (
                      <div
                        key={idx}
                        style={{
                          background: 'var(--surface-elevated)',
                          border: '1px solid var(--border)',
                          borderRadius: 15,
                          padding: 12,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 9,
                        }}
                      >
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          <select
                            className="select"
                            aria-label={`第 ${idx + 1} 個動作部位`}
                            style={{ width: 84, flexShrink: 0, fontWeight: 600 }}
                            value={ex.area}
                            onChange={(e) =>
                              handleChangeRowArea(idx, e.target.value as FocusArea)
                            }
                          >
                            {ROW_AREAS.map((a) => (
                              <option key={a} value={a}>
                                {a}
                              </option>
                            ))}
                          </select>

                          <select
                            className="select"
                            aria-label={`第 ${idx + 1} 個動作名稱`}
                            style={{ flex: 1, minWidth: 0, fontWeight: 600 }}
                            value={ex.addingCustom ? ADD_CUSTOM_VALUE : ex.name}
                            onChange={(e) => handleSelectExercise(idx, e.target.value)}
                          >
                            {!hasSelected && (
                              <option value={ex.name}>{ex.name}</option>
                            )}
                            {rowOptions.map((opt) => (
                              <option key={opt.id} value={opt.name}>
                                {opt.name}
                                {opt.isCustom ? '（自訂）' : ''}
                              </option>
                            ))}
                            <option value={ADD_CUSTOM_VALUE}>
                              ＋ 找不到動作？新增自訂動作...
                            </option>
                          </select>

                          {exercises.length > 1 && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 34, height: 34, flexShrink: 0 }}
                              onClick={() => removeExerciseRow(idx)}
                              aria-label="移除動作"
                            >
                              <X size={15} />
                            </button>
                          )}
                        </div>

                      {ex.addingCustom && (
                        <div
                          style={{
                            display: 'flex',
                            gap: 6,
                            padding: 8,
                            borderRadius: 12,
                            background: 'var(--brand-soft)',
                          }}
                        >
                          <input
                            className="input"
                            style={{ flex: 1, padding: '7px 10px' }}
                            placeholder={`輸入「${ex.area}」新動作名稱（例：史密斯上斜臥推）`}
                            value={ex.customDraftName || ''}
                            onChange={(e) =>
                              updateExercise(idx, { customDraftName: e.target.value })
                            }
                            autoFocus
                          />
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() => confirmAddCustomExercise(idx)}
                          >
                            <Check size={14} /> 新增
                          </button>
                        </div>
                      )}

                      {/* Unit toggle + Barbell Mix Calc + Add Set bar */}
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 6,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div className="unit-toggle" role="group" aria-label="全部組單位">
                          <button
                            type="button"
                            className={`unit-opt ${ex.unit === 'kg' ? 'active' : ''}`}
                            onClick={() => setExerciseUnitAll(idx, 'kg')}
                          >
                            KG
                          </button>
                          <button
                            type="button"
                            className={`unit-opt ${ex.unit === 'lb' ? 'active' : ''}`}
                            onClick={() => setExerciseUnitAll(idx, 'lb')}
                          >
                            LB
                          </button>
                        </div>

                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <button
                            type="button"
                            className={`btn btn-sm ${ex.showCalc ? 'btn-primary' : 'btn-secondary'}`}
                            style={{ minHeight: 28, padding: '0 9px', fontSize: 12 }}
                            onClick={() => updateExercise(idx, { showCalc: !ex.showCalc })}
                          >
                            <Calculator size={12} /> 槓片換算
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            style={{ minHeight: 28, padding: '0 9px', fontSize: 12 }}
                            onClick={() => addSetRow(idx)}
                          >
                            <Plus size={12} /> 新增一組
                          </button>
                        </div>
                      </div>

                      {ex.showCalc && (
                        <BarbellMixCalculator
                          setCount={ex.setRows.length}
                          onApply={(targetIdx, w, u) => applyCalcToExercise(idx, targetIdx, w, u)}
                        />
                      )}

                      {/* Per-set rows (Set 1, Set 2, Set 3...) with individual KG/LB switch */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '48px 1fr 44px 0.72fr 26px',
                            gap: 5,
                            fontSize: 11,
                            color: 'var(--ink-muted)',
                            padding: '0 2px',
                          }}
                        >
                          <span>組別</span>
                          <span>重量</span>
                          <span style={{ textAlign: 'center' }}>單位</span>
                          <span>次數</span>
                          <span />
                        </div>

                        {ex.setRows.map((row, setIdx) => (
                          <div
                            key={setIdx}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '48px 1fr 44px 0.72fr 26px',
                              gap: 5,
                              alignItems: 'center',
                            }}
                          >
                            <span
                              style={{
                                fontSize: 11.5,
                                fontWeight: 700,
                                color: 'var(--brand)',
                                background: 'var(--brand-soft)',
                                borderRadius: 8,
                                textAlign: 'center',
                                padding: '6px 2px',
                              }}
                            >
                              第{setIdx + 1}組
                            </span>
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.5"
                              className="input"
                              style={{ padding: '7px 8px' }}
                              placeholder={row.unit === 'lb' ? '20' : '40'}
                              aria-label={`第 ${setIdx + 1} 組重量`}
                              value={row.weight}
                              onChange={(e) =>
                                updateSetRow(idx, setIdx, { weight: e.target.value })
                              }
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateSetRow(idx, setIdx, {
                                  unit: row.unit === 'kg' ? 'lb' : 'kg',
                                })
                              }
                              title="點擊切換該組 KG / LB"
                              style={{
                                height: 34,
                                borderRadius: 8,
                                border: '1px solid var(--border-strong)',
                                background: 'var(--surface)',
                                color: 'var(--brand)',
                                fontWeight: 700,
                                fontSize: 11.5,
                                padding: 0,
                              }}
                            >
                              {row.unit.toUpperCase()}
                            </button>
                            <input
                              type="number"
                              inputMode="numeric"
                              className="input"
                              style={{ padding: '7px 8px' }}
                              placeholder="10"
                              aria-label={`第 ${setIdx + 1} 組次數`}
                              value={row.reps}
                              onChange={(e) =>
                                updateSetRow(idx, setIdx, { reps: e.target.value })
                              }
                            />
                            {ex.setRows.length > 1 ? (
                              <button
                                type="button"
                                className="btn-ghost"
                                style={{
                                  border: 'none',
                                  padding: 2,
                                  color: 'var(--ink-faint)',
                                  display: 'grid',
                                  placeItems: 'center',
                                }}
                                onClick={() => removeSetRow(idx, setIdx)}
                                aria-label={`移除第 ${setIdx + 1} 組`}
                              >
                                <X size={14} />
                              </button>
                            ) : (
                              <span />
                            )}
                          </div>
                        ))}
                      </div>

                      {(() => {
                        let maxKg = 0;
                        let maxLabel = '';
                        let volKg = 0;
                        for (const r of ex.setRows) {
                          const w = Number(r.weight) || 0;
                          const kg = toKg(w, r.unit);
                          if (kg > maxKg) {
                            maxKg = kg;
                            maxLabel =
                              r.unit === 'lb' ? `${w} lb (≈${kg} kg)` : `${w} kg`;
                          }
                          volKg += kg * (Number(r.reps) || 0);
                        }
                        if (maxKg <= 0) return null;
                        return (
                          <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                            共 {ex.setRows.length} 組 · 最重 {maxLabel}
                            {volKg > 0 ? ` · 容量 ${Math.round(volKg).toLocaleString()} kg` : ''}
                          </div>
                        );
                      })()}
                    </div>
                    );
                  })}
                </div>
              </div>

              <div className="field">
                <label htmlFor="fit-notes">備註（選填）</label>
                <textarea
                  id="fit-notes"
                  className="textarea"
                  placeholder="今天狀態如何？"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                {editingStrengthId && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      onDeleteWorkout(editingStrengthId);
                      setShowAddSheet(false);
                      setEditingStrengthId(null);
                    }}
                  >
                    刪除
                  </button>
                )}
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                  {editingStrengthId ? '儲存變更' : '儲存紀錄'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Cardio Workout Sheet */}
      {showCardioSheet && (
        <div
          className="sheet-backdrop"
          onClick={() => {
            setShowCardioSheet(false);
            setEditingCardioId(null);
          }}
        >
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <h3 className="sheet-title">{editingCardioId ? '編輯有氧紀錄' : '記錄有氧運動'}</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setShowCardioSheet(false);
                  setEditingCardioId(null);
                }}
                aria-label="關閉"
              >
                <X size={17} />
              </button>
            </div>
            <form
              onSubmit={handleCardioSubmit}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div className="field">
                <label htmlFor="cardio-sport">運動項目</label>
                <select
                  id="cardio-sport"
                  className="select"
                  style={{ fontWeight: 600 }}
                  value={cardioAddingCustom ? ADD_CUSTOM_VALUE : cardioSport}
                  onChange={(e) => {
                    if (e.target.value === ADD_CUSTOM_VALUE) {
                      setCardioAddingCustom(true);
                      setCardioCustomSport('');
                      return;
                    }
                    setCardioSport(e.target.value);
                    setCardioAddingCustom(false);
                  }}
                >
                  {allCardioOptions.map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}
                      {customCardioTypes.includes(sp) ? '（自訂）' : ''}
                    </option>
                  ))}
                  <option value={ADD_CUSTOM_VALUE}>＋ 找不到項目？新增自訂有氧項目...</option>
                </select>
                {cardioAddingCustom && (
                  <div
                    style={{
                      display: 'flex',
                      gap: 6,
                      padding: 8,
                      marginTop: 6,
                      borderRadius: 12,
                      background: 'var(--brand-soft)',
                    }}
                  >
                    <input
                      className="input"
                      style={{ flex: 1, padding: '7px 10px' }}
                      placeholder="輸入新有氧項目（例：壁球、攀岩）"
                      value={cardioCustomSport}
                      onChange={(e) => setCardioCustomSport(e.target.value)}
                      autoFocus
                    />
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={confirmAddCustomCardio}
                    >
                      <Check size={14} /> 新增
                    </button>
                  </div>
                )}
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="cardio-date">日期</label>
                  <input
                    id="cardio-date"
                    type="date"
                    className="input"
                    value={cardioDate}
                    onChange={(e) => setCardioDate(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="cardio-min">時長（分鐘）</label>
                  <input
                    id="cardio-min"
                    type="number"
                    className="input"
                    value={cardioDuration}
                    onChange={(e) => setCardioDuration(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="cardio-dist">距離 km（選填）</label>
                  <input
                    id="cardio-dist"
                    type="number"
                    step="0.1"
                    className="input"
                    placeholder="例如：5.2"
                    value={cardioDistance}
                    onChange={(e) => setCardioDistance(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="cardio-cal">消耗熱量 kcal（選填）</label>
                  <input
                    id="cardio-cal"
                    type="number"
                    className="input"
                    placeholder="例如：340"
                    value={cardioCalories}
                    onChange={(e) => setCardioCalories(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="cardio-title">標題（留空自動命名）</label>
                  <input
                    id="cardio-title"
                    className="input"
                    placeholder="例如：河濱慢跑、羽球雙打"
                    value={cardioTitle}
                    onChange={(e) => setCardioTitle(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="cardio-bw">體重 kg（選填）</label>
                  <input
                    id="cardio-bw"
                    type="number"
                    step="0.1"
                    className="input"
                    placeholder="71.5"
                    value={cardioBw}
                    onChange={(e) => setCardioBw(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="cardio-notes">備註（選填）</label>
                <textarea
                  id="cardio-notes"
                  className="textarea"
                  placeholder="配速、路線、體感狀態..."
                  value={cardioNotes}
                  onChange={(e) => setCardioNotes(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                {editingCardioId && (
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => {
                      onDeleteWorkout(editingCardioId);
                      setShowCardioSheet(false);
                      setEditingCardioId(null);
                    }}
                  >
                    刪除
                  </button>
                )}
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                  {editingCardioId ? '儲存變更' : '儲存有氧紀錄'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
