import { useMemo, useState } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Circle,
  Clock,
  Dumbbell,
  MapPin,
  Plus,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import { formatDateLocal } from '../data/seedData';
import { getTaiwanHoliday } from '../data/taiwanHolidays';
import { formatRelativeDays } from '../lib/aiSearch';
import { normalizeShiftSchedule } from '../lib/storage';
import type {
  ButlerData,
  CalendarCategory,
  CalendarEvent,
  ShiftSchedule,
} from '../types/butler';
import { ShiftCalendarView } from './ShiftCalendarView';

interface CalendarViewProps {
  data: ButlerData;
  highlightId: string | null;
  onAddEvent: (event: Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onToggleEvent: (id: string) => void;
  onDeleteEvent: (id: string) => void;
  onUpdateShiftSchedule: (next: ShiftSchedule, toastMsg?: string) => void;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const CATEGORIES: CalendarCategory[] = ['個人', '工作', '保養提醒', '健康', '聚會'];

export function CalendarView({
  data,
  highlightId,
  onAddEvent,
  onToggleEvent,
  onDeleteEvent,
  onUpdateShiftSchedule,
}: CalendarViewProps) {
  const todayStr = formatDateLocal(new Date());
  const [calMode, setCalMode] = useState<'life' | 'shift'>('life');
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [showAddSheet, setShowAddSheet] = useState(false);

  const shiftSchedule = useMemo(
    () => normalizeShiftSchedule(data.shiftSchedule),
    [data.shiftSchedule]
  );

  const shiftTypeMap = useMemo(() => {
    const m = new Map<string, { label: string; name: string; color: string; textColor?: string; timeRange?: string }>();
    for (const st of shiftSchedule.shiftTypes) m.set(st.id, st);
    return m;
  }, [shiftSchedule.shiftTypes]);

  const selectedDayShift = shiftTypeMap.get(shiftSchedule.assignments[selectedDate] || '');

  // Add Event form state
  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState(todayStr);
  const [startTime, setStartTime] = useState('19:00');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState<CalendarCategory>('個人');
  const [notes, setNotes] = useState('');

  // Index records by YYYY-MM-DD for markers & workout badges
  const dateMarkers = useMemo(() => {
    const map = new Map<
      string,
      { cal: boolean; daily: boolean; fitAreas: string[]; fitCount: number }
    >();
    const touch = (date: string) => {
      let entry = map.get(date);
      if (!entry) {
        entry = { cal: false, daily: false, fitAreas: [], fitCount: 0 };
        map.set(date, entry);
      }
      return entry;
    };
    for (const e of data.calendarEvents) touch(e.eventDate).cal = true;
    for (const d of data.dailyLogs) touch(d.logDate).daily = true;
    for (const f of data.fitnessLogs) {
      const entry = touch(f.workoutDate);
      entry.fitCount += 1;
      if (f.focusArea && !entry.fitAreas.includes(f.focusArea)) {
        entry.fitAreas.push(f.focusArea);
      }
    }
    return map;
  }, [data]);

  // Monthly workout summary for the currently viewed month
  const monthPrefix = `${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, '0')}`;
  const monthWorkoutStats = useMemo(() => {
    const monthLogs = data.fitnessLogs.filter((f) => f.workoutDate.startsWith(monthPrefix));
    const uniqueDays = new Set(monthLogs.map((f) => f.workoutDate)).size;
    const totalMinutes = monthLogs.reduce((sum, f) => sum + (f.durationMin || 0), 0);
    const areaCounts = new Map<string, number>();
    for (const log of monthLogs) {
      const area = log.focusArea || '全身';
      areaCounts.set(area, (areaCounts.get(area) || 0) + 1);
    }
    const topAreas = [...areaCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    return {
      sessions: monthLogs.length,
      days: uniqueDays,
      totalMinutes,
      topAreas,
    };
  }, [data.fitnessLogs, monthPrefix]);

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

  const selectedEvents = useMemo(
    () =>
      data.calendarEvents
        .filter((e) => e.eventDate === selectedDate)
        .sort((a, b) => (a.startTime || '99:99').localeCompare(b.startTime || '99:99')),
    [data.calendarEvents, selectedDate]
  );

  const selectedDailies = useMemo(
    () => data.dailyLogs.filter((d) => d.logDate === selectedDate),
    [data.dailyLogs, selectedDate]
  );

  const selectedWorkouts = useMemo(
    () => data.fitnessLogs.filter((f) => f.workoutDate === selectedDate),
    [data.fitnessLogs, selectedDate]
  );

  const upcomingEvents = useMemo(
    () =>
      data.calendarEvents
        .filter((e) => !e.completed && e.eventDate >= todayStr)
        .sort((a, b) => a.eventDate.localeCompare(b.eventDate))
        .slice(0, 5),
    [data.calendarEvents, todayStr]
  );

  function shiftMonth(delta: number) {
    setViewMonth((prev) => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  }

  function openAddForSelected() {
    setEventDate(selectedDate);
    setTitle('');
    setLocation('');
    setNotes('');
    setShowAddSheet(true);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    onAddEvent({
      title: title.trim(),
      eventDate,
      startTime: startTime || undefined,
      location: location.trim() || undefined,
      category,
      notes: notes.trim() || undefined,
      completed: false,
    });
    setSelectedDate(eventDate);
    const [yy, mm] = eventDate.split('-').map(Number);
    if (yy && mm) setViewMonth({ year: yy, month: mm - 1 });
    setShowAddSheet(false);
  }

  return (
    <>
      <div className="cal-mode-switch" role="tablist" aria-label="行事曆模式切換">
        <button
          type="button"
          role="tab"
          aria-selected={calMode === 'life'}
          className={`cal-mode-btn ${calMode === 'life' ? 'active' : ''}`}
          onClick={() => setCalMode('life')}
        >
          <CalendarDays size={15} /> 生活行事曆
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={calMode === 'shift'}
          className={`cal-mode-btn ${calMode === 'shift' ? 'active' : ''}`}
          onClick={() => setCalMode('shift')}
        >
          <Repeat size={15} /> 班表行事曆
        </button>
      </div>

      {calMode === 'shift' ? (
        <ShiftCalendarView
          schedule={shiftSchedule}
          calendarEvents={data.calendarEvents}
          viewMonth={viewMonth}
          onViewMonthChange={setViewMonth}
          onUpdateSchedule={onUpdateShiftSchedule}
        />
      ) : (
        <>
          <section className="card" aria-label="月曆視圖">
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
                setViewMonth({ year: now.getFullYear(), month: now.getMonth() });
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

        <div className="cal-weekdays">
          {WEEKDAYS.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>

        <div className="cal-days">
          {calendarCells.map((cell) => {
            const marks = dateMarkers.get(cell.dateStr);
            const hasWorkout = (marks?.fitCount || 0) > 0;
            const holiday = getTaiwanHoliday(cell.dateStr);
            const isSelected = cell.dateStr === selectedDate;
            const isToday = cell.dateStr === todayStr;
            return (
              <button
                key={cell.dateStr}
                type="button"
                className={`cal-cell ${cell.outside ? 'outside' : ''} ${
                  hasWorkout ? 'has-workout' : ''
                } ${holiday ? 'is-holiday' : ''} ${isToday ? 'today' : ''} ${
                  isSelected ? 'selected' : ''
                }`}
                title={holiday ? `${cell.dateStr} ${holiday.name}` : cell.dateStr}
                onClick={() => setSelectedDate(cell.dateStr)}
              >
                {holiday && (
                  <span
                    className={`cal-holiday-tag ${holiday.isMakeup ? 'makeup' : ''}`}
                    aria-label={holiday.name}
                  >
                    {holiday.short}
                  </span>
                )}
                {hasWorkout && (marks?.cal || marks?.daily) && (
                  <span className="cal-corner-dots">
                    {marks?.cal && <span className="cal-dot cal" />}
                    {marks?.daily && <span className="cal-dot daily" />}
                  </span>
                )}
                <span>{cell.day}</span>
                {hasWorkout ? (
                  <span className="cal-fit-mark" aria-label="運動日">
                    <Dumbbell size={11} strokeWidth={2.4} />
                  </span>
                ) : (
                  <span className="cal-dots">
                    {marks?.cal && <span className="cal-dot cal" />}
                    {marks?.daily && <span className="cal-dot daily" />}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="cal-footer">
          <div className="cal-legend">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span className="cal-legend-fit">
                <Dumbbell size={11} strokeWidth={2.4} />
              </span>
              運動
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span className="cal-dot cal" /> 行程
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span className="cal-dot daily" /> 日常
            </span>
          </div>
          <span className="cal-month-fit-pill">
            <Dumbbell size={12} strokeWidth={2.4} />
            {viewMonth.month + 1} 月運動 {monthWorkoutStats.days} 天
          </span>
        </div>
      </section>

      <section aria-label="選定日期紀錄">
        <div className="section-header">
          <div>
            <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span>
                {selectedDate}（{formatRelativeDays(selectedDate)}）
              </span>
              {(() => {
                const h = getTaiwanHoliday(selectedDate);
                if (!h) return null;
                return (
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: '#FFE4E6',
                      color: '#E11D48',
                    }}
                  >
                    國定假日：{h.name}
                  </span>
                );
              })()}
              {selectedDayShift && (
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    padding: '2px 9px',
                    borderRadius: 999,
                    background: selectedDayShift.color,
                    color: selectedDayShift.textColor || '#111827',
                  }}
                >
                  班別：{selectedDayShift.name}
                  {selectedDayShift.timeRange ? ` ${selectedDayShift.timeRange}` : ''}
                </span>
              )}
            </h2>
          </div>
          <button
            type="button"
            id="btn-add-calendar-event"
            className="btn btn-primary btn-sm"
            onClick={openAddForSelected}
          >
            <Plus size={15} /> 新增行程
          </button>
        </div>

        {selectedEvents.length === 0 &&
        selectedDailies.length === 0 &&
        selectedWorkouts.length === 0 ? (
          <div className="empty-state">這一天目前沒有行程或生活紀錄</div>
        ) : (
          <div className="record-list">
            {selectedEvents.map((ev) => (
              <article
                key={ev.id}
                className={`record-item ${highlightId === ev.id ? 'highlight' : ''}`}
              >
                <div className="record-top">
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{
                      border: 'none',
                      padding: 0,
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8,
                      textAlign: 'left',
                    }}
                    onClick={() => onToggleEvent(ev.id)}
                  >
                    {ev.completed ? (
                      <CheckCircle2 size={19} style={{ color: 'var(--fit-accent)', flexShrink: 0, marginTop: 2 }} />
                    ) : (
                      <Circle size={19} style={{ color: 'var(--cal-accent)', flexShrink: 0, marginTop: 2 }} />
                    )}
                    <span className={`record-title ${ev.completed ? 'completed' : ''}`}>
                      {ev.title}
                    </span>
                  </button>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className="badge badge-cal">{ev.category}</span>
                    <button
                      type="button"
                      className="btn-ghost"
                      style={{ border: 'none', padding: 4 }}
                      onClick={() => onDeleteEvent(ev.id)}
                      aria-label="刪除行程"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                <div className="record-meta">
                  {ev.startTime && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={13} /> {ev.startTime}
                    </span>
                  )}
                  {ev.location && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <MapPin size={13} /> {ev.location}
                    </span>
                  )}
                </div>
                {ev.notes && <p className="record-notes">{ev.notes}</p>}
              </article>
            ))}

            {selectedDailies.map((d) => (
              <article key={d.id} className="record-item">
                <div className="record-top">
                  <h3 className="record-title">{d.title}</h3>
                  <span className="badge badge-daily">日常・{d.category}</span>
                </div>
                <div className="record-meta">
                  {d.cost !== undefined && <span>NT$ {d.cost.toLocaleString()}</span>}
                  {d.mileage !== undefined && <span>里程 {d.mileage.toLocaleString()} km</span>}
                </div>
              </article>
            ))}

            {selectedWorkouts.map((f) => (
              <article key={f.id} className="record-item">
                <div className="record-top">
                  <h3 className="record-title">{f.title}</h3>
                  <span className="badge badge-fit">運動</span>
                </div>
                <div className="record-meta">
                  <span>{f.durationMin} 分鐘</span>
                  <span>{f.exercises.length} 個訓練動作</span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section aria-label="近期預定行程">
        <div className="section-header">
          <h2 className="section-title">接下來行程提醒</h2>
          <span className="section-meta">{upcomingEvents.length} 項待辦</span>
        </div>
        {upcomingEvents.length === 0 ? (
          <div className="empty-state">近期沒有待辦行程</div>
        ) : (
          <div className="record-list">
            {upcomingEvents.map((ev) => (
              <article
                key={ev.id}
                className={`record-item ${highlightId === ev.id ? 'highlight' : ''}`}
                onClick={() => setSelectedDate(ev.eventDate)}
                style={{ cursor: 'pointer' }}
              >
                <div className="record-top">
                  <h3 className="record-title">{ev.title}</h3>
                  <span className="badge badge-cal">{formatRelativeDays(ev.eventDate)}</span>
                </div>
                <div className="record-meta">
                  <span>{ev.eventDate}</span>
                  {ev.startTime && <span>{ev.startTime}</span>}
                  {ev.location && <span>{ev.location}</span>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {showAddSheet && (
        <div className="sheet-backdrop" onClick={() => setShowAddSheet(false)}>
          <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-header">
              <h3 className="sheet-title">新增行事曆行程</h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowAddSheet(false)}
                aria-label="關閉"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="cal-date">選擇日期</label>
                  <input
                    id="cal-date"
                    type="date"
                    className="input"
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label htmlFor="cal-time">時間（選填）</label>
                  <input
                    id="cal-time"
                    type="time"
                    className="input"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="cal-title">要做什麼？（行程標題）</label>
                <input
                  id="cal-title"
                  className="input"
                  placeholder="例如：機車保養換機油、跟朋友吃飯、看牙醫"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="cal-notes">詳細內容／備註（選填）</label>
                <textarea
                  id="cal-notes"
                  className="textarea"
                  placeholder="寫下要幹嘛、要帶什麼或注意事項..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="cal-cat">分類</label>
                  <select
                    id="cal-cat"
                    className="select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as CalendarCategory)}
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="cal-loc">地點（選填）</label>
                  <input
                    id="cal-loc"
                    className="input"
                    placeholder="例如：光陽機車行"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-primary">
                儲存行程
              </button>
            </form>
          </div>
        </div>
      )}
        </>
      )}
    </>
  );
}
