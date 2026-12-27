import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { BarChart3, BookImage, CheckCircle2, Clock3, Target, Timer, X } from 'lucide-react';
import { addDays, format } from 'date-fns';
import { getWeeklyReport } from '../lib/tauri';
import type { WeeklyDayReport, WeeklyReport } from '../types/domain';

interface WeeklyReportPanelProps {
  open: boolean;
  weekStart: string;
  onClose: () => void;
}

const dayLabels = ['Pzt', 'Sal', 'Car', 'Per', 'Cum', 'Cmt', 'Paz'];

function clampPercent(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function minutesLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) return `${rest} dk`;
  if (rest === 0) return `${hours} sa`;
  return `${hours} sa ${rest} dk`;
}

function secondsLabel(seconds: number) {
  return minutesLabel(Math.round(seconds / 60));
}

function weekRangeLabel(weekStart: string) {
  const start = new Date(`${weekStart}T00:00:00`);
  const end = addDays(start, 6);
  return `${format(start, 'dd.MM')} - ${format(end, 'dd.MM.yyyy')}`;
}

function bestDay(days: WeeklyDayReport[]) {
  return days.reduce((best, day) => (day.actualMinutes > best.actualMinutes ? day : best), days[0]);
}

function insight(report: WeeklyReport) {
  if (report.totalTasks === 0) return 'Bu haftaya henuz plan eklenmemis. Ilk hedef bir odak blogu acmak.';
  const completion = clampPercent((report.actualMinutes / Math.max(report.plannedMinutes, 1)) * 100);
  if (completion >= 90) return 'Plan ile gercek birbirine cok yakin. Bu tempo korunabilir gorunuyor.';
  if (completion >= 50) return 'Hafta hareketli gecmis. Eksik kalan bloklari daha kucuk parcalara bolmek iyi olabilir.';
  return 'Plan yuksek, gerceklesme dusuk kalmis. Gelecek hafta daha az ama net bloklarla baslamak iyi olur.';
}

export function WeeklyReportPanel({ open, weekStart, onClose }: WeeklyReportPanelProps) {
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;

    let active = true;
    setLoading(true);
    void getWeeklyReport(weekStart)
      .then((value) => {
        if (active) setReport(value);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, weekStart]);

  const best = useMemo(() => (report ? bestDay(report.days) : null), [report]);
  const planCompletion = report ? clampPercent((report.actualMinutes / Math.max(report.plannedMinutes, 1)) * 100) : 0;
  const taskCompletion = report ? clampPercent((report.completedTasks / Math.max(report.totalTasks, 1)) * 100) : 0;
  const maxActual = report ? Math.max(1, ...report.days.map((day) => day.actualMinutes)) : 1;

  if (!open) return null;

  return (
    <div className="absolute inset-0 z-40 bg-ink/35 backdrop-blur-sm dark:bg-black/60" onClick={onClose}>
      <aside
        className="absolute bottom-0 right-0 top-0 flex w-full max-w-[540px] flex-col border-l border-line bg-panel shadow-soft dark:border-white/10 dark:bg-[#171a1f] dark:text-panel"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex h-16 items-center justify-between border-b border-line px-4 dark:border-white/10">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-md bg-ink text-panel dark:bg-panel dark:text-ink">
              <BarChart3 size={18} />
            </div>
            <div>
              <h2 className="text-base font-semibold">Haftalik Rapor</h2>
              <p className="text-xs text-ink/55 dark:text-panel/55">{weekRangeLabel(weekStart)}</p>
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
          {loading || !report ? (
            <div className="grid h-full place-items-center rounded-md border border-dashed border-ink/20 text-sm text-ink/55 dark:border-white/15 dark:text-panel/55">
              Rapor hazirlaniyor.
            </div>
          ) : (
            <>
              <section className="mb-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-normal text-ink/45 dark:text-panel/45">Retrospektif</p>
                    <h3 className="text-lg font-semibold">{planCompletion}% plan gerceklesti</h3>
                  </div>
                  <span className="grid h-10 w-10 place-items-center rounded-md bg-moss text-white">
                    <Target size={18} />
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
                  <div className="h-full rounded-full bg-moss" style={{ width: `${planCompletion}%` }} />
                </div>
                <p className="mt-3 text-sm leading-relaxed text-ink/60 dark:text-panel/60">{insight(report)}</p>
              </section>

              <section className="mb-4 grid grid-cols-2 gap-3">
                <Metric icon={<Target size={15} />} label="Planlanan" value={minutesLabel(report.plannedMinutes)} />
                <Metric icon={<Clock3 size={15} />} label="Gerceklesen" value={minutesLabel(report.actualMinutes)} />
                <Metric icon={<CheckCircle2 size={15} />} label="Gorev tamamlama" value={`${report.completedTasks}/${report.totalTasks} (${taskCompletion}%)`} />
                <Metric icon={<Timer size={15} />} label="Odak seansi" value={secondsLabel(report.focusSeconds)} />
                <Metric icon={<BookImage size={15} />} label="Hata defteri" value={`${report.resolvedSnapshotCount}/${report.snapshotCount} cozuldu`} />
                <Metric icon={<BookImage size={15} />} label="Tekrar" value={`${report.completedReviewCount} tamamlandi`} />
                <Metric icon={<BarChart3 size={15} />} label="En iyi gun" value={best ? `${dayLabels[best.dayIndex]} ${minutesLabel(best.actualMinutes)}` : '-'} />
              </section>

              <section className="rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
                <div className="mb-4 flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Gun dagilimi</h3>
                  <span className="text-xs text-ink/45 dark:text-panel/45">Gerceklesen sure</span>
                </div>
                <div className="grid grid-cols-7 items-end gap-2">
                  {report.days.map((day) => {
                    const height = Math.max(10, Math.round((day.actualMinutes / maxActual) * 112));
                    return (
                      <div key={day.dayIndex} className="text-center">
                        <div className="flex h-32 items-end justify-center rounded-md bg-panel/70 p-1 dark:bg-white/[0.04]">
                          <div
                            className="w-full rounded bg-moss"
                            style={{ height }}
                            title={`${dayLabels[day.dayIndex]} ${minutesLabel(day.actualMinutes)}`}
                          />
                        </div>
                        <p className="mt-2 text-xs font-medium">{dayLabels[day.dayIndex]}</p>
                        <p className="text-[11px] text-ink/45 dark:text-panel/45">{minutesLabel(day.actualMinutes)}</p>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}

function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
      <div className="mb-2 flex items-center gap-2 text-xs font-medium text-ink/45 dark:text-panel/45">
        {icon}
        {label}
      </div>
      <strong className="block truncate text-sm">{value}</strong>
    </div>
  );
}
