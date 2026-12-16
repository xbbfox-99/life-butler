import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  Download,
  LogOut,
  Moon,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  Upload,
  Watch,
  X,
} from 'lucide-react';
import { testGeminiApiKey } from '../lib/aiSearch';
import type { CloudUserInfo } from '../lib/firebaseSync';
import { testGarminWorkerConnection, type GarminHealthResult } from '../lib/garminSync';
import { exportButlerJson, parseImportedJson } from '../lib/storage';
import type { AiProvider, AppSettings, ButlerData, SyncStatus } from '../types/butler';

interface SettingsSheetProps {
  settings: AppSettings;
  data: ButlerData;
  cloudUser: CloudUserInfo | null;
  firebaseReady: boolean;
  authBusy: boolean;
  syncStatus: SyncStatus;
  garminSyncBusy: boolean;
  onUpdateSettings: (next: AppSettings) => void;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onManualSync: () => Promise<void>;
  onSyncGarmin: (opts?: { limit?: number }) => Promise<void>;
  onImportData: (next: ButlerData) => void;
  onResetDemo: () => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.28v3.09A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.29a7.2 7.2 0 0 1 0-4.58V6.62H1.28a12 12 0 0 0 0 10.76l4-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.09c.95-2.84 3.6-4.95 6.72-4.95z"
      />
    </svg>
  );
}

