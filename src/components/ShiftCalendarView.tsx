import { useMemo, useState } from 'react';
import {
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clipboard,
  Copy,
  Download,
  Edit3,
  Plus,
  Repeat,
  Scissors,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateLocal } from '../data/seedData';
import { getTaiwanHoliday } from '../data/taiwanHolidays';
import { generateId } from '../lib/storage';
import type { CalendarEvent, ShiftSchedule, ShiftType } from '../types/butler';

interface ShiftCalendarViewProps {
  schedule: ShiftSchedule;
  calendarEvents: CalendarEvent[];
  viewMonth: { year: number; month: number };
  onViewMonthChange: (next: { year: number; month: number }) => void;
  onUpdateSchedule: (next: ShiftSchedule, toastMsg?: string) => void;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

const COLOR_PRESETS: { bg: string; text: string; name: string }[] = [
  { bg: '#F59B6E', text: '#FFFFFF', name: '暖橘' },
  { bg: '#FDE68A', text: '#713F12', name: '鵝黃' },
  { bg: '#F48FB1', text: '#FFFFFF', name: '粉紅' },
  { bg: '#C8E6C9', text: '#14532D', name: '淺綠' },
  { bg: '#6ECAD4', text: '#083344', name: '湖水青' },
  { bg: '#5DBE7E', text: '#FFFFFF', name: '翠綠' },
  { bg: '#93C5FD', text: '#1E3A8A', name: '天藍' },
  { bg: '#A5B4FC', text: '#1E1B4B', name: '薰衣草' },
  { bg: '#C4B5FD', text: '#3B0764', name: '柔紫' },
  { bg: '#FCA5A5', text: '#7F1D1D', name: '珊瑚紅' },
  { bg: '#CBD5E1', text: '#1E293B', name: '霧灰' },
  { bg: '#334155', text: '#FFFFFF', name: '深夜藍' },
];

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDaysYmd(ymd: string, delta: number): string {
  const d = parseYmd(ymd);
  d.setDate(d.getDate() + delta);
  return formatDateLocal(d);
}

function listDatesBetween(startYmd: string, endYmd: string): string[] {
  const s = startYmd <= endYmd ? startYmd : endYmd;
  const e = startYmd <= endYmd ? endYmd : startYmd;
  const out: string[] = [];
  let cur = parseYmd(s);
  const end = parseYmd(e);
  let guard = 0;
  while (cur <= end && guard < 1500) {
    out.push(formatDateLocal(cur));
    cur.setDate(cur.getDate() + 1);
    guard += 1;
  }
  return out;
}

function formatSlash(ymd: string): string {
  return ymd.replaceAll('-', '/');
}

function buildIcsContent(
  dates: string[],
  assignments: Record<string, string>,
  typeMap: Map<string, ShiftType>
): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LifeButler//ShiftSchedule//ZH-TW',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');

