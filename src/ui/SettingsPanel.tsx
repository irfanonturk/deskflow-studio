import { useEffect, useState, type ChangeEvent } from 'react';
import { confirm, open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  Bell,
  BellRing,
  Check,
  Clock3,
  DatabaseBackup,
  Download,
  MonitorCog,
  Music2,
  RotateCcw,
  Shield,
  Timer,
  Upload,
  X,
} from 'lucide-react';
import { notifyDeskFlow } from '../lib/notifications';
import { exportBackup, getAppSettings, restoreBackup, saveAppSettings } from '../lib/tauri';
import type { AppSettings } from '../types/domain';

interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
}

const defaults: AppSettings = {
  focusMinutes: 25,
  breakMinutes: 5,
  eyeBreakEnabled: true,
  waterReminderMinutes: 45,
  lanPort: 8080,
  ambience: 'rain',
  ambienceVolume: 35,
};

const ambienceOptions = [
  { value: 'rain', label: 'Yumusak yagmur' },
  { value: 'library', label: 'Sessiz oda' },
  { value: 'white-noise', label: 'Yumusak gurultu' },
  { value: 'fireplace', label: 'Sicak somine' },
  { value: '40hz', label: 'Derin fokus' },
];

function clampNumber(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function SettingsPanel({ open, onClose }: SettingsPanelProps) {
  const [settings, setSettings] = useState<AppSettings>(defaults);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [backupBusy, setBackupBusy] = useState<'export' | 'restore' | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;

    let active = true;
    void getAppSettings().then((value) => {
      if (active) setSettings(value);
    });

    return () => {
      active = false;
    };
  }, [open]);

  if (!open) return null;

  function updateNumber(key: keyof AppSettings, min: number, max: number) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setSaved(false);
      setSettings((current) => ({
        ...current,
        [key]: clampNumber(Number(event.target.value), min, max),
      }));
    };
  }

  async function handleSave() {
    setSaving(true);
    await saveAppSettings(settings);
    setSaving(false);
    setSaved(true);
  }

  async function handleExportBackup() {
    const selected = await openDialog({
      title: 'DeskFlow yedegi icin hedef klasor sec',
      directory: true,
      multiple: false,
      canCreateDirectories: true,
    });

    if (!selected || Array.isArray(selected)) return;

    setBackupBusy('export');
    setBackupMessage(null);
    try {
      const result = await exportBackup(selected);
      setBackupMessage(`Yedek hazir: ${result.backupPath} (${result.snapshotCount} fotograf)`);
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBackupBusy(null);
    }
  }

  async function handleRestoreBackup() {
    const selected = await openDialog({
      title: 'Geri yuklenecek DeskFlow yedek klasorunu sec',
      directory: true,
      multiple: false,
    });

    if (!selected || Array.isArray(selected)) return;

    const approved = await confirm(
      'Bu islem mevcut plan, oturum, ayar ve hata defteri verilerini secilen yedekle degistirecek.',
      {
        title: 'Yedegi geri yukle',
        kind: 'warning',
        okLabel: 'Geri yukle',
        cancelLabel: 'Vazgec',
      },
    );

    if (!approved) return;

    setBackupBusy('restore');
    setBackupMessage(null);
    try {
      const result = await restoreBackup(selected);
      setBackupMessage(`Yedek geri yuklendi: ${result.snapshotCount} fotograf. Uygulama yenileniyor.`);
      window.setTimeout(() => window.location.reload(), 900);
    } catch (error) {
      setBackupMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBackupBusy(null);
    }
  }

  return (
    <div className="absolute inset-0 z-40 bg-ink/35 backdrop-blur-sm dark:bg-black/60" onClick={onClose}>
      <aside
        className="absolute bottom-0 right-0 top-0 flex w-full max-w-[460px] flex-col border-l border-line bg-panel shadow-soft dark:border-white/10 dark:bg-[#171a1f] dark:text-panel"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex h-16 items-center justify-between border-b border-line px-4 dark:border-white/10">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-md bg-ink text-panel dark:bg-panel dark:text-ink">
              <MonitorCog size={18} />
            </div>
            <div>
              <h2 className="text-base font-semibold">Ayarlar</h2>
              <p className="text-xs text-ink/55 dark:text-panel/55">Odak, saglik ve yerel baglanti</p>
            </div>
          </div>
          <button
            className="grid h-9 w-9 place-items-center rounded-md border border-line bg-white dark:border-white/10 dark:bg-white/[0.06]"
            title="Kapat"
            type="button"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4">
          <section className="mb-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Timer size={16} />
              Odak dongusu
            </div>
            <NumberSetting
              label="Varsayilan odak"
              suffix="dk"
              value={settings.focusMinutes}
              min={5}
              max={180}
              step={5}
              onChange={updateNumber('focusMinutes', 5, 180)}
            />
            <NumberSetting
              label="Varsayilan mola"
              suffix="dk"
              value={settings.breakMinutes}
              min={1}
              max={45}
              step={1}
              onChange={updateNumber('breakMinutes', 1, 45)}
            />
          </section>

          <section className="mb-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Bell size={16} />
              Saglik hatirlaticilari
            </div>
            <label className="mb-3 flex items-center justify-between gap-3 rounded-md border border-line bg-panel/70 px-3 py-2 dark:border-white/10 dark:bg-white/[0.04]">
              <span>
                <span className="block text-sm font-medium">20-20-20 goz molasi</span>
                <span className="text-xs text-ink/50 dark:text-panel/50">Uzun odaklarda mola bildirimi</span>
              </span>
              <input
                className="h-5 w-5 accent-moss"
                type="checkbox"
                checked={settings.eyeBreakEnabled}
                onChange={(event) => {
                  setSaved(false);
                  setSettings((current) => ({ ...current, eyeBreakEnabled: event.target.checked }));
                }}
              />
            </label>
            <NumberSetting
              label="Su hatirlatici"
              suffix="dk"
              value={settings.waterReminderMinutes}
              min={15}
              max={180}
              step={5}
              onChange={updateNumber('waterReminderMinutes', 15, 180)}
            />
            <button
              className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md border border-line bg-panel/80 text-sm font-semibold transition hover:bg-panel dark:border-white/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.1]"
              type="button"
              onClick={() =>
                void notifyDeskFlow({
                  title: 'DeskFlow bildirimi',
                  body: 'Saglik ve odak hatirlaticilari hazir.',
                })
              }
            >
              <BellRing size={15} />
              Test bildirimi gonder
            </button>
          </section>

          <section className="mb-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Shield size={16} />
              Yerel ag
            </div>
            <NumberSetting
              label="LAN port"
              suffix="port"
              value={settings.lanPort}
              min={1024}
              max={65535}
              step={1}
              onChange={updateNumber('lanPort', 1024, 65535)}
            />
            <p className="mt-2 text-xs text-ink/50 dark:text-panel/50">
              Port degisikligi uygulamayi yeniden baslatinca uygulanir.
            </p>
          </section>

          <section className="mb-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <DatabaseBackup size={16} />
              Veri guvenligi
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-line bg-panel/80 text-sm font-semibold transition hover:bg-panel disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.1]"
                type="button"
                disabled={backupBusy !== null}
                onClick={() => void handleExportBackup()}
              >
                <Download size={15} />
                {backupBusy === 'export' ? 'Aliniyor' : 'Yedek al'}
              </button>
              <button
                className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-line bg-panel/80 text-sm font-semibold transition hover:bg-panel disabled:opacity-50 dark:border-white/10 dark:bg-white/[0.06] dark:hover:bg-white/[0.1]"
                type="button"
                disabled={backupBusy !== null}
                onClick={() => void handleRestoreBackup()}
              >
                <Upload size={15} />
                {backupBusy === 'restore' ? 'Yukleniyor' : 'Geri yukle'}
              </button>
            </div>
            <p className="mt-2 text-xs text-ink/50 dark:text-panel/50">
              Yedek klasoru veritabani, hata defteri fotograflari ve manifest dosyasini birlikte saklar.
            </p>
            {backupMessage ? (
              <p className="mt-3 rounded-md border border-line bg-panel/70 px-3 py-2 text-xs text-ink/70 dark:border-white/10 dark:bg-white/[0.04] dark:text-panel/70">
                {backupMessage}
              </p>
            ) : null}
          </section>

          <section className="rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
              <Music2 size={16} />
              Ambiyans
            </div>
            <div className="grid grid-cols-2 gap-2">
              {ambienceOptions.map((option) => (
                <button
                  key={option.value}
                  className={[
                    'flex h-10 items-center justify-between gap-2 rounded-md border px-3 text-left text-sm font-semibold transition',
                    settings.ambience === option.value
                      ? 'border-moss bg-moss text-white'
                      : 'border-line bg-panel text-ink/70 hover:border-ink/25 dark:border-white/10 dark:bg-white/[0.06] dark:text-panel/75 dark:hover:border-white/25',
                  ].join(' ')}
                  type="button"
                  onClick={() => {
                    setSaved(false);
                    setSettings((current) => ({ ...current, ambience: option.value }));
                  }}
                >
                  <span className="truncate">{option.label}</span>
                  {settings.ambience === option.value ? <Check size={15} /> : null}
                </button>
              ))}
            </div>
            <div className="mt-3">
              <NumberSetting
                label="Ambiyans sesi"
                suffix="%"
                value={settings.ambienceVolume}
                min={0}
                max={100}
                step={5}
                onChange={updateNumber('ambienceVolume', 0, 100)}
              />
            </div>
            <p className="mt-2 text-xs text-ink/50 dark:text-panel/50">
              Ambiyans ust bardaki muzik dugmesinden acilip kapatilir; sesler tamamen yerelde uretilir.
            </p>
          </section>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line p-4 dark:border-white/10">
          <button
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold dark:border-white/10 dark:bg-white/[0.06]"
            type="button"
            onClick={() => {
              setSaved(false);
              setSettings(defaults);
            }}
          >
            <RotateCcw size={15} />
            Varsayilan
          </button>
          <button
            className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-semibold text-panel disabled:opacity-50 dark:bg-panel dark:text-ink"
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
          >
            <Check size={16} />
            {saving ? 'Kaydediliyor' : saved ? 'Kaydedildi' : 'Kaydet'}
          </button>
        </footer>
      </aside>
    </div>
  );
}

interface NumberSettingProps {
  label: string;
  suffix: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}

function NumberSetting({ label, suffix, value, min, max, step, onChange }: NumberSettingProps) {
  return (
    <label className="mb-3 block last:mb-0">
      <span className="mb-2 flex items-center justify-between text-sm">
        <span className="inline-flex items-center gap-2 font-medium">
          <Clock3 size={14} />
          {label}
        </span>
        <span className="text-ink/55 dark:text-panel/55">
          {value} {suffix}
        </span>
      </span>
      <div className="grid grid-cols-[1fr_84px] gap-3">
        <input
          className="accent-moss"
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={onChange}
        />
        <input
          className="h-10 rounded-md border border-line bg-panel px-2 text-right outline-none dark:border-white/10 dark:bg-white/[0.06]"
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={onChange}
        />
      </div>
    </label>
  );
}
