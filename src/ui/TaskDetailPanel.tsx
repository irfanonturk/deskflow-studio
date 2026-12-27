import { useEffect, useMemo, useState } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import { Archive, BookImage, CheckCircle2, Clock3, Edit3, Play, RotateCcw, Timer, X } from 'lucide-react';
import { isTauri, listQuestionSnapshots, listSpacedReviews, listTaskSessions } from '../lib/tauri';
import type { QuestionSnapshot, SpacedReview, StudySession, Task } from '../types/domain';

interface TaskDetailPanelProps {
  open: boolean;
  task?: Task | null;
  onClose: () => void;
  onStart: (task: Task) => void;
  onDone: (task: Task) => void;
  onArchive: (task: Task) => void;
  onEdit: (task: Task) => void;
  onOpenErrorBook: () => void;
  onOpenMobilePanel: () => void;
}

function imageSource(path: string) {
  return isTauri() && !/^https?:|^data:/i.test(path) ? convertFileSrc(path) : path;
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

function dateLabel(value: string) {
  return new Date(value).toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function progress(task: Task) {
  return Math.max(0, Math.min(100, Math.round((task.actualMinutes / Math.max(task.plannedMinutes, 1)) * 100)));
}

export function TaskDetailPanel({
  open,
  task,
  onClose,
  onStart,
  onDone,
  onArchive,
  onEdit,
  onOpenErrorBook,
  onOpenMobilePanel,
}: TaskDetailPanelProps) {
  const [snapshots, setSnapshots] = useState<QuestionSnapshot[]>([]);
  const [sessions, setSessions] = useState<StudySession[]>([]);
  const [reviews, setReviews] = useState<SpacedReview[]>([]);

  useEffect(() => {
    if (!open || !task) return;
    let active = true;
    void Promise.all([listQuestionSnapshots(true), listTaskSessions(task.id), listSpacedReviews(true)]).then(([nextSnapshots, nextSessions, nextReviews]) => {
      if (!active) return;
      setSnapshots(nextSnapshots.filter((snapshot) => snapshot.taskId === task.id));
      setSessions(nextSessions);
      setReviews(nextReviews.filter((review) => review.taskId === task.id));
    });
    return () => {
      active = false;
    };
  }, [open, task]);

  const totals = useMemo(() => {
    const focusSeconds = sessions.reduce((total, session) => total + session.durationSeconds, 0);
    const pendingReviews = reviews.filter((review) => !review.completedAt).length;
    const completedReviews = reviews.filter((review) => review.completedAt).length;
    return { focusSeconds, pendingReviews, completedReviews };
  }, [reviews, sessions]);

  if (!open || !task) return null;

  const done = task.status === 'done';

  return (
    <aside className="absolute bottom-0 right-0 top-16 z-30 flex w-full max-w-[420px] flex-col border-l border-line bg-panel shadow-soft dark:border-white/10 dark:bg-[#171a1f] dark:text-panel">
      <header className="flex items-start justify-between gap-3 border-b border-line p-4 dark:border-white/10">
        <div className="min-w-0">
          <p className="mb-1 text-xs font-semibold uppercase tracking-normal text-ink/45 dark:text-panel/45">Ders dosyasi</p>
          <h2 className="truncate text-lg font-semibold">{task.title}</h2>
          <p className="mt-1 text-sm text-ink/55 dark:text-panel/55">{task.subject ?? 'Odak blogu'}</p>
        </div>
        <button
          className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-line bg-white dark:border-white/10 dark:bg-white/[0.06]"
          title="Kapat"
          type="button"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto p-4">
        <section className="mb-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
          <div className="mb-3 flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-sm font-semibold">
              <Timer size={15} />
              Ilerleme
            </span>
            <strong>{progress(task)}%</strong>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
            <div className="h-full rounded-full" style={{ width: `${progress(task)}%`, backgroundColor: task.color }} />
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <Metric label="Plan" value={minutesLabel(task.plannedMinutes)} />
            <Metric label="Gercek" value={minutesLabel(task.actualMinutes)} />
            <Metric label="Oturum" value={secondsLabel(totals.focusSeconds)} />
          </div>
        </section>

        <section className="mb-4 grid grid-cols-2 gap-2">
          <button className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-ink px-3 text-sm font-semibold text-panel dark:bg-panel dark:text-ink" type="button" onClick={() => onStart(task)}>
            <Play size={15} />
            Odak baslat
          </button>
          <button className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold dark:border-white/10 dark:bg-white/[0.06]" type="button" onClick={() => onDone(task)}>
            <CheckCircle2 size={15} />
            {done ? 'Planlandi' : 'Tamamlandi'}
          </button>
          <button className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold dark:border-white/10 dark:bg-white/[0.06]" type="button" onClick={() => onEdit(task)}>
            <Edit3 size={15} />
            Duzenle
          </button>
          <button className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold dark:border-white/10 dark:bg-white/[0.06]" type="button" onClick={() => onArchive(task)}>
            <Archive size={15} />
            Arsivle
          </button>
        </section>

        <section className="mb-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="inline-flex items-center gap-2 text-sm font-semibold">
              <BookImage size={15} />
              Hata fotograflari
            </h3>
            <button className="text-xs font-semibold text-ink/55 underline-offset-2 hover:underline dark:text-panel/55" type="button" onClick={onOpenErrorBook}>
              Tumunu ac
            </button>
          </div>
          {snapshots.length > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {snapshots.slice(0, 6).map((snapshot) => (
                <img
                  key={snapshot.id}
                  className="aspect-square rounded-md border border-line object-cover dark:border-white/10"
                  src={imageSource(snapshot.localPath)}
                  alt="Bagli hata fotografi"
                  title={snapshot.reviewState}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-md border border-dashed border-ink/20 p-3 text-sm text-ink/50 dark:border-white/15 dark:text-panel/50">
              <p>Bu derse bagli hata fotografi yok.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className="rounded-md bg-ink px-3 py-2 text-xs font-semibold text-panel dark:bg-panel dark:text-ink" type="button" onClick={onOpenMobilePanel}>
                  Telefonla gonder
                </button>
                <button className="rounded-md border border-line bg-white px-3 py-2 text-xs font-semibold text-ink dark:border-white/10 dark:bg-white/[0.06] dark:text-panel" type="button" onClick={onOpenErrorBook}>
                  Hata Defteri
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="mb-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
          <h3 className="mb-3 inline-flex items-center gap-2 text-sm font-semibold">
            <RotateCcw size={15} />
            Tekrarlar
          </h3>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <Metric label="Bekleyen" value={String(totals.pendingReviews)} />
            <Metric label="Tamamlanan" value={String(totals.completedReviews)} />
          </div>
          <div className="mt-3 space-y-2">
            {reviews.slice(0, 4).map((review) => (
              <div key={review.id} className="flex items-center justify-between gap-3 rounded-md bg-ink/[0.04] px-2 py-2 text-xs dark:bg-white/[0.05]">
                <span>{review.intervalDays}. gun tekrari</span>
                <strong>{review.completedAt ? 'Bitti' : new Date(`${review.scheduledFor.slice(0, 10)}T00:00:00`).toLocaleDateString('tr-TR')}</strong>
              </div>
            ))}
            {reviews.length === 0 ? (
              <div className="rounded-md border border-dashed border-ink/20 p-3 text-sm text-ink/50 dark:border-white/15 dark:text-panel/50">
                <p>Tekrar plani henuz yok.</p>
                <button className="mt-3 rounded-md border border-line bg-white px-3 py-2 text-xs font-semibold text-ink dark:border-white/10 dark:bg-white/[0.06] dark:text-panel" type="button" onClick={onOpenErrorBook}>
                  Hata fotografini coz
                </button>
              </div>
            ) : null}
          </div>
        </section>

        <section className="rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
          <h3 className="mb-3 inline-flex items-center gap-2 text-sm font-semibold">
            <Clock3 size={15} />
            Calisma gecmisi
          </h3>
          <div className="space-y-2">
            {sessions.length > 0 ? (
              sessions.slice(0, 5).map((session) => (
                <div key={session.id} className="flex items-center justify-between gap-3 rounded-md bg-ink/[0.04] px-2 py-2 text-xs dark:bg-white/[0.05]">
                  <span>{dateLabel(session.startedAt)}</span>
                  <strong>{secondsLabel(session.durationSeconds)}</strong>
                </div>
              ))
            ) : (
              <div className="rounded-md border border-dashed border-ink/20 p-3 text-sm text-ink/50 dark:border-white/15 dark:text-panel/50">
                <p>Bu ders icin kayitli oturum yok.</p>
                <button className="mt-3 rounded-md bg-ink px-3 py-2 text-xs font-semibold text-panel dark:bg-panel dark:text-ink" type="button" onClick={() => onStart(task)}>
                  Ilk oturumu baslat
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </aside>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-panel/70 p-2 dark:border-white/10 dark:bg-white/[0.05]">
      <p className="text-ink/45 dark:text-panel/45">{label}</p>
      <strong className="block truncate text-sm">{value}</strong>
    </div>
  );
}
