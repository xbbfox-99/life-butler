import { useCallback, useEffect, useState } from 'react';
import {
  CalendarDays,
  ClipboardList,
  Cloud,
  CloudOff,
  Dumbbell,
  RefreshCw,
  Settings,
  Sparkles,
} from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import { AiSearchView } from './components/AiSearchView';
import { CalendarView } from './components/CalendarView';
import { DailyLogsView } from './components/DailyLogsView';
import { FitnessView } from './components/FitnessView';
import { SettingsSheet } from './components/SettingsSheet';
import { createSeedData } from './data/seedData';
import {
  generateId,
  loadLocalData,
  loadSettings,
  saveLocalData,
  saveSettings,
} from './lib/storage';
import {
  deleteRemoteRecord,
  getCurrentCloudUser,
  syncButlerWithCloud,
} from './lib/supabaseSync';
import type {
  AppSettings,
  ButlerData,
  CalendarEvent,
  DailyLog,
  FitnessLog,
  SearchHit,
  SyncStatus,
  TabKey,
} from './types/butler';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('ai');
  const [data, setData] = useState<ButlerData>(() => loadLocalData());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');
  const [showSettings, setShowSettings] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  // Apply theme & color palette attributes
  useEffect(() => {
    const palette = settings.colorPalette || 'sky';
    document.documentElement.setAttribute('data-theme', settings.theme);
    document.documentElement.setAttribute('data-palette', palette);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      const colors: Record<string, string> = {
        sky: '#3B82F6',
        coral: '#F97316',
        violet: '#7C3AED',
        rose: '#E11D48',
      };
      meta.setAttribute('content', settings.theme === 'dark' ? '#0F1420' : colors[palette] || '#3B82F6');
    }
  }, [settings.theme, settings.colorPalette]);

  // Persist local data automatically
  useEffect(() => {
    saveLocalData(data);
  }, [data]);

  // Persist settings automatically
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Check existing Supabase session on startup / config update
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const user = await getCurrentCloudUser(settings);
        if (!active) return;
        setCloudUser(user);
        if (user) {
          setSyncStatus('synced');
        } else {
          setSyncStatus('local');
        }
      } catch {
        if (active) setSyncStatus('local');
      }
    })();
    return () => {
      active = false;
    };
  }, [settings.supabaseUrl, settings.supabaseAnonKey]);

  const runSync = useCallback(
    async (overrideData?: ButlerData) => {
      if (!cloudUser) return;
      setSyncStatus('syncing');
      try {
        const merged = await syncButlerWithCloud(settings, overrideData || data);
        setData(merged);
        setSyncStatus('synced');
        notify('已與雲端完成同步');
      } catch (err) {
        setSyncStatus('error');
        notify(err instanceof Error ? err.message : '雲端同步失敗');
      }
    },
    [cloudUser, settings, data, notify]
  );

  // CRUD handlers with background sync trigger
  function handleAddEvent(input: Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>) {
    const now = new Date().toISOString();
    const nextEvent: CalendarEvent = {
      ...input,
      id: generateId('cal'),
      createdAt: now,
      updatedAt: now,
    };
    const nextData: ButlerData = {
      ...data,
      calendarEvents: [nextEvent, ...data.calendarEvents],
    };
    setData(nextData);
    notify('已新增行事曆行程');
    if (cloudUser) void runSync(nextData);
  }

  function handleToggleEvent(id: string) {
    const now = new Date().toISOString();
    const nextData: ButlerData = {
      ...data,
      calendarEvents: data.calendarEvents.map((ev) =>
        ev.id === id ? { ...ev, completed: !ev.completed, updatedAt: now } : ev
      ),
    };
    setData(nextData);
    if (cloudUser) void runSync(nextData);
  }

  function handleDeleteEvent(id: string) {
    const nextData: ButlerData = {
      ...data,
      calendarEvents: data.calendarEvents.filter((ev) => ev.id !== id),
    };
    setData(nextData);
    notify('已刪除行程');
    if (cloudUser) void deleteRemoteRecord(settings, 'calendar_events', id);
  }

  function handleAddDaily(input: Omit<DailyLog, 'id' | 'createdAt' | 'updatedAt'>) {
    const now = new Date().toISOString();
    const nextLog: DailyLog = {
      ...input,
      id: generateId('daily'),
      createdAt: now,
      updatedAt: now,
    };
    const nextData: ButlerData = {
      ...data,
      dailyLogs: [nextLog, ...data.dailyLogs],
    };
    setData(nextData);
    notify(`已記錄：${nextLog.title}`);
    if (cloudUser) void runSync(nextData);
  }

  function handleUpdateDaily(
    id: string,
    patch: Omit<DailyLog, 'id' | 'createdAt' | 'updatedAt'>
  ) {
    const now = new Date().toISOString();
    const nextData: ButlerData = {
      ...data,
      dailyLogs: data.dailyLogs.map((d) =>
        d.id === id ? { ...d, ...patch, updatedAt: now } : d
      ),
    };
    setData(nextData);
    notify(`已更新：${patch.title}`);
    if (cloudUser) void runSync(nextData);
  }

  function handleDeleteDaily(id: string) {
    const nextData: ButlerData = {
      ...data,
      dailyLogs: data.dailyLogs.filter((d) => d.id !== id),
    };
    setData(nextData);
    notify('已刪除日常記錄');
    if (cloudUser) void deleteRemoteRecord(settings, 'daily_logs', id);
  }

  function handleAddWorkout(input: Omit<FitnessLog, 'id' | 'createdAt' | 'updatedAt'>) {
    const now = new Date().toISOString();
    const nextWorkout: FitnessLog = {
      ...input,
      id: generateId('fit'),
      createdAt: now,
      updatedAt: now,
    };
    const nextData: ButlerData = {
      ...data,
      fitnessLogs: [nextWorkout, ...data.fitnessLogs],
    };
    setData(nextData);
    notify(`已記錄運動：${nextWorkout.title}`);
    if (cloudUser) void runSync(nextData);
  }

  function handleDeleteWorkout(id: string) {
    const nextData: ButlerData = {
      ...data,
      fitnessLogs: data.fitnessLogs.filter((f) => f.id !== id),
    };
    setData(nextData);
    notify('已刪除運動紀錄');
    if (cloudUser) void deleteRemoteRecord(settings, 'fitness_logs', id);
  }

  function handleJumpToRecord(hit: SearchHit) {
    setHighlightId(hit.id);
    if (hit.kind === 'calendar') setActiveTab('calendar');
    else if (hit.kind === 'daily') setActiveTab('daily');
    else setActiveTab('fitness');
    window.setTimeout(() => setHighlightId(null), 3500);
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            <Sparkles size={18} />
          </div>
          <div>
            <h1 className="brand-title">生活管家</h1>
            <div className="brand-subtitle">行事曆・日常・運動・AI 搜尋</div>
          </div>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className={`sync-pill ${syncStatus}`}
            onClick={() => (cloudUser ? void runSync() : setShowSettings(true))}
            title="雲端同步狀態"
          >
            {syncStatus === 'syncing' ? (
              <RefreshCw size={13} />
            ) : syncStatus === 'synced' ? (
              <Cloud size={13} />
            ) : (
              <CloudOff size={13} />
            )}
            <span>
              {syncStatus === 'syncing'
                ? '同步中'
                : syncStatus === 'synced'
                  ? '已同步'
                  : syncStatus === 'error'
                    ? '同步異常'
                    : '本機模式'}
            </span>
          </button>

          <button
            type="button"
            id="btn-open-settings"
            className="icon-btn"
            onClick={() => setShowSettings(true)}
            aria-label="開啟設定"
          >
            <Settings size={18} />
          </button>
        </div>
      </header>

      <main className="app-main">
        {activeTab === 'calendar' && (
          <CalendarView
            data={data}
            highlightId={highlightId}
            onAddEvent={handleAddEvent}
            onToggleEvent={handleToggleEvent}
            onDeleteEvent={handleDeleteEvent}
          />
        )}

        {activeTab === 'daily' && (
          <DailyLogsView
            logs={data.dailyLogs}
            highlightId={highlightId}
            onAddLog={handleAddDaily}
            onUpdateLog={handleUpdateDaily}
            onDeleteLog={handleDeleteDaily}
          />
        )}

        {activeTab === 'fitness' && (
          <FitnessView
            logs={data.fitnessLogs}
            highlightId={highlightId}
            onAddWorkout={handleAddWorkout}
            onDeleteWorkout={handleDeleteWorkout}
          />
        )}

        {activeTab === 'ai' && (
          <AiSearchView
            data={data}
            settings={settings}
            onJumpToRecord={handleJumpToRecord}
            onOpenSettings={() => setShowSettings(true)}
          />
        )}
      </main>

      <div className="bottom-nav-wrap">
        <nav className="bottom-nav" aria-label="主導覽列">
          <button
            type="button"
            id="tab-ai"
            className={`nav-item ${activeTab === 'ai' ? 'active' : ''}`}
            onClick={() => setActiveTab('ai')}
          >
            <Sparkles size={20} />
            <span>AI 搜尋</span>
          </button>
          <button
            type="button"
            id="tab-calendar"
            className={`nav-item ${activeTab === 'calendar' ? 'active' : ''}`}
            onClick={() => setActiveTab('calendar')}
          >
            <CalendarDays size={20} />
            <span>行事曆</span>
          </button>
          <button
            type="button"
            id="tab-daily"
            className={`nav-item ${activeTab === 'daily' ? 'active' : ''}`}
            onClick={() => setActiveTab('daily')}
          >
            <ClipboardList size={20} />
            <span>日常記錄</span>
          </button>
          <button
            type="button"
            id="tab-fitness"
            className={`nav-item ${activeTab === 'fitness' ? 'active' : ''}`}
            onClick={() => setActiveTab('fitness')}
          >
            <Dumbbell size={20} />
            <span>運動</span>
          </button>
        </nav>
      </div>

      {showSettings && (
        <SettingsSheet
          settings={settings}
          data={data}
          cloudUser={cloudUser}
          onUpdateSettings={setSettings}
          onCloudUserChange={setCloudUser}
          onManualSync={() => runSync()}
          onImportData={(imported) => {
            setData(imported);
            if (cloudUser) void runSync(imported);
          }}
          onResetDemo={() => setData(createSeedData())}
          onClose={() => setShowSettings(false)}
          onNotify={notify}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
