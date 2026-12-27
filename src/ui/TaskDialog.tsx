import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { BookOpen, Brain, CalendarDays, Check, Clock, Dumbbell, FileQuestion, X } from 'lucide-react';
import type { EnergyLevel, PlannedTaskInput, Task } from '../types/domain';
import { DAY_START_HOUR, formatTime, isoToStartMinutes } from '../lib/scheduleLayout';

interface TaskDialogProps {
  weekStart: string;
  open: boolean;
  initialTask?: Task | null;
  initialDayIndex?: number;
  initialStartMinutes?: number;
  onClose: () => void;
  onSubmit: (input: PlannedTaskInput) => Promise<void>;
}

const colors = ['#b96f4a', '#5f7561', '#2f6f8f', '#8b6f47', '#7b5ea7'];
const days = ['Pazartesi', 'Sali', 'Carsamba', 'Persembe', 'Cuma', 'Cumartesi', 'Pazar'];
const quickDurations = [25, 45, 60, 90];
const quickTimes = [8 * 60, 10 * 60, 13 * 60, 16 * 60, 19 * 60];
const energyOptions: Array<{ value: EnergyLevel; label: string; hint: string }> = [
  { value: 'high', label: 'Yuksek', hint: 'Zor konu' },
  { value: 'medium', label: 'Orta', hint: 'Normal' },
  { value: 'low', label: 'Dusuk', hint: 'Tekrar' },
];
const templates: Array<{
  title: string;
  subject: string;
  plannedMinutes: number;
  energy: EnergyLevel;
  color: string;
  icon: typeof Brain;
}> = [
  { title: 'Konu calismasi', subject: 'Ders', plannedMinutes: 60, energy: 'high', color: colors[2], icon: Brain },
  { title: 'Soru cozumu', subject: 'Test', plannedMinutes: 45, energy: 'medium', color: colors[1], icon: FileQuestion },
  { title: 'Hizli tekrar', subject: 'Tekrar', plannedMinutes: 25, energy: 'low', color: colors[3], icon: BookOpen },
  { title: 'Deneme analizi', subject: 'Hata defteri', plannedMinutes: 90, energy: 'high', color: colors[0], icon: Dumbbell },
];

