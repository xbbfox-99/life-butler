import { useRef, useState } from 'react';
import {
  Cloud,
  Download,
  LogOut,
  Moon,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import type { User } from '@supabase/supabase-js';
import type { AiProvider, AppSettings, ButlerData } from '../types/butler';
import { exportButlerJson, parseImportedJson } from '../lib/storage';
import { signInCloud, signOutCloud, signUpCloud } from '../lib/supabaseSync';

interface SettingsSheetProps {
  settings: AppSettings;
  data: ButlerData;
  cloudUser: User | null;
  onUpdateSettings: (next: AppSettings) => void;
  onCloudUserChange: (user: User | null) => void;
  onManualSync: () => Promise<void>;
  onImportData: (next: ButlerData) => void;
  onResetDemo: () => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function SettingsSheet({
  settings,
  data,
  cloudUser,
  onUpdateSettings,
  onCloudUserChange,
  onManualSync,
  onImportData,
  onResetDemo,
  onClose,
  onNotify,
}: SettingsSheetProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  function updateField<K extends keyof AppSettings>(key: K, val: AppSettings[K]) {
    onUpdateSettings({ ...settings, [key]: val });
  }

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    try {
      const user = await signInCloud(settings, email.trim(), password);
      onCloudUserChange(user);
      onNotify('雲端帳號登入成功，開始同步資料！');
      await onManualSync();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '登入失敗');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignUp() {
    if (!email.trim() || password.length < 6) {
      onNotify('請輸入 Email 與至少 6 碼密碼');
      return;
    }
    setAuthBusy(true);
    try {
      const res = await signUpCloud(settings, email.trim(), password);
      if (res.needsEmailConfirm) {
        onNotify('註冊成功！請到信箱完成驗證後再登入。');
      } else if (res.user) {
        onCloudUserChange(res.user);
        onNotify('註冊並登入成功！');
        await onManualSync();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '註冊失敗');
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    await signOutCloud(settings);
    onCloudUserChange(null);
    onNotify('已登出雲端帳號（本機資料保留）');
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
          <h3 className="sheet-title">設定・AI 引擎・雲端同步</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="關閉設定">
            <X size={18} />
          </button>
        </div>

        {/* Appearance */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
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
              <option value="gemini">Google Gemini API（gemini-2.5-flash）</option>
              <option value="openai">OpenAI API（gpt-4o-mini）</option>
            </select>
          </div>

          {settings.aiProvider === 'gemini' && (
            <div className="field">
              <label htmlFor="gemini-key">Gemini API Key（僅存於本機瀏覽器）</label>
              <input
                id="gemini-key"
                type="password"
                className="input"
                placeholder="AIza..."
                value={settings.geminiApiKey}
                onChange={(e) => updateField('geminiApiKey', e.target.value)}
              />
            </div>
          )}

          {settings.aiProvider === 'openai' && (
            <div className="field">
              <label htmlFor="openai-key">OpenAI API Key（僅存於本機瀏覽器）</label>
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

        {/* Supabase Cloud Sync */}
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
            <Cloud size={16} style={{ color: 'var(--cal-accent)' }} /> Supabase 雲端同步（手機／電腦同步）
          </div>
          <div className="field">
            <label htmlFor="sb-url">Supabase Project URL</label>
            <input
              id="sb-url"
              className="input"
              placeholder="https://xxxx.supabase.co"
              value={settings.supabaseUrl}
              onChange={(e) => updateField('supabaseUrl', e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="sb-key">Supabase Anon Key</label>
            <input
              id="sb-key"
              type="password"
              className="input"
              placeholder="eyJhbGciOi..."
              value={settings.supabaseAnonKey}
              onChange={(e) => updateField('supabaseAnonKey', e.target.value)}
            />
          </div>

          {cloudUser ? (
            <div
              style={{
                background: 'var(--surface-subtle)',
                padding: 12,
                borderRadius: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ fontSize: 13 }}>
                已登入雲端帳號：<strong>{cloudUser.email}</strong>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  style={{ flex: 1 }}
                  onClick={handleSyncClick}
                  disabled={syncBusy}
                >
                  <RefreshCw size={14} /> {syncBusy ? '同步中...' : '立即雙向同步'}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleSignOut}>
                  <LogOut size={14} /> 登出
                </button>
              </div>
            </div>
          ) : (
            <form
              onSubmit={handleSignIn}
              style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
            >
              <div className="grid-2">
                <input
                  type="email"
                  className="input"
                  placeholder="Email 帳號"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <input
                  type="password"
                  className="input"
                  placeholder="密碼（至少 6 碼）"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  style={{ flex: 1 }}
                  disabled={authBusy}
                >
                  登入並同步
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleSignUp}
                  disabled={authBusy}
                >
                  註冊新帳號
                </button>
              </div>
            </form>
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