  for (const ymd of dates) {
    const sid = assignments[ymd];
    if (!sid) continue;
    const st = typeMap.get(sid);
    if (!st) continue;
    const dtStart = ymd.replaceAll('-', '');
    const dtEnd = addDaysYmd(ymd, 1).replaceAll('-', '');
    const summary = st.timeRange ? `${st.name} (${st.timeRange})` : st.name;
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:lifebutler-shift-${dtStart}@lifebutler.app`);
    lines.push(`DTSTAMP:${stamp}`);
    lines.push(`DTSTART;VALUE=DATE:${dtStart}`);
    lines.push(`DTEND;VALUE=DATE:${dtEnd}`);
    lines.push(`SUMMARY:${summary}`);
    lines.push(`DESCRIPTION:生活管家班表：${st.label}（${st.name}）`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function ShiftCalendarView({
  schedule,
  calendarEvents,
  viewMonth,
  onViewMonthChange,
  onUpdateSchedule,
}: ShiftCalendarViewProps) {
  const todayStr = formatDateLocal(new Date());
  const [selectedDate, setSelectedDate] = useState(todayStr);

  // Shifter-style Edit Mode & Range Selection
  const [editMode, setEditMode] = useState(false);
  const [rangeStart, setRangeStart] = useState(todayStr);
  const [rangeEnd, setRangeEnd] = useState(todayStr);
  const [pickingEnd, setPickingEnd] = useState(false);

  // Modals
  const [showActionModal, setShowActionModal] = useState(false);
  const [showCustomRepeat, setShowCustomRepeat] = useState(false);
  const [repeatFrom, setRepeatFrom] = useState('');
  const [repeatTo, setRepeatTo] = useState('');

  // Clipboard for Cut / Copy / Paste
  const [clipboard, setClipboard] = useState<(string | null)[]>([]);

  // Shift Types Manager Modal
  const [showManager, setShowManager] = useState(false);
  const [editingTypeId, setEditingTypeId] = useState<string | null>(null);
  const [typeLabel, setTypeLabel] = useState('');
  const [typeName, setTypeName] = useState('');
  const [typeTime, setTypeTime] = useState('');
  const [typeColorIdx, setTypeColorIdx] = useState(0);
  const [typeIsOff, setTypeIsOff] = useState(false);

  const typeMap = useMemo(() => {
    const m = new Map<string, ShiftType>();
    for (const st of schedule.shiftTypes) m.set(st.id, st);
    return m;
  }, [schedule.shiftTypes]);

  const normalizedRange = useMemo(() => {
    const start = rangeStart <= rangeEnd ? rangeStart : rangeEnd;
    const end = rangeStart <= rangeEnd ? rangeEnd : rangeStart;
    const dates = listDatesBetween(start, end);
    return { start, end, dates };
  }, [rangeStart, rangeEnd]);

  const selectedDateSet = useMemo(() => {
    return new Set(normalizedRange.dates);
  }, [normalizedRange.dates]);

  // Build 42-day grid
  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewMonth.year, viewMonth.month, 1);
    const startOffset = firstOfMonth.getDay();
    const gridStart = new Date(viewMonth.year, viewMonth.month, 1 - startOffset);
    const cells: { dateStr: string; day: number; outside: boolean }[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setDate(gridStart.getDate() + i);
      cells.push({
        dateStr: formatDateLocal(d),
        day: d.getDate(),
        outside: d.getMonth() !== viewMonth.month,
      });
    }
    return cells;
  }, [viewMonth]);

  // Monthly statistics
  const monthPrefix = `${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, '0')}`;
  const monthStats = useMemo(() => {
    const counts = new Map<string, number>();
    let total = 0;
    let offDays = 0;
    for (const [ymd, sid] of Object.entries(schedule.assignments)) {
      if (!ymd.startsWith(monthPrefix)) continue;
      const st = typeMap.get(sid);
      if (!st) continue;
      counts.set(sid, (counts.get(sid) || 0) + 1);
      total += 1;
      if (st.isOff) offDays += 1;
    }
    return {
      total,
      workDays: total - offDays,
      offDays,
      breakdown: schedule.shiftTypes
        .map((st) => ({ st, count: counts.get(st.id) || 0 }))
        .filter((item) => item.count > 0),
    };
  }, [schedule.assignments, schedule.shiftTypes, monthPrefix, typeMap]);

  const selectedShift = typeMap.get(schedule.assignments[selectedDate] || '');
  const selectedDayEvents = useMemo(
    () => calendarEvents.filter((e) => e.eventDate === selectedDate),
    [calendarEvents, selectedDate]
  );

  function shiftMonth(delta: number) {
    const d = new Date(viewMonth.year, viewMonth.month + delta, 1);
    onViewMonthChange({ year: d.getFullYear(), month: d.getMonth() });
  }

  function enterEditMode(initialDate?: string) {
    const target = initialDate || selectedDate || todayStr;
    setEditMode(true);
    setRangeStart(target);
    setRangeEnd(target);
    setPickingEnd(true);
  }

  function exitEditMode() {
    setEditMode(false);
    setPickingEnd(false);
    setShowActionModal(false);
    setShowCustomRepeat(false);
  }

  function handleCellClick(dateStr: string) {
    setSelectedDate(dateStr);
    if (!editMode) return;

    if (!pickingEnd) {
      setRangeStart(dateStr);
      setRangeEnd(dateStr);
      setPickingEnd(true);
    } else {
      setRangeEnd(dateStr);
      setPickingEnd(false);
    }
  }

  function applyShiftToRange(shiftId: string, autoAdvanceSingle = false) {
    const nextAssign = { ...schedule.assignments };
    for (const d of normalizedRange.dates) {
      nextAssign[d] = shiftId;
    }
    const st = typeMap.get(shiftId);
    onUpdateSchedule(
      { ...schedule, assignments: nextAssign, updatedAt: new Date().toISOString() },
      normalizedRange.dates.length > 1
        ? `已套用「${st?.label || ''}」到 ${normalizedRange.dates.length} 天`
        : undefined
    );

    if (autoAdvanceSingle && normalizedRange.dates.length === 1) {
      const nextDay = addDaysYmd(normalizedRange.start, 1);
      setRangeStart(nextDay);
      setRangeEnd(nextDay);
      setSelectedDate(nextDay);
      setPickingEnd(true);
      const [yy, mm] = nextDay.split('-').map(Number);
      if (yy && mm && (yy !== viewMonth.year || mm - 1 !== viewMonth.month)) {
        onViewMonthChange({ year: yy, month: mm - 1 });
      }
    }
  }

  function repeatSelectionTimes(times: number) {
    const pattern = normalizedRange.dates.map((d) => schedule.assignments[d] || null);
    if (pattern.every((p) => p === null)) {
      onUpdateSchedule(schedule, '所選區段目前沒有班別，請先填入一個循環再重複');
      return;
    }
    const nextAssign = { ...schedule.assignments };
    let cursor = addDaysYmd(normalizedRange.end, 1);
    let totalFilled = 0;

    for (let t = 0; t < times; t++) {
      for (const sid of pattern) {
        if (sid) {
          nextAssign[cursor] = sid;
          totalFilled += 1;
        } else {
          delete nextAssign[cursor];
        }
        cursor = addDaysYmd(cursor, 1);
      }
    }

    onUpdateSchedule(
      { ...schedule, assignments: nextAssign, updatedAt: new Date().toISOString() },
      `已將 ${pattern.length} 天班表循環重複 ${times} 次（共 ${totalFilled} 天）`
    );
    setShowActionModal(false);
  }

  function openCustomRepeatPanel() {
    const nextDay = addDaysYmd(normalizedRange.end, 1);
    const sixMonthsLater = parseYmd(nextDay);
    sixMonthsLater.setMonth(sixMonthsLater.getMonth() + 6);
    setRepeatFrom(nextDay);
    setRepeatTo(formatDateLocal(sixMonthsLater));
    setShowCustomRepeat(true);
  }

  function applyCustomRepeat() {
    if (!repeatFrom || !repeatTo || repeatTo < repeatFrom) return;
    const pattern = normalizedRange.dates.map((d) => schedule.assignments[d] || null);
    if (pattern.every((p) => p === null)) {
      onUpdateSchedule(schedule, '所選區段目前沒有班別，請先填入一個循環再重複');
      return;
    }
    const targetDates = listDatesBetween(repeatFrom, repeatTo);
    const nextAssign = { ...schedule.assignments };
    let filled = 0;
    targetDates.forEach((d, idx) => {
      const sid = pattern[idx % pattern.length];
      if (sid) {
        nextAssign[d] = sid;
        filled += 1;
      } else {
        delete nextAssign[d];
      }
    });
    onUpdateSchedule(
      { ...schedule, assignments: nextAssign, updatedAt: new Date().toISOString() },
      `已將 ${pattern.length} 天循環套用至 ${formatSlash(repeatTo)}（共 ${filled} 天）`
    );
    setShowCustomRepeat(false);
    setShowActionModal(false);
  }

  function handleCopy() {
    const pattern = normalizedRange.dates.map((d) => schedule.assignments[d] || null);
    setClipboard(pattern);
    onUpdateSchedule(schedule, `已複製 ${pattern.length} 天班表`);
  }

  function handleCut() {
    const pattern = normalizedRange.dates.map((d) => schedule.assignments[d] || null);
    setClipboard(pattern);
    const nextAssign = { ...schedule.assignments };
    for (const d of normalizedRange.dates) delete nextAssign[d];
    onUpdateSchedule(
      { ...schedule, assignments: nextAssign, updatedAt: new Date().toISOString() },
      `已剪下 ${pattern.length} 天班表`
    );
  }

  function handlePaste() {
    if (clipboard.length === 0) {
      onUpdateSchedule(schedule, '剪貼簿是空的，請先「複製」或「剪下」一段班表');
      return;
    }
    const nextAssign = { ...schedule.assignments };
    let cursor = normalizedRange.start;
    for (const sid of clipboard) {
      if (sid) nextAssign[cursor] = sid;
      else delete nextAssign[cursor];
      cursor = addDaysYmd(cursor, 1);
    }
    onUpdateSchedule(
      { ...schedule, assignments: nextAssign, updatedAt: new Date().toISOString() },
      `已從 ${formatSlash(normalizedRange.start)} 貼上 ${clipboard.length} 天班表`
    );
    setShowActionModal(false);
  }

  function handleDeleteRange() {
    const nextAssign = { ...schedule.assignments };
    for (const d of normalizedRange.dates) delete nextAssign[d];
    onUpdateSchedule(
      { ...schedule, assignments: nextAssign, updatedAt: new Date().toISOString() },
      `已清除 ${normalizedRange.dates.length} 天班表`
    );
    setShowActionModal(false);
  }

  function handleExportGoogleIcs() {
    let targetDates = normalizedRange.dates;
    if (targetDates.length <= 1) {
      // Export whole current month if only 1 day selected
      const first = new Date(viewMonth.year, viewMonth.month, 1);
      const last = new Date(viewMonth.year, viewMonth.month + 1, 0);
      targetDates = listDatesBetween(formatDateLocal(first), formatDateLocal(last));
    }
    const hasAny = targetDates.some((d) => Boolean(schedule.assignments[d]));
    if (!hasAny) {
      onUpdateSchedule(schedule, '此範圍內沒有班表可匯出');
      return;
    }
    const ics = buildIcsContent(targetDates, schedule.assignments, typeMap);
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `lifebutler-shifts-${monthPrefix}.ics`;
    a.click();
    URL.revokeObjectURL(url);
    onUpdateSchedule(schedule, '已匯出 .ics 班表檔，可直接匯入 Google 日曆或手機日曆');
  }

  // Shift Types Manager CRUD
  function resetTypeForm() {
    setEditingTypeId(null);
    setTypeLabel('');
    setTypeName('');
    setTypeTime('');
    setTypeColorIdx(0);
    setTypeIsOff(false);
  }

  function startEditType(st: ShiftType) {
    setEditingTypeId(st.id);
    setTypeLabel(st.label);
    setTypeName(st.name);
    setTypeTime(st.timeRange || '');
    const idx = COLOR_PRESETS.findIndex((c) => c.bg.toLowerCase() === st.color.toLowerCase());
    setTypeColorIdx(idx >= 0 ? idx : 0);
    setTypeIsOff(Boolean(st.isOff));
  }

  function handleSaveShiftType(e: React.FormEvent) {
    e.preventDefault();
    const label = typeLabel.trim();
    if (!label) return;
    const preset = COLOR_PRESETS[typeColorIdx] || COLOR_PRESETS[0];
    const nextType: ShiftType = {
      id: editingTypeId || generateId('shift'),
      label,
      name: typeName.trim() || label,
      color: preset.bg,
      textColor: preset.text,
      timeRange: typeTime.trim() || undefined,
      isOff: typeIsOff,
    };
    const nextTypes = editingTypeId
      ? schedule.shiftTypes.map((t) => (t.id === editingTypeId ? nextType : t))
      : [...schedule.shiftTypes, nextType];
    onUpdateSchedule(
      { ...schedule, shiftTypes: nextTypes, updatedAt: new Date().toISOString() },
      editingTypeId ? `已更新班別「${nextType.label}」` : `已新增班別「${nextType.label}」`
    );
    resetTypeForm();
  }

  function handleDeleteShiftType(id: string) {
    if (schedule.shiftTypes.length <= 1) return;
    const nextTypes = schedule.shiftTypes.filter((t) => t.id !== id);
    const nextAssign = { ...schedule.assignments };
    for (const [k, v] of Object.entries(nextAssign)) {
      if (v === id) delete nextAssign[k];
    }
    onUpdateSchedule(
      {
        ...schedule,
        shiftTypes: nextTypes,
        assignments: nextAssign,
        updatedAt: new Date().toISOString(),
      },
      '已刪除該班別'
    );
    if (editingTypeId === id) resetTypeForm();
  }

  return (
    <>
      <section className="card" aria-label="班表月曆">
        {/* Top toolbar */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            marginBottom: 12,
          }}
        >
          <button
            type="button"
            className={`btn btn-sm ${editMode ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => (editMode ? exitEditMode() : enterEditMode())}
          >
            <Edit3 size={14} />
            {editMode ? '退出排班模式' : '排班／循環設定'}
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              resetTypeForm();
              setShowManager(true);
            }}
          >
            <SlidersHorizontal size={14} /> 管理班別（{schedule.shiftTypes.length}）
          </button>
        </div>

        {/* Month Navigation */}
        <div className="cal-nav">
          <button
            type="button"
            className="icon-btn"
            onClick={() => shiftMonth(-1)}
            aria-label="上個月"
          >
            <ChevronLeft size={18} />
          </button>
          <div style={{ textAlign: 'center' }}>
            <div className="cal-month-title">
              {viewMonth.year} 年 {viewMonth.month + 1} 月
            </div>
            <button
              type="button"
              className="btn-ghost btn-sm"
              style={{ border: 'none', padding: '0 6px', minHeight: 22 }}
              onClick={() => {
                const now = new Date();
                onViewMonthChange({ year: now.getFullYear(), month: now.getMonth() });
                setSelectedDate(todayStr);
              }}
            >
              回到今天
            </button>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => shiftMonth(1)}
            aria-label="下個月"
          >
            <ChevronRight size={18} />
          </button>
        </div>

        {editMode && (
          <div
            style={{
              background: 'var(--brand-soft)',
              color: 'var(--brand)',
              fontSize: 12,
              fontWeight: 600,
              padding: '7px 10px',
              borderRadius: 10,
              marginBottom: 10,
              lineHeight: 1.5,
            }}
          >
            {pickingEnd
              ? `已選起點 ${formatSlash(rangeStart)}：直接點下方班別快速填入（會自動跳下一天），或再點另一天框選「循環區段」。`
              : `已框選 ${formatSlash(normalizedRange.start)} ～ ${formatSlash(normalizedRange.end)}（共 ${normalizedRange.dates.length} 天）→ 點下方「循環／複製貼上」`}
          </div>
        )}

        <div className="cal-weekdays">
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>

        {/* Shifter-style Color-Block Grid */}
        <div className="shift-grid">
          {calendarCells.map((cell) => {
            const sid = schedule.assignments[cell.dateStr];
            const st = sid ? typeMap.get(sid) : undefined;
            const holiday = getTaiwanHoliday(cell.dateStr);
            const isToday = cell.dateStr === todayStr;
            const inRange = editMode && selectedDateSet.has(cell.dateStr);
            const isActiveSingle = !editMode && cell.dateStr === selectedDate;
            return (
              <button
                key={cell.dateStr}
                type="button"
                className={`shift-cell ${cell.outside ? 'outside' : ''} ${
                  isToday ? 'today' : ''
                } ${inRange ? 'in-range' : ''} ${isActiveSingle ? 'selected' : ''}`}
                style={
                  st
                    ? {
                        background: st.color,
                        color: st.textColor || '#111827',
                      }
                    : undefined
                }
                title={holiday ? `${cell.dateStr} ${holiday.name}` : cell.dateStr}
                onClick={() => handleCellClick(cell.dateStr)}
              >
                {holiday && (
                  <span
                    className={`shift-holiday-tag ${holiday.isMakeup ? 'makeup' : ''}`}
                    aria-label={holiday.name}
                  >
                    {holiday.short}
                  </span>
                )}
                <span className="shift-day-num">{cell.day}</span>
                <span className="shift-label">{st ? st.label : ''}</span>
              </button>
            );
          })}
        </div>

        {/* Edit Mode Quick Palette + Action Drawer Trigger */}
        {editMode && (
          <div
            style={{
              marginTop: 12,
              paddingTop: 12,
              borderTop: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-muted)' }}>
              快速設定值班（{formatSlash(normalizedRange.start)}
              {normalizedRange.dates.length > 1
                ? ` ～ ${formatSlash(normalizedRange.end)}`
                : ''}
              ）
            </div>
            <div className="shift-chip-grid">
              {schedule.shiftTypes.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className="shift-pill-btn"
                  style={{ background: st.color, color: st.textColor || '#111827' }}
                  onClick={() => applyShiftToRange(st.id, true)}
                >
                  {st.label}
                </button>
              ))}
              <button
                type="button"
                className="shift-pill-btn"
                style={{
                  background: 'var(--surface-subtle)',
                  color: 'var(--ink-muted)',
                  border: '1px dashed var(--border-strong)',
                }}
                onClick={handleDeleteRange}
              >
                清除
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1 }}
                onClick={() => {
                  setShowCustomRepeat(false);
                  setShowActionModal(true);
                }}
              >
                <Repeat size={15} /> 重複循環 / 複製貼上（{normalizedRange.dates.length} 天）
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Normal View: Selected Day Shift Card */}
      {!editMode && (
        <section className="card">
          <div className="section-header" style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <h2 className="section-title">{selectedDate} 班別</h2>
              {(() => {
                const h = getTaiwanHoliday(selectedDate);
                if (!h) return null;
                return (
                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '2px 7px',
                      borderRadius: 999,
                      background: '#FFE4E6',
                      color: '#E11D48',
                    }}
                  >
                    國定假日：{h.name}
                  </span>
                );
              })()}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => enterEditMode(selectedDate)}
            >
              <Edit3 size={13} /> 編輯這天／排循環
            </button>
          </div>

          {selectedShift ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: '10px 12px',
                borderRadius: 14,
                background: 'var(--surface-subtle)',
              }}
            >
              <span
                style={{
                  minWidth: 44,
                  height: 44,
                  padding: '0 10px',
                  borderRadius: 12,
                  background: selectedShift.color,
                  color: selectedShift.textColor || '#111827',
                  fontWeight: 800,
                  fontSize: 16,
                  display: 'grid',
                  placeItems: 'center',
                  flexShrink: 0,
                }}
              >
                {selectedShift.label}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{selectedShift.name}</div>
                <div style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  {selectedShift.timeRange
                    ? `上班時段：${selectedShift.timeRange}`
                    : selectedShift.isOff
                      ? '休假日'
                      : '未設定時段'}
                </div>
              </div>
            </div>
          ) : (
            <div className="empty-state" style={{ padding: '14px 12px' }}>
              這一天尚未排班，點右上角「排班／循環設定」即可快速排滿整年班表
            </div>
          )}

          {selectedDayEvents.length > 0 && (
            <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-muted)' }}>
                當天生活行程
              </div>
              {selectedDayEvents.map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    fontSize: 13,
                    padding: '6px 10px',
                    borderRadius: 10,
                    background: 'var(--cal-soft)',
                    color: 'var(--cal-accent)',
                    fontWeight: 600,
                  }}
                >
                  {ev.startTime ? `${ev.startTime} · ` : ''}
                  {ev.title}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Monthly Summary Card (like Shifter 總結) */}
      <section className="card">
        <div className="section-header" style={{ marginBottom: 10 }}>
          <h2 className="section-title">
            {viewMonth.month + 1} 月班表總結
          </h2>
          <span className="section-meta">
            上班 {monthStats.workDays} 天 · 休假 {monthStats.offDays} 天
          </span>
        </div>
        {monthStats.breakdown.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
            本月尚未排班。點上方「排班／循環設定」填好一個循環，再用「重複 10～40 次」就能一鍵排滿整年！
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {monthStats.breakdown.map(({ st, count }) => (
              <div
                key={st.id}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '6px 11px',
                  borderRadius: 999,
                  background: 'var(--surface-subtle)',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                <span
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: 4,
                    background: st.color,
                  }}
                />
                <span>{st.name}</span>
                <span style={{ color: 'var(--ink-muted)' }}>{count} 天</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Shifter-style Action Modal */}
      {showActionModal && (
        <div className="sheet-backdrop" onClick={() => setShowActionModal(false)}>
          <div
            className="sheet-panel"
            style={{ padding: 0, overflow: 'hidden', gap: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Accent Header with 從 / 至 */}
            <div
              style={{
                background: 'var(--brand-grad)',
                color: '#FFFFFF',
                padding: '14px 16px 16px',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 10,
                }}
              >
                <span style={{ fontWeight: 700, fontSize: 15 }}>
                  排班操作（已選 {normalizedRange.dates.length} 天）
                </span>
                <button
                  type="button"
                  onClick={() => setShowActionModal(false)}
                  aria-label="關閉"
                  style={{
                    background: 'rgba(255,255,255,0.2)',
                    border: 'none',
                    color: '#fff',
                    width: 30,
                    height: 30,
                    borderRadius: 999,
                    display: 'grid',
                    placeItems: 'center',
                  }}
                >
                  <X size={16} />
                </button>
              </div>

              <div className="grid-2" style={{ gap: 10 }}>
                <div>
                  <div style={{ fontSize: 11, textAlign: 'center', opacity: 0.9, marginBottom: 4 }}>
                    從
                  </div>
                  <input
                    type="date"
                    value={normalizedRange.start}
                    onChange={(e) => {
                      setRangeStart(e.target.value);
                      if (e.target.value > rangeEnd) setRangeEnd(e.target.value);
                    }}
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: 999,
                      border: '1.5px solid rgba(255,255,255,0.55)',
                      background: 'rgba(255,255,255,0.18)',
                      color: '#FFFFFF',
                      fontWeight: 700,
                      fontSize: 13,
                      textAlign: 'center',
                    }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 11, textAlign: 'center', opacity: 0.9, marginBottom: 4 }}>
                    至
                  </div>
                  <input
                    type="date"
                    value={normalizedRange.end}
                    onChange={(e) => {
                      setRangeEnd(e.target.value);
                      if (e.target.value < rangeStart) setRangeStart(e.target.value);
                    }}
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: 999,
                      border: '1.5px solid rgba(255,255,255,0.55)',
                      background: 'rgba(255,255,255,0.18)',
                      color: '#FFFFFF',
                      fontWeight: 700,
                      fontSize: 13,
                      textAlign: 'center',
                    }}
                  />
                </div>
              </div>
            </div>

            {/* Body */}
            <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* 設定值班 */}
              <div>
                <div
                  style={{
                    textAlign: 'center',
                    fontSize: 13,
                    fontWeight: 700,
                    color: 'var(--ink-muted)',
                    marginBottom: 8,
                  }}
                >
                  設定值班（套用到所選區段）
                </div>
                <div className="shift-chip-grid">
                  {schedule.shiftTypes.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      className="shift-pill-btn"
                      style={{ background: st.color, color: st.textColor || '#111827' }}
                      onClick={() => applyShiftToRange(st.id, false)}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 重複所選區段 */}
              <div
                style={{
                  background: 'var(--surface-subtle)',
                  borderRadius: 16,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div
                  style={{
                    textAlign: 'center',
                    fontSize: 13,
                    fontWeight: 700,
                    color: 'var(--ink)',
                  }}
                >
                  重複所選區段（循環排班）
                </div>
                <div
                  style={{
                    fontSize: 11,
                    color: 'var(--ink-muted)',
                    textAlign: 'center',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  區段內容（{normalizedRange.dates.length} 天）：
                  {normalizedRange.dates
                    .slice(0, 10)
                    .map((d) => typeMap.get(schedule.assignments[d] || '')?.label || '空')
                    .join(' → ')}
                  {normalizedRange.dates.length > 10 ? ' …' : ''}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                  {[10, 20, 30, 40].map((times) => (
                    <button
                      key={times}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{ borderRadius: 999, background: 'var(--surface)' }}
                      onClick={() => repeatSelectionTimes(times)}
                    >
                      {times}次
                    </button>
                  ))}
                </div>

                {!showCustomRepeat ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ width: '100%', borderRadius: 999, background: 'var(--surface)' }}
                    onClick={openCustomRepeatPanel}
                  >
                    從... 至...（自訂結束日期）
                  </button>
                ) : (
                  <div
                    style={{
                      background: 'var(--surface)',
                      borderRadius: 12,
                      padding: 10,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      border: '1px solid var(--border-strong)',
                    }}
                  >
                    <div className="grid-2">
                      <div className="field">
                        <label htmlFor="rep-from">從日期開始循環</label>
                        <input
                          id="rep-from"
                          type="date"
                          className="input"
                          value={repeatFrom}
                          onChange={(e) => setRepeatFrom(e.target.value)}
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="rep-to">循環到日期</label>
                        <input
                          id="rep-to"
                          type="date"
                          className="input"
                          value={repeatTo}
                          onChange={(e) => setRepeatTo(e.target.value)}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setShowCustomRepeat(false)}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        style={{ flex: 1 }}
                        onClick={applyCustomRepeat}
                      >
                        套用循環排班
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 編輯：剪下 / 複製 / 貼上 / 刪除 */}
              <div
                style={{
                  background: 'var(--surface-subtle)',
                  borderRadius: 16,
                  padding: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div
                  style={{
                    textAlign: 'center',
                    fontSize: 13,
                    fontWeight: 700,
                    color: 'var(--ink)',
                  }}
                >
                  編輯
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ borderRadius: 999, background: 'var(--surface)' }}
                    onClick={handleCut}
                  >
                    <Scissors size={13} /> 剪下
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ borderRadius: 999, background: 'var(--surface)' }}
                    onClick={handleCopy}
                  >
                    <Copy size={13} /> 複製
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ borderRadius: 999, background: 'var(--surface)' }}
                    onClick={handlePaste}
                  >
                    <Clipboard size={13} /> 貼上{clipboard.length ? `(${clipboard.length})` : ''}
                  </button>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{
                    width: '100%',
                    borderRadius: 999,
                    background: 'var(--surface)',
                    color: 'var(--danger)',
                  }}
                  onClick={handleDeleteRange}
                >
                  <Trash2 size={13} /> 刪除所選區段班表
                </button>
              </div>

              {/* 匯出到 Google 日曆 (.ics) */}
              <button
                type="button"
                onClick={handleExportGoogleIcs}
                style={{
                  width: '100%',
                  minHeight: 44,
                  borderRadius: 999,
                  border: 'none',
                  background: '#0D9488',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  fontSize: 14,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  cursor: 'pointer',
                }}
              >
                <Download size={16} /> 匯出至 Google / 手機日曆（.ics）
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Shift Types Manager Modal */}
      {showManager && (
        <div className="sheet-backdrop" onClick={() => setShowManager(false)}>
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <h3 className="sheet-title">管理班別（自訂名稱與顏色）</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowManager(false)}
                aria-label="關閉"
              >
                <X size={18} />
              </button>
            </div>

            {/* Existing shift types list */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {schedule.shiftTypes.map((st) => (
                <div
                  key={st.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: 12,
                    background: 'var(--surface-subtle)',
                  }}
                >
                  <span
                    style={{
                      minWidth: 38,
                      height: 32,
                      padding: '0 8px',
                      borderRadius: 8,
                      background: st.color,
                      color: st.textColor || '#111827',
                      fontWeight: 700,
                      fontSize: 13,
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    {st.label}
                  </span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13 }}>
                      {st.name}
                      {st.isOff ? '（休假）' : ''}
                    </div>
                    {st.timeRange && (
                      <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{st.timeRange}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }}
                    onClick={() => startEditType(st)}
                  >
                    編輯
                  </button>
                  {schedule.shiftTypes.length > 1 && (
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ border: 'none', padding: 6, color: 'var(--danger)' }}
                      onClick={() => handleDeleteShiftType(st.id)}
                      aria-label={`刪除 ${st.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Add / Edit Shift Type Form */}
            <form
              onSubmit={handleSaveShiftType}
              style={{
                borderTop: '1px solid var(--border)',
                paddingTop: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                <CalendarPlus size={15} style={{ color: 'var(--brand)' }} />
                {editingTypeId ? '編輯班別' : '新增自訂班別'}
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="st-label">格子簡稱（1~4字）</label>
                  <input
                    id="st-label"
                    className="input"
                    maxLength={4}
                    placeholder="例如：大夜、A班、特休"
                    value={typeLabel}
                    onChange={(e) => setTypeLabel(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="st-name">完整名稱</label>
                  <input
                    id="st-name"
                    className="input"
                    placeholder="例如：大夜班"
                    value={typeName}
                    onChange={(e) => setTypeName(e.target.value)}
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="st-time">上班時段（選填）</label>
                <input
                  id="st-time"
                  className="input"
                  placeholder="例如：23:00-07:00"
                  value={typeTime}
                  onChange={(e) => setTypeTime(e.target.value)}
                />
              </div>

              <div className="field">
                <label>格子顏色</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {COLOR_PRESETS.map((c, idx) => (
                    <button
                      key={c.bg}
                      type="button"
                      onClick={() => setTypeColorIdx(idx)}
                      title={c.name}
                      style={{
                        width: 30,
                        height: 30,
                        borderRadius: 9,
                        background: c.bg,
                        border:
                          typeColorIdx === idx
                            ? '2.5px solid var(--ink)'
                            : '1.5px solid rgba(0,0,0,0.08)',
                        cursor: 'pointer',
                      }}
                    />
                  ))}
                </div>
              </div>

              <label
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={typeIsOff}
                  onChange={(e) => setTypeIsOff(e.target.checked)}
                  style={{ width: 16, height: 16, accentColor: 'var(--brand)' }}
                />
                <span>此班別屬於休假／國假（統計月休天數用）</span>
              </label>

              <div style={{ display: 'flex', gap: 8 }}>
                {editingTypeId && (
                  <button type="button" className="btn btn-secondary" onClick={resetTypeForm}>
                    取消編輯
                  </button>
                )}
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>
                  <Plus size={15} /> {editingTypeId ? '儲存班別變更' : '新增班別'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