export function TaskDialog({ weekStart, open, initialTask, initialDayIndex = 0, initialStartMinutes, onClose, onSubmit }: TaskDialogProps) {
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [plannedMinutes, setPlannedMinutes] = useState(45);
  const [dayIndex, setDayIndex] = useState(0);
  const [startMinutes, setStartMinutes] = useState(DAY_START_HOUR * 60);
  const [energy, setEnergy] = useState<EnergyLevel>('medium');
  const [color, setColor] = useState(colors[1]);
  const [saving, setSaving] = useState(false);

  const canSubmit = useMemo(() => title.trim().length >= 2 && plannedMinutes > 0, [plannedMinutes, title]);
  const editing = Boolean(initialTask);

  useEffect(() => {
    if (!open) return;

    setTitle(initialTask?.title ?? '');
    setSubject(initialTask?.subject ?? '');
    setPlannedMinutes(initialTask?.plannedMinutes ?? 45);
    setDayIndex(initialDayIndex);
    setStartMinutes(isoToStartMinutes(initialTask?.startsAt) ?? initialStartMinutes ?? DAY_START_HOUR * 60);
    setEnergy(initialTask?.energy ?? 'medium');
    setColor(initialTask?.color ?? colors[1]);
  }, [initialDayIndex, initialStartMinutes, initialTask, open]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || saving) return;

    setSaving(true);
    await onSubmit({
      title: title.trim(),
      subject: subject.trim() || null,
      plannedMinutes,
      startMinutes,
      energy,
      color,
      weekStart,
      dayIndex,
    });
    setSaving(false);
    onClose();
  }

  function applyTemplate(template: (typeof templates)[number]) {
    if (!title.trim()) setTitle(template.title);
    if (!subject.trim()) setSubject(template.subject);
    setPlannedMinutes(template.plannedMinutes);
    setEnergy(template.energy);
    setColor(template.color);
  }

  return (
    <div className="absolute inset-0 z-40 grid place-items-center bg-ink/35 px-4 backdrop-blur-sm dark:bg-black/55">
      <form className="w-full max-w-xl rounded-md border border-line bg-panel p-4 shadow-soft dark:border-white/10 dark:bg-[#1b1f24] dark:text-panel" onSubmit={handleSubmit}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="grid h-9 w-9 place-items-center rounded-md bg-ink text-panel">
              <CalendarDays size={17} />
            </div>
            <div>
              <h2 className="text-base font-semibold">{editing ? 'Odak blogunu duzenle' : 'Hizli odak ekle'}</h2>
              <p className="text-xs text-ink/55 dark:text-panel/55">{weekStart} haftasi</p>
            </div>
          </div>
          <button className="grid h-9 w-9 place-items-center rounded-md bg-white dark:bg-white/[0.08]" type="button" title="Kapat" onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        {!editing ? (
          <div className="mb-4 grid grid-cols-4 gap-2">
            {templates.map((template) => {
              const Icon = template.icon;
              return (
                <button
                  key={template.title}
                  className="group min-h-[72px] rounded-md border border-line bg-white p-2 text-left transition hover:border-ink/25 hover:bg-ink/5 dark:border-white/10 dark:bg-white/[0.05] dark:hover:border-white/25 dark:hover:bg-white/[0.08]"
                  type="button"
                  onClick={() => applyTemplate(template)}
                >
                  <span className="mb-2 grid h-7 w-7 place-items-center rounded-md text-white" style={{ backgroundColor: template.color }}>
                    <Icon size={14} />
                  </span>
                  <span className="block truncate text-xs font-semibold">{template.title}</span>
                  <span className="mt-0.5 block text-[11px] text-ink/45 dark:text-panel/45">{template.plannedMinutes} dk</span>
                </button>
              );
            })}
          </div>
        ) : null}

        <label className="mb-3 block">
          <span className="mb-1 block text-xs font-medium text-ink/60 dark:text-panel/60">Baslik</span>
          <input
            className="h-11 w-full rounded-md border border-line bg-white px-3 outline-none focus:border-ink dark:border-white/10 dark:bg-white/[0.06] dark:focus:border-panel"
            autoFocus
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Matematik: Fonksiyon denemesi"
          />
        </label>

        <label className="mb-3 block">
          <span className="mb-1 block text-xs font-medium text-ink/60 dark:text-panel/60">Ders / konu</span>
          <input
            className="h-11 w-full rounded-md border border-line bg-white px-3 outline-none focus:border-ink dark:border-white/10 dark:bg-white/[0.06] dark:focus:border-panel"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="TYT Matematik"
          />
        </label>

        <div className="mb-3">
          <span className="mb-1 block text-xs font-medium text-ink/60 dark:text-panel/60">Gun</span>
          <div className="grid grid-cols-7 gap-1">
            {days.map((day, index) => (
              <button
                key={day}
                className={[
                  'h-10 rounded-md border text-xs font-semibold transition',
                  dayIndex === index
                    ? 'border-ink bg-ink text-panel dark:border-panel dark:bg-panel dark:text-ink'
                    : 'border-line bg-white text-ink/70 hover:border-ink/25 dark:border-white/10 dark:bg-white/[0.06] dark:text-panel/70',
                ].join(' ')}
                type="button"
                onClick={() => setDayIndex(index)}
              >
                {day.slice(0, 3)}
              </button>
            ))}
          </div>
        </div>

        <div className="mb-3 grid grid-cols-[1fr_1.2fr] gap-3">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink/60 dark:text-panel/60">Sure</span>
            <div className="flex h-11 items-center rounded-md border border-line bg-white px-3 focus-within:border-ink dark:border-white/10 dark:bg-white/[0.06] dark:focus-within:border-panel">
              <Clock size={16} className="mr-2 text-ink/45" />
              <input
                className="min-w-0 flex-1 bg-transparent outline-none"
                type="number"
                min={5}
                step={5}
                value={plannedMinutes}
                onChange={(event) => setPlannedMinutes(Number(event.target.value))}
              />
              <span className="text-sm text-ink/45 dark:text-panel/45">dk</span>
            </div>
          </label>

          <label className="block">
            <span className="mb-1 block text-xs font-medium text-ink/60 dark:text-panel/60">Baslangic saati</span>
            <div className="flex h-11 items-center rounded-md border border-line bg-white px-3 focus-within:border-ink dark:border-white/10 dark:bg-white/[0.06] dark:focus-within:border-panel">
              <Clock size={16} className="mr-2 text-ink/45" />
              <input
                className="min-w-0 flex-1 bg-transparent outline-none"
                type="time"
                step={900}
                value={formatTime(startMinutes)}
                onChange={(event) => {
                  const [hour, minute] = event.target.value.split(':').map(Number);
                  if (Number.isFinite(hour) && Number.isFinite(minute)) setStartMinutes(hour * 60 + minute);
                }}
              />
            </div>
          </label>
        </div>

        <div className="mb-3 grid grid-cols-5 gap-2">
          {quickTimes.map((minutes) => (
            <button
              key={minutes}
              className={[
                'h-9 rounded-md border text-sm font-semibold transition',
                startMinutes === minutes
                  ? 'border-ink bg-ink text-panel dark:border-panel dark:bg-panel dark:text-ink'
                  : 'border-line bg-white text-ink hover:border-ink/25 dark:border-white/10 dark:bg-white/[0.06] dark:text-panel',
              ].join(' ')}
              type="button"
              onClick={() => setStartMinutes(minutes)}
            >
              {formatTime(minutes)}
            </button>
          ))}
        </div>

        <div className="mb-3 grid grid-cols-4 gap-2">
          {quickDurations.map((minutes) => (
            <button
              key={minutes}
              className={[
                'h-9 rounded-md border text-sm font-semibold transition',
                plannedMinutes === minutes
                  ? 'border-ink bg-ink text-panel dark:border-panel dark:bg-panel dark:text-ink'
                  : 'border-line bg-white text-ink hover:border-ink/25 dark:border-white/10 dark:bg-white/[0.06] dark:text-panel',
              ].join(' ')}
              type="button"
              onClick={() => setPlannedMinutes(minutes)}
            >
              {minutes} dk
            </button>
          ))}
        </div>

        <div className="mb-4 grid grid-cols-[1.4fr_1fr] gap-3">
          <fieldset>
            <legend className="mb-1 text-xs font-medium text-ink/60 dark:text-panel/60">Enerji</legend>
            <div className="grid grid-cols-3 gap-2">
              {energyOptions.map((option) => (
                <button
                  key={option.value}
                  className={[
                    'h-11 rounded-md border px-2 text-left transition',
                    energy === option.value
                      ? 'border-ink bg-ink text-panel dark:border-panel dark:bg-panel dark:text-ink'
                      : 'border-line bg-white text-ink hover:border-ink/25 dark:border-white/10 dark:bg-white/[0.06] dark:text-panel',
                  ].join(' ')}
                  type="button"
                  onClick={() => setEnergy(option.value)}
                >
                  <span className="block text-xs font-semibold">{option.label}</span>
                  <span className="block text-[10px] opacity-60">{option.hint}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-1 text-xs font-medium text-ink/60 dark:text-panel/60">Renk</legend>
            <div className="flex h-11 items-center gap-2 rounded-md border border-line bg-white px-2 dark:border-white/10 dark:bg-white/[0.06]">
              {colors.map((item) => (
                <button
                  key={item}
                  className="grid h-7 w-7 place-items-center rounded-full border border-ink/10"
                  style={{ backgroundColor: item }}
                  type="button"
                  title={item}
                  onClick={() => setColor(item)}
                >
                  {color === item && <Check size={14} className="text-white drop-shadow" />}
                </button>
              ))}
            </div>
          </fieldset>
        </div>

        <div className="mb-4 rounded-md border border-line bg-white/70 px-3 py-2 text-xs text-ink/60 dark:border-white/10 dark:bg-white/[0.04] dark:text-panel/60">
          <strong className="text-ink dark:text-panel">{days[dayIndex]}</strong>
          <span> · {formatTime(startMinutes)} - {formatTime(startMinutes + plannedMinutes)}</span>
          <span> · {plannedMinutes} dk · {energyOptions.find((option) => option.value === energy)?.label}</span>
        </div>

        <button
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-ink px-4 font-semibold text-panel disabled:cursor-not-allowed disabled:opacity-45"
          type="submit"
          disabled={!canSubmit || saving}
        >
          <Check size={17} />
          {saving ? 'Kaydediliyor' : editing ? 'Degisiklikleri kaydet' : 'Tuvale ekle'}
        </button>
      </form>
    </div>
  );
}
