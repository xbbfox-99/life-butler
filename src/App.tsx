import { useCallback, useEffect, useRef, useState } from 'react';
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
import { AiSearchView } from './components/AiSearchView';
import { CalendarView } from './components/CalendarView';
import { DailyLogsView } from './components/DailyLogsView';
import { FitnessView } from './components/FitnessView';
import { SettingsSheet } from './components/SettingsSheet';
import { createSeedData } from './data/seedData';
import {
  isFirebaseConfigured,
  loadDeletedMap,
  markUserEdited,
  pushDataToFirestore,
  pushPreferencesToFirestore,
  recordDeletion,
  saveDeletedMap,
  signInWithGoogle,
  signOutGoogle,
  subscribeCloudData,
  subscribeGoogleAuth,
  syncWithFirestore,
  type CloudUserInfo,
  type DeletedMap,
} from './lib/firebaseSync';
import {
  fetchGarminActivitySeries,
  fetchGarminCardioLogs,
  mergeGarminCardioLogs,
} from './lib/garminSync';
import {
  generateId,
  loadLocalData,
  loadSettings,
  saveLocalData,
  saveSettings,
} from './lib/storage';
import type {
  AppSettings,
  ButlerData,
  CalendarEvent,
  DailyLog,
  FitnessLog,
  SearchHit,
  ShiftSchedule,
  SyncStatus,
  TabKey,
} from './types/butler';

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('ai');
  const [data, setData] = useState<ButlerData>(() => loadLocalData());
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [cloudUser, setCloudUser] = useState<CloudUserInfo | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');
  const [authBusy, setAuthBusy] = useState(false);
  const [garminSyncBusy, setGarminSyncBusy] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const dataRef = useRef(data);
  dataRef.current = data;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const applyingRemoteRef = useRef(false);

  const firebaseReady = isFirebaseConfigured();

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
      meta.setAttribute(
        'content',
        settings.theme === 'dark' ? '#0F1420' : colors[palette] || '#3B82F6'
      );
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

  // Subscribe to Firebase Google Auth state
  useEffect(() => {
    if (!firebaseReady) {
      setCloudUser(null);
      setSyncStatus('local');
      return;
    }
    const unsub = subscribeGoogleAuth((user) => {
      setCloudUser(user);
      if (!user) {
        setSyncStatus('local');
      }
    });
    return unsub;
  }, [firebaseReady]);

  // Initial sync + real-time Firestore subscription whenever user signs in
  useEffect(() => {
    if (!cloudUser) return;
    let active = true;
    let unsubCloud: (() => void) | null = null;

    (async () => {
      setSyncStatus('syncing');
      try {
        const res = await syncWithFirestore(cloudUser.uid, dataRef.current, settingsRef.current);
        if (!active) return;
        applyingRemoteRef.current = true;
        setData(res.data);
        if (res.settingsPatch) {
          setSettings((prev) => ({ ...prev, ...res.settingsPatch }));
        }
        window.setTimeout(() => {
          applyingRemoteRef.current = false;
        }, 100);
        setSyncStatus('synced');

        // Start real-time listener for cross-device instant updates
        unsubCloud = subscribeCloudData(
          cloudUser.uid,
          (kind, items, remoteDeleted) => {
            if (!active) return;
            const localDel = loadDeletedMap();
            const mergedDel: DeletedMap = {
              ...localDel,
              [kind]: { ...localDel[kind], ...remoteDeleted },
            };
            saveDeletedMap(mergedDel);

            setData((prev) => {
              if (kind === 'calendar') {
                return { ...prev, calendarEvents: items as CalendarEvent[] };
              }
              if (kind === 'daily') {
                return { ...prev, dailyLogs: items as DailyLog[] };
              }
              return { ...prev, fitnessLogs: items as FitnessLog[] };
            });
            setSyncStatus('synced');
          },
          (prefs) => {
            if (!active) return;
            applyingRemoteRef.current = true;
            setSettings((prev) => ({
              ...prev,
              theme: prefs.theme || prev.theme,
              colorPalette: prefs.colorPalette || prev.colorPalette,
              aiProvider: prefs.aiProvider || prev.aiProvider,
              geminiApiKey: prefs.geminiApiKey ?? prev.geminiApiKey,
              openaiApiKey: prefs.openaiApiKey ?? prev.openaiApiKey,
              garminWorkerUrl: prefs.garminWorkerUrl ?? prev.garminWorkerUrl,
              garminSyncPin: prefs.garminSyncPin ?? prev.garminSyncPin,
              garminLastSyncedAt: prefs.garminLastSyncedAt ?? prev.garminLastSyncedAt,
            }));
            window.setTimeout(() => {
              applyingRemoteRef.current = false;
            }, 100);
          },
          (remoteShifts) => {
            if (!active) return;
            setData((prev) => ({ ...prev, shiftSchedule: remoteShifts }));
            setSyncStatus('synced');
          }
        );
      } catch (err) {
        if (!active) return;
        setSyncStatus('error');
        notify(err instanceof Error ? err.message : '雲端同步失敗，請確認 Firestore 規則');
      }
    })();

    return () => {
      active = false;
      if (unsubCloud) unsubCloud();
    };
  }, [cloudUser, notify]);

  const pushUpdate = useCallback(
    async (nextData: ButlerData, deleted?: DeletedMap) => {
      if (!cloudUser) return;
      setSyncStatus('syncing');
      try {
        await pushDataToFirestore(cloudUser.uid, nextData, deleted);
        setSyncStatus('synced');
      } catch (err) {
        setSyncStatus('error');
        notify(err instanceof Error ? err.message : '雲端同步失敗');
      }
    },
    [cloudUser, notify]
  );

  const runManualSync = useCallback(async () => {
    if (!cloudUser) return;
    setSyncStatus('syncing');
    try {
      const res = await syncWithFirestore(cloudUser.uid, dataRef.current, settingsRef.current);
      setData(res.data);
      if (res.settingsPatch) {
        setSettings((prev) => ({ ...prev, ...res.settingsPatch }));
      }
      setSyncStatus('synced');
      notify('已與 Google 雲端完成同步');
    } catch (err) {
      setSyncStatus('error');
      notify(err instanceof Error ? err.message : '雲端同步失敗');
    }
  }, [cloudUser, notify]);

  const handleSyncGarmin = useCallback(
    async (opts?: { limit?: number }) => {
      const workerUrl = (settingsRef.current.garminWorkerUrl || '').trim();
      const syncPin = (settingsRef.current.garminSyncPin || '').trim();
      if (!workerUrl) {
        setShowSettings(true);
        notify('請先在設定頁填入 Cloudflare Worker 網址');
        return;
      }
      setGarminSyncBusy(true);
      try {
        const res = await fetchGarminCardioLogs(workerUrl, syncPin, {
          limit: opts?.limit ?? 30,
        });
        const { mergedLogs, addedCount, updatedCount } = mergeGarminCardioLogs(
          dataRef.current.fitnessLogs,
          res.logs
        );
        const nextSettings: AppSettings = {
          ...settingsRef.current,
          garminLastSyncedAt: res.syncedAt,
        };
        setSettings(nextSettings);

        if (addedCount > 0 || updatedCount > 0) {
          markUserEdited();
          const nextData: ButlerData = {
            ...dataRef.current,
            fitnessLogs: mergedLogs,
          };
          setData(nextData);
          void pushUpdate(nextData);
          if (addedCount > 0 && updatedCount > 0) {
            notify(`已同步 ${addedCount} 筆新有氧，並補齊 ${updatedCount} 筆運動表現！`);
          } else if (addedCount > 0) {
            notify(`已從 Garmin 同步 ${addedCount} 筆新有氧紀錄！`);
          } else {
            notify(`已更新 ${updatedCount} 筆 Garmin 運動表現數據！`);
          }
        } else if (res.totalFetched === 0) {
          notify('Garmin 帳號目前查無活動紀錄');
        } else {
          notify(`Garmin 已是最新狀態（檢查 ${res.logs.length} 筆有氧，無新紀錄）`);
        }

        if (cloudUser) {
          void pushPreferencesToFirestore(cloudUser.uid, nextSettings).catch(() => {});
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Garmin 同步失敗');
      } finally {
        setGarminSyncBusy(false);
      }
    },
    [cloudUser, notify, pushUpdate]
  );

  const handleLoadGarminSeries = useCallback(
    async (logId: string) => {
      const workerUrl = (settingsRef.current.garminWorkerUrl || '').trim();
      const syncPin = (settingsRef.current.garminSyncPin || '').trim();
      if (!workerUrl) {
        throw new Error('尚未設定 Garmin Worker 網址');
      }
      const target = dataRef.current.fitnessLogs.find((l) => l.id === logId);
      const activityId =
        target?.garminMetrics?.activityId ||
        (logId.startsWith('garmin-') ? logId.slice('garmin-'.length) : '');
      if (!target || !activityId) {
        throw new Error('找不到此活動的 Garmin 編號');
      }

      const parsed = await fetchGarminActivitySeries(
        workerUrl,
        syncPin,
        activityId,
        target.garminMetrics?.typeKey
      );

      markUserEdited();
      const now = new Date().toISOString();
      const nextData: ButlerData = {
        ...dataRef.current,
        fitnessLogs: dataRef.current.fitnessLogs.map((l) =>
          l.id === logId
            ? {
                ...l,
                garminMetrics: {
                  ...(l.garminMetrics || { activityId }),
                  series: parsed.series,
                  seriesCadenceUnit: parsed.cadenceUnit,
                },
                updatedAt: now,
              }
            : l
        ),
      };
      setData(nextData);
      void pushUpdate(nextData);
    },
    [pushUpdate]
  );

  async function handleGoogleSignIn() {
    if (!firebaseReady) {
      setShowSettings(true);
      return;
    }
    setAuthBusy(true);
    try {
      const user = await signInWithGoogle();
      if (user) {
        notify(`歡迎回來，${user.displayName || user.email || 'Google 使用者'}！正在同步資料…`);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Google 登入失敗');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleGoogleSignOut() {
    await signOutGoogle();
    setCloudUser(null);
    setSyncStatus('local');
    notify('已登出 Google 帳號（本機資料保留）');
  }

  function handleUpdateSettings(next: AppSettings) {
    setSettings(next);
    if (cloudUser && !applyingRemoteRef.current) {
      markUserEdited();
      void pushPreferencesToFirestore(cloudUser.uid, next).catch(() => {
        // Silent fallback; local settings remain saved
      });
    }
  }

  // CRUD handlers with background cloud push
  function handleAddEvent(input: Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>) {
    markUserEdited();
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
    void pushUpdate(nextData);
  }

  function handleToggleEvent(id: string) {
    markUserEdited();
    const now = new Date().toISOString();
    const nextData: ButlerData = {
      ...data,
      calendarEvents: data.calendarEvents.map((ev) =>
        ev.id === id ? { ...ev, completed: !ev.completed, updatedAt: now } : ev
      ),
    };
    setData(nextData);
    void pushUpdate(nextData);
  }

  function handleDeleteEvent(id: string) {
    markUserEdited();
    const delMap = recordDeletion('calendar', id);
    const nextData: ButlerData = {
      ...data,
      calendarEvents: data.calendarEvents.filter((ev) => ev.id !== id),
    };
    setData(nextData);
    notify('已刪除行程');
    void pushUpdate(nextData, delMap);
  }

  function handleAddDaily(input: Omit<DailyLog, 'id' | 'createdAt' | 'updatedAt'>) {
    markUserEdited();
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
    void pushUpdate(nextData);
  }

  function handleUpdateDaily(
    id: string,
    patch: Omit<DailyLog, 'id' | 'createdAt' | 'updatedAt'>
  ) {
    markUserEdited();
    const now = new Date().toISOString();
    const nextData: ButlerData = {
      ...data,
      dailyLogs: data.dailyLogs.map((d) =>
        d.id === id ? { ...d, ...patch, updatedAt: now } : d
      ),
    };
    setData(nextData);
    notify(`已更新：${patch.title}`);
    void pushUpdate(nextData);
  }

  function handleDeleteDaily(id: string) {
    markUserEdited();
    const delMap = recordDeletion('daily', id);
    const nextData: ButlerData = {
      ...data,
      dailyLogs: data.dailyLogs.filter((d) => d.id !== id),
    };
    setData(nextData);
    notify('已刪除日常記錄');
    void pushUpdate(nextData, delMap);
  }

  function handleAddWorkout(input: Omit<FitnessLog, 'id' | 'createdAt' | 'updatedAt'>) {
    markUserEdited();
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
    void pushUpdate(nextData);
    if (cloudUser) {
      void pushPreferencesToFirestore(cloudUser.uid, settings).catch(() => {});
    }
  }

  function handleUpdateWorkout(
    id: string,
    patch: Omit<FitnessLog, 'id' | 'createdAt' | 'updatedAt'>
  ) {
    markUserEdited();
    const now = new Date().toISOString();
    const nextData: ButlerData = {
      ...data,
      fitnessLogs: data.fitnessLogs.map((f) =>
        f.id === id ? { ...f, ...patch, updatedAt: now } : f
      ),
    };
    setData(nextData);
    notify(`已更新運動紀錄：${patch.title}`);
    void pushUpdate(nextData);
    if (cloudUser) {
      void pushPreferencesToFirestore(cloudUser.uid, settings).catch(() => {});
    }
  }

  function handleDeleteWorkout(id: string) {
    markUserEdited();
    const delMap = recordDeletion('fitness', id);
    const nextData: ButlerData = {
      ...data,
      fitnessLogs: data.fitnessLogs.filter((f) => f.id !== id),
    };
    setData(nextData);
    notify('已刪除運動紀錄');
    void pushUpdate(nextData, delMap);
  }

  function handleUpdateShiftSchedule(nextShift: ShiftSchedule, toastMsg?: string) {
    markUserEdited();
    const nextData: ButlerData = {
      ...data,
      shiftSchedule: nextShift,
    };
    setData(nextData);
    if (toastMsg) notify(toastMsg);
    void pushUpdate(nextData);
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
          {cloudUser ? (
            <button
              type="button"
              className={`sync-pill ${syncStatus}`}
              onClick={() => void runManualSync()}
              title={`已登入 ${cloudUser.email || ''}（點擊立即同步）`}
            >
              {cloudUser.photoURL ? (
                <img
                  src={cloudUser.photoURL}
                  alt=""
                  referrerPolicy="no-referrer"
                  style={{ width: 16, height: 16, borderRadius: '50%', objectFit: 'cover' }}
                />
              ) : syncStatus === 'syncing' ? (
                <RefreshCw size={13} />
              ) : (
                <Cloud size={13} />
              )}
              <span>
                {syncStatus === 'syncing'
                  ? '同步中'
                  : syncStatus === 'error'
                    ? '重試同步'
                    : '雲端已同步'}
              </span>
            </button>
          ) : firebaseReady ? (
            <button
              type="button"
              className="sync-pill local"
              onClick={() => void handleGoogleSignIn()}
              disabled={authBusy}
              title="使用 Google 帳號登入以跨裝置同步"
              style={{
                borderColor: 'var(--brand)',
                color: 'var(--brand)',
                background: 'var(--brand-soft)',
                fontWeight: 600,
              }}
            >
              <Cloud size={13} />
              <span>{authBusy ? '登入中…' : 'Google 登入'}</span>
            </button>
          ) : (
            <button
              type="button"
              className="sync-pill local"
              onClick={() => setShowSettings(true)}
              title="設定雲端同步"
            >
              <CloudOff size={13} />
              <span>本機模式</span>
            </button>
          )}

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
            onUpdateShiftSchedule={handleUpdateShiftSchedule}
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
            garminConfigured={Boolean((settings.garminWorkerUrl || '').trim())}
            garminLastSyncedAt={settings.garminLastSyncedAt}
            garminSyncBusy={garminSyncBusy}
            onSyncGarmin={handleSyncGarmin}
            onLoadGarminSeries={handleLoadGarminSeries}
            onOpenSettings={() => setShowSettings(true)}
            onAddWorkout={handleAddWorkout}
            onUpdateWorkout={handleUpdateWorkout}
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
          firebaseReady={firebaseReady}
          authBusy={authBusy}
          syncStatus={syncStatus}
          garminSyncBusy={garminSyncBusy}
          onUpdateSettings={handleUpdateSettings}
          onGoogleSignIn={handleGoogleSignIn}
          onGoogleSignOut={handleGoogleSignOut}
          onManualSync={runManualSync}
          onSyncGarmin={handleSyncGarmin}
          onImportData={(imported) => {
            markUserEdited();
            setData(imported);
            void pushUpdate(imported);
          }}
          onResetDemo={() => {
            markUserEdited();
            const seed = createSeedData();
            setData(seed);
            void pushUpdate(seed);
          }}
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