export function SettingsSheet({
  settings,
  data,
  cloudUser,
  firebaseReady,
  authBusy,
  syncStatus,
  garminSyncBusy,
  onUpdateSettings,
  onGoogleSignIn,
  onGoogleSignOut,
  onManualSync,
  onSyncGarmin,
  onImportData,
  onResetDemo,
  onClose,
  onNotify,
}: SettingsSheetProps) {
  const [syncBusy, setSyncBusy] = useState(false);
  const [garminTestBusy, setGarminTestBusy] = useState(false);
  const [garminTestResult, setGarminTestResult] = useState<GarminHealthResult | null>(null);
  const [geminiTestBusy, setGeminiTestBusy] = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState<{ ok: boolean; message: string } | null>(
    null
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function updateField<K extends keyof AppSettings>(key: K, val: AppSettings[K]) {
    onUpdateSettings({ ...settings, [key]: val });
  }

  async function handleTestGemini() {
    setGeminiTestBusy(true);
    setGeminiTestResult(null);
    try {
      const res = await testGeminiApiKey(settings.geminiApiKey || '');
      setGeminiTestResult(res);
    } finally {
      setGeminiTestBusy(false);
    }
  }

  async function handleTestGarmin() {
    setGarminTestBusy(true);
    setGarminTestResult(null);
    try {
      const res = await testGarminWorkerConnection(
        settings.garminWorkerUrl || '',
        settings.garminSyncPin || ''
      );
      setGarminTestResult(res);
    } finally {
      setGarminTestBusy(false);
    }
  }

  async function handleSyncClick() {
    setSyncBusy(true);
    try {
      await onManualSync();
    } finally {
      setSyncBusy(false);
    }
  }

  function handleFileImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = parseImportedJson(String(reader.result || ''));
        onImportData(imported);
        onNotify('備份還原成功！');
      } catch (err) {
        onNotify(err instanceof Error ? err.message : '匯入失敗');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h3 className="sheet-title">設定・Google 雲端同步・外觀</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="關閉設定">
            <X size={18} />
          </button>
        </div>

        {/* Google Cloud Sync (Firebase) */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
            <Cloud size={16} style={{ color: 'var(--brand)' }} /> Google 帳號雲端同步（免填 API）
          </div>

          {cloudUser ? (
            <div
              style={{
                background: 'var(--surface-subtle)',
                padding: 14,
                borderRadius: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {cloudUser.photoURL ? (
                  <img
                    src={cloudUser.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    style={{ width: 40, height: 40, borderRadius: '50%', objectFit: 'cover' }}
                  />
                ) : (
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: '50%',
                      background: 'var(--brand)',
                      color: '#fff',
                      display: 'grid',
                      placeItems: 'center',
                      fontWeight: 700,
                    }}
                  >
                    {(cloudUser.displayName || cloudUser.email || 'G')[0].toUpperCase()}
                  </div>
                )}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {cloudUser.displayName || 'Google 使用者'}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--ink-muted)',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {cloudUser.email}
                  </div>
                </div>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    fontWeight: 600,
                    padding: '4px 8px',
                    borderRadius: 999,
                    background: 'var(--fit-soft)',
                    color: 'var(--fit-accent)',
                  }}
                >
                  <CheckCircle2 size={12} />
                  {syncStatus === 'syncing' ? '同步中' : '即時同步'}
                </span>
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ flex: 1 }}
                  onClick={handleSyncClick}
                  disabled={syncBusy}
                >
                  <RefreshCw size={14} /> {syncBusy ? '同步中...' : '立即同步資料'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void onGoogleSignOut()}
                >
                  <LogOut size={14} /> 登出
                </button>
              </div>
            </div>
          ) : firebaseReady ? (
            <div
              style={{
                background: 'var(--surface-subtle)',
                padding: 14,
                borderRadius: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ fontSize: 13, color: 'var(--ink-muted)', lineHeight: 1.55 }}>
                登入後會自動將你的行事曆、日常記錄、運動數據、自訂動作與主題配色同步到專屬雲端空間，換手機或電腦直接登入即可還原。
              </div>
              <button
                type="button"
                onClick={() => void onGoogleSignIn()}
                disabled={authBusy}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  width: '100%',
                  padding: '12px 16px',
                  borderRadius: 14,
                  border: '1.5px solid var(--border-strong)',
                  background: '#FFFFFF',
                  color: '#111827',
                  fontWeight: 700,
                  fontSize: 14,
                  cursor: 'pointer',
                  boxShadow: 'var(--shadow-xs)',
                }}
              >
                <GoogleMark />
                <span>{authBusy ? '正在開啟 Google 登入…' : '使用 Google 帳號一鍵登入'}</span>
              </button>
            </div>
          ) : (
            <div
              style={{
                background: 'var(--brand-soft)',
                padding: 14,
                borderRadius: 16,
                fontSize: 13,
                color: 'var(--ink)',
                lineHeight: 1.6,
              }}
            >
              <strong>尚未綁定 Firebase 專案：</strong>完成一次性免費 Firebase 建立後，系統會自動把連線設定內建到網站中，之後手機與電腦就能直接一鍵 Google 登入，完全免填 API。
            </div>
          )}
        </section>

        {/* Garmin Connect Sync (Cloudflare Worker) */}
        <section
          style={{
            borderTop: '1px solid var(--border)',
            paddingTop: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
            <Watch size={16} style={{ color: 'var(--brand)' }} /> Garmin 手錶即時同步（Cloudflare Worker）
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
            填入你的免費 Cloudflare Worker 網址與同步密碼後，就能在「有氧運動」一鍵拉取手錶紀錄。Garmin API 金鑰只保存在你的 Cloudflare 密鑰裡，不會外洩。
          </div>

          <div className="field">
            <label htmlFor="garmin-worker-url">Worker 網址</label>
            <input
              id="garmin-worker-url"
              type="url"
              className="input"
              placeholder="https://garmin-sync.你的帳號.workers.dev"
              value={settings.garminWorkerUrl || ''}
              onChange={(e) => {
                setGarminTestResult(null);
                updateField('garminWorkerUrl', e.target.value);
              }}
            />
          </div>

          <div className="field">
            <label htmlFor="garmin-sync-pin">
              同步密碼 (SYNC_PIN)（{cloudUser ? '自動跟隨 Google 帳號同步' : '僅存於本機'}）
            </label>
            <input
              id="garmin-sync-pin"
              type="password"
              className="input"
              placeholder="你在 Cloudflare Worker 設定的 SYNC_PIN"
              value={settings.garminSyncPin || ''}
              onChange={(e) => {
                setGarminTestResult(null);
                updateField('garminSyncPin', e.target.value);
              }}
            />
          </div>

          {garminTestResult && (
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 7,
                padding: '9px 12px',
                borderRadius: 12,
                fontSize: 12.5,
                lineHeight: 1.45,
                background: garminTestResult.ok ? 'var(--fit-soft)' : 'rgba(239, 68, 68, 0.1)',
                color: garminTestResult.ok ? 'var(--fit-accent)' : 'var(--danger)',
              }}
            >
              {garminTestResult.ok ? (
                <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              ) : (
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              )}
              <span>{garminTestResult.message}</span>
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleTestGarmin()}
              disabled={garminTestBusy || !(settings.garminWorkerUrl || '').trim()}
            >
              {garminTestBusy ? '測試中…' : '測試連線'}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void onSyncGarmin({ limit: 30 })}
              disabled={garminSyncBusy || !(settings.garminWorkerUrl || '').trim()}
            >
              <RefreshCw size={13} /> {garminSyncBusy ? '同步中…' : '同步最近 30 筆'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void onSyncGarmin({ limit: 100 })}
              disabled={garminSyncBusy || !(settings.garminWorkerUrl || '').trim()}
            >
              補抓最近 100 筆
            </button>
          </div>
        </section>

        {/* Appearance */}
        <section
          style={{
            borderTop: '1px solid var(--border)',
            paddingTop: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontWeight: 600 }}>外觀主題</div>
              <div className="section-meta">切換 4 組明亮主題色與日間／夜間模式</div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => updateField('theme', settings.theme === 'light' ? 'dark' : 'light')}
            >
              {settings.theme === 'light' ? (
                <>
                  <Moon size={14} /> 切換深色
                </>
              ) : (
                <>
                  <Sun size={14} /> 切換淺色
                </>
              )}
            </button>
          </div>

          <div className="grid-2" style={{ gap: 8 }}>
            {[
              { id: 'sky' as const, label: '晴空靛藍', dot: '#3B82F6', bg: '#EFF6FF' },
              { id: 'coral' as const, label: '活力珊瑚橘', dot: '#F97316', bg: '#FFF7ED' },
              { id: 'violet' as const, label: '柔霧薰衣草', dot: '#7C3AED', bg: '#F5F3FF' },
              { id: 'rose' as const, label: '櫻花粉紅', dot: '#E11D48', bg: '#FFF1F2' },
            ].map((p) => {
              const active = (settings.colorPalette || 'sky') === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    updateField('colorPalette', p.id);
                    onNotify(`已切換主題色：${p.label}`);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '10px 12px',
                    borderRadius: 12,
                    border: active ? `2px solid ${p.dot}` : '1.5px solid var(--border-strong)',
                    background: active ? p.bg : 'var(--surface)',
                    color: active ? '#111827' : 'var(--ink)',
                    fontWeight: active ? 700 : 500,
                    fontSize: 13,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span
                    style={{
                      width: 14,
                      height: 14,
                      borderRadius: '50%',
                      background: p.dot,
                      flexShrink: 0,
                    }}
                  />
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* AI Search Engine */}
        <section
          style={{
            borderTop: '1px solid var(--border)',
            paddingTop: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
            <Sparkles size={16} style={{ color: 'var(--brand)' }} /> AI 搜尋問答引擎
          </div>
          <div className="field">
            <label htmlFor="ai-provider">回答引擎模式</label>
            <select
              id="ai-provider"
              className="select"
              value={settings.aiProvider}
              onChange={(e) => updateField('aiProvider', e.target.value as AiProvider)}
            >
              <option value="local">內建智慧引擎（免費離線、零設定）</option>
              <option value="gemini">Google Gemini API（免費最新 Gemini 4 Hydrogen）</option>
              <option value="openai">OpenAI API（gpt-4o-mini）</option>
            </select>
          </div>

          {settings.aiProvider === 'gemini' && (
            <div className="field" style={{ gap: 8 }}>
              <label htmlFor="gemini-key">
                Gemini API Key（{cloudUser ? '自動跟隨你的 Google 帳號同步' : '僅存於本機'}）
              </label>
              <input
                id="gemini-key"
                type="password"
                className="input"
                placeholder="AIza..."
                value={settings.geminiApiKey}
                onChange={(e) => {
                  setGeminiTestResult(null);
                  updateField('geminiApiKey', e.target.value);
                }}
              />
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleTestGemini()}
                  disabled={geminiTestBusy || !settings.geminiApiKey.trim()}
                >
                  {geminiTestBusy ? '測試連線中…' : '測試 AI 連線'}
                </button>
                {geminiTestResult && (
                  <span
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      fontSize: 12,
                      color: geminiTestResult.ok ? '#16A34A' : '#DC2626',
                    }}
                  >
                    {geminiTestResult.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                    {geminiTestResult.message}
                  </span>
                )}
              </div>
            </div>
          )}

          {settings.aiProvider === 'openai' && (
            <div className="field">
              <label htmlFor="openai-key">
                OpenAI API Key（{cloudUser ? '自動跟隨你的 Google 帳號同步' : '僅存於本機'}）
              </label>
              <input
                id="openai-key"
                type="password"
                className="input"
                placeholder="sk-..."
                value={settings.openaiApiKey}
                onChange={(e) => updateField('openaiApiKey', e.target.value)}
              />
            </div>
          )}
        </section>

        {/* Backup & Restore */}
        <section
          style={{
            borderTop: '1px solid var(--border)',
            paddingTop: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ fontWeight: 700 }}>本機資料備份與還原</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                exportButlerJson(data);
                onNotify('已匯出 JSON 備份檔');
              }}
            >
              <Download size={14} /> 匯出備份
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} /> 匯入還原
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              hidden
              onChange={handleFileImport}
            />
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                onResetDemo();
                onNotify('已重設為範例測試資料');
              }}
            >
              <RotateCcw size={14} /> 載入範例資料
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
