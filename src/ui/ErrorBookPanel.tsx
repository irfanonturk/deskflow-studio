import { useCallback, useEffect, useMemo, useState } from 'react';
import { convertFileSrc } from '@tauri-apps/api/core';
import {
  Archive,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Image,
  LocateFixed,
  Link2,
  Maximize2,
  QrCode,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { isTauri, linkSnapshotToTask, listQuestionSnapshots, setSnapshotReviewState } from '../lib/tauri';
import type { QuestionSnapshot, Task } from '../types/domain';

interface ErrorBookPanelProps {
  open: boolean;
  onClose: () => void;
  onOpenMobilePanel?: () => void;
  tasks?: Task[];
  onRevealSnapshot?: (snapshot: QuestionSnapshot) => void;
  onReviewsChanged?: () => void;
  onCreateSample?: () => Promise<void>;
}

type SnapshotFilter = 'all' | 'today' | 'overdue' | 'upcoming' | 'inbox' | 'reviewing' | 'scheduled' | 'resolved' | 'archived';

const stateLabels: Record<QuestionSnapshot['reviewState'], string> = {
  inbox: 'Bekleyen',
  scheduled: 'Planli',
  reviewing: 'Tekrar',
  resolved: 'Cozuldu',
  archived: 'Arsiv',
};

const filters: Array<{ value: SnapshotFilter; label: string }> = [
  { value: 'all', label: 'Tumu' },
  { value: 'today', label: 'Bugun' },
  { value: 'overdue', label: 'Geciken' },
  { value: 'upcoming', label: 'Yaklasan' },
  { value: 'inbox', label: 'Bekleyen' },
  { value: 'reviewing', label: 'Tekrar' },
  { value: 'scheduled', label: 'Planli' },
  { value: 'resolved', label: 'Cozuldu' },
  { value: 'archived', label: 'Arsiv' },
];
const dayLabels = ['Pzt', 'Sal', 'Car', 'Per', 'Cum', 'Cmt', 'Paz'];

function imageSource(path: string) {
  return isTauri() && !/^https?:|^data:/i.test(path) ? convertFileSrc(path) : path;
}

function snapshotDate(value: string) {
  return new Date(value).toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function dateKey(value = new Date()) {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function dueBucket(snapshot: QuestionSnapshot) {
  if (!snapshot.nextReviewAt || snapshot.reviewState === 'archived') return null;
  const due = snapshot.nextReviewAt.slice(0, 10);
  const today = dateKey();
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  return 'upcoming';
}

function snapshotPlacement(snapshot: QuestionSnapshot) {
  if (!snapshot.weekStart || snapshot.dayIndex == null) return 'Gune baglanmamis';
  const start = new Date(`${snapshot.weekStart}T00:00:00`);
  return `${dayLabels[snapshot.dayIndex] ?? 'Gun'} ${snapshot.dayIndex + 1}. gun - ${start.toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
  })} haftasi`;
}

export function ErrorBookPanel({ open, onClose, onOpenMobilePanel, tasks = [], onRevealSnapshot, onReviewsChanged, onCreateSample }: ErrorBookPanelProps) {
  const [snapshots, setSnapshots] = useState<QuestionSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<SnapshotFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reviewMode, setReviewMode] = useState(false);
  const [reviewIndex, setReviewIndex] = useState(0);

  const filtered = useMemo(() => {
    if (filter === 'all') return snapshots.filter((snapshot) => snapshot.reviewState !== 'archived');
    if (filter === 'today' || filter === 'overdue' || filter === 'upcoming') {
      return snapshots.filter((snapshot) => dueBucket(snapshot) === filter);
    }
    return snapshots.filter((snapshot) => snapshot.reviewState === filter);
  }, [filter, snapshots]);

  const reviewQueue = useMemo(
    () => snapshots.filter((snapshot) => snapshot.reviewState === 'inbox' || snapshot.reviewState === 'reviewing' || snapshot.reviewState === 'scheduled'),
    [snapshots],
  );
  const selected = snapshots.find((snapshot) => snapshot.id === selectedId) ?? null;
  const reviewSnapshot = reviewQueue[Math.min(reviewIndex, Math.max(reviewQueue.length - 1, 0))] ?? null;
  const activePreview = reviewMode ? reviewSnapshot : selected;
  const activeSnapshots = snapshots.filter((snapshot) => snapshot.reviewState !== 'archived');
  const counts = {
    inbox: snapshots.filter((snapshot) => snapshot.reviewState === 'inbox').length,
    reviewing: snapshots.filter((snapshot) => snapshot.reviewState === 'reviewing').length,
    resolved: snapshots.filter((snapshot) => snapshot.reviewState === 'resolved').length,
    archived: snapshots.filter((snapshot) => snapshot.reviewState === 'archived').length,
    dueToday: snapshots.filter((snapshot) => dueBucket(snapshot) === 'today').length,
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const nextSnapshots = await listQuestionSnapshots(true);
      setSnapshots(nextSnapshots);
      if (selectedId && !nextSnapshots.some((snapshot) => snapshot.id === selectedId)) setSelectedId(null);
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  async function updateState(snapshotId: string, reviewState: QuestionSnapshot['reviewState']) {
    await setSnapshotReviewState(snapshotId, reviewState);
    await load();
    if (reviewState === 'resolved') onReviewsChanged?.();
  }

  async function linkToTask(snapshotId: string, taskId: string) {
    if (!taskId) return;
    await linkSnapshotToTask(snapshotId, taskId);
    await load();
  }

  function openReviewMode() {
    setReviewIndex(0);
    setReviewMode(true);
  }

  useEffect(() => {
    if (open) void load();
  }, [load, open]);

  if (!open) return null;

  return (
    <div className="absolute inset-0 z-40 bg-ink/40 backdrop-blur-sm dark:bg-black/60">
      <aside className="absolute bottom-0 right-0 top-0 flex w-full max-w-[680px] flex-col border-l border-line bg-panel shadow-soft dark:border-white/10 dark:bg-[#171a1f] dark:text-panel">
        <header className="flex h-16 items-center justify-between border-b border-line px-4 dark:border-white/10">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-md bg-ink text-panel dark:bg-panel dark:text-ink">
              <Image size={18} />
            </div>
            <div>
              <h2 className="text-base font-semibold">Hata Defteri</h2>
              <p className="text-xs text-ink/55 dark:text-panel/55">
                {activeSnapshots.length} aktif fotograf - {counts.archived} arsiv
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold disabled:opacity-45 dark:border-white/10 dark:bg-white/[0.06]"
              title="Tekrar seansi baslat"
              type="button"
              disabled={reviewQueue.length === 0}
              onClick={openReviewMode}
            >
              <BookOpenCheck size={15} />
              Tekrar
            </button>
            <button
              className="grid h-9 w-9 place-items-center rounded-md border border-line bg-white dark:border-white/10 dark:bg-white/[0.06]"
              title="Yenile"
              type="button"
              onClick={() => void load()}
            >
              <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              className="grid h-9 w-9 place-items-center rounded-md border border-line bg-white dark:border-white/10 dark:bg-white/[0.06]"
              title="Kapat"
              type="button"
              onClick={onClose}
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="border-b border-line px-4 py-3 dark:border-white/10">
          <div className="mb-3 grid grid-cols-4 gap-2 text-xs">
            <SummaryTile label="Bekleyen" value={counts.inbox} />
            <SummaryTile label="Tekrar" value={counts.reviewing} />
            <SummaryTile label="Cozuldu" value={counts.resolved} />
            <SummaryTile label="Bugun" value={counts.dueToday} />
          </div>
          <div className="flex flex-wrap gap-2">
            {filters.map((item) => (
              <button
                key={item.value}
                className={[
                  'rounded-md px-3 py-2 text-xs font-medium transition',
                  filter === item.value
                    ? 'bg-ink text-panel dark:bg-panel dark:text-ink'
                    : 'bg-white text-ink/60 hover:text-ink dark:bg-white/[0.06] dark:text-panel/60 dark:hover:text-panel',
                ].join(' ')}
                type="button"
                onClick={() => setFilter(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {filtered.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {filtered.map((snapshot) => (
                <SnapshotCard
                  key={snapshot.id}
                  snapshot={snapshot}
                  onPreview={() => {
                    setReviewMode(false);
                    setSelectedId(snapshot.id);
                  }}
                  onUpdateState={updateState}
                  onReveal={onRevealSnapshot}
                  onLinkToTask={linkToTask}
                  tasks={tasks}
                />
              ))}
            </div>
          ) : (
            <div className="grid h-full min-h-[380px] place-items-center rounded-md border border-dashed border-ink/20 p-6 text-center dark:border-white/15">
              <div>
                <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-md bg-ink text-panel dark:bg-panel dark:text-ink">
                  <Image size={20} />
                </div>
                <h3 className="text-sm font-semibold">{filter === 'archived' ? 'Arsiv bos' : 'Henuz hata fotografi yok'}</h3>
                <p className="mx-auto mt-2 max-w-[320px] text-sm leading-relaxed text-ink/55 dark:text-panel/55">
                  {filter === 'archived'
                    ? 'Arsivlediginde fotograflar burada saklanir; istediginde tekrar aktif hale getirebilirsin.'
                    : 'Telefon panelinden soru fotografi gonderdiginde burada tekrar kartlari olusur.'}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {onOpenMobilePanel ? (
                    <button
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-ink px-4 text-sm font-semibold text-panel dark:bg-panel dark:text-ink"
                      type="button"
                      onClick={onOpenMobilePanel}
                    >
                      <QrCode size={16} />
                      Telefon panelini ac
                    </button>
                  ) : null}
                  {onCreateSample ? (
                    <button
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-md border border-line bg-white px-4 text-sm font-semibold dark:border-white/10 dark:bg-white/[0.06]"
                      type="button"
                      onClick={() => void onCreateSample()}
                    >
                      <Image size={16} />
                      Ornek hata ekle
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          )}
        </div>
      </aside>

      {activePreview ? (
        <SnapshotPreview
          snapshot={activePreview}
          reviewMode={reviewMode}
          reviewIndex={reviewIndex}
          reviewTotal={reviewQueue.length}
          onClose={() => {
            setSelectedId(null);
            setReviewMode(false);
          }}
          onPrevious={() => setReviewIndex((value) => Math.max(0, value - 1))}
          onNext={() => setReviewIndex((value) => Math.min(reviewQueue.length - 1, value + 1))}
          onUpdateState={updateState}
          onReveal={onRevealSnapshot}
        />
      ) : null}
    </div>
  );
}

function SummaryTile({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border border-line bg-white p-2 dark:border-white/10 dark:bg-white/[0.05]">
      <p className="text-ink/50 dark:text-panel/50">{label}</p>
      <strong className="text-base">{value}</strong>
    </div>
  );
}

function SnapshotCard({
  snapshot,
  onPreview,
  onUpdateState,
  onReveal,
  onLinkToTask,
  tasks,
}: {
  snapshot: QuestionSnapshot;
  onPreview: () => void;
  onUpdateState: (snapshotId: string, reviewState: QuestionSnapshot['reviewState']) => Promise<void>;
  onReveal?: (snapshot: QuestionSnapshot) => void;
  onLinkToTask: (snapshotId: string, taskId: string) => Promise<void>;
  tasks: Task[];
}) {
  return (
    <article className="overflow-hidden rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.05]">
      <button className="block w-full text-left" type="button" onClick={onPreview}>
        <img
          className="h-44 w-full bg-ink/5 object-cover dark:bg-black/20"
          src={imageSource(snapshot.localPath)}
          alt="Hata defteri fotografi"
        />
      </button>
      <div className="p-3">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="truncate text-sm font-semibold">{snapshot.taskTitle ?? 'Derse baglanmamis soru'}</h3>
            <p className="mt-1 text-xs text-ink/50 dark:text-panel/50">{snapshotDate(snapshot.capturedAt)}</p>
            <p className="mt-1 truncate text-xs font-medium text-ink/55 dark:text-panel/55">{snapshotPlacement(snapshot)}</p>
            {snapshot.nextReviewAt ? (
              <p className="mt-1 text-xs font-semibold text-clay">Tekrar: {new Date(`${snapshot.nextReviewAt.slice(0, 10)}T00:00:00`).toLocaleDateString('tr-TR')}</p>
            ) : null}
          </div>
          <span className="rounded bg-ink/8 px-2 py-1 text-xs font-medium dark:bg-white/10">
            {stateLabels[snapshot.reviewState]}
          </span>
        </div>
        {snapshot.caption ? <p className="mb-3 line-clamp-2 text-xs text-ink/55 dark:text-panel/55">{snapshot.caption}</p> : null}
        {!snapshot.taskId && tasks.length > 0 ? (
          <label className="mb-3 flex items-center gap-2 rounded-md border border-line bg-ink/[0.03] px-2 py-2 text-xs font-semibold dark:border-white/10 dark:bg-white/[0.04]">
            <Link2 size={14} />
            <select
              className="min-w-0 flex-1 bg-transparent text-xs outline-none"
              defaultValue=""
              onChange={(event) => void onLinkToTask(snapshot.id, event.target.value)}
            >
              <option value="">Derse bagla</option>
              {tasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="grid grid-cols-4 gap-2">
          <button
            className="inline-flex h-9 items-center justify-center gap-1 rounded-md border border-line bg-white text-xs font-semibold disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.06]"
            type="button"
            disabled={!snapshot.weekStart}
            onClick={() => onReveal?.(snapshot)}
          >
            <LocateFixed size={14} />
            Tuval
          </button>
          <button
            className="inline-flex h-9 items-center justify-center gap-1 rounded-md border border-line bg-white text-xs font-semibold dark:border-white/10 dark:bg-white/[0.06]"
            type="button"
            onClick={() => void onUpdateState(snapshot.id, snapshot.reviewState === 'archived' ? 'inbox' : 'reviewing')}
          >
            <RotateCcw size={14} />
            {snapshot.reviewState === 'archived' ? 'Geri al' : 'Tekrar'}
          </button>
          <button
            className="inline-flex h-9 items-center justify-center gap-1 rounded-md bg-moss px-2 text-xs font-semibold text-white"
            type="button"
            onClick={() => void onUpdateState(snapshot.id, 'resolved')}
          >
            <CheckCircle2 size={14} />
            Cozuldu
          </button>
          <button
            className="inline-flex h-9 items-center justify-center gap-1 rounded-md border border-line bg-white text-xs font-semibold dark:border-white/10 dark:bg-white/[0.06]"
            type="button"
            onClick={() => void onUpdateState(snapshot.id, 'archived')}
          >
            <Archive size={14} />
            Arsiv
          </button>
        </div>
      </div>
    </article>
  );
}

function SnapshotPreview({
  snapshot,
  reviewMode,
  reviewIndex,
  reviewTotal,
  onClose,
  onPrevious,
  onNext,
  onUpdateState,
  onReveal,
}: {
  snapshot: QuestionSnapshot;
  reviewMode: boolean;
  reviewIndex: number;
  reviewTotal: number;
  onClose: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onUpdateState: (snapshotId: string, reviewState: QuestionSnapshot['reviewState']) => Promise<void>;
  onReveal?: (snapshot: QuestionSnapshot) => void;
}) {
  return (
    <section className="absolute inset-y-10 left-8 right-[700px] z-50 hidden min-w-[420px] rounded-md border border-line bg-panel shadow-soft dark:border-white/10 dark:bg-[#171a1f] dark:text-panel xl:flex xl:flex-col">
      <header className="flex h-14 items-center justify-between border-b border-line px-4 dark:border-white/10">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{snapshot.taskTitle ?? 'Derse baglanmamis soru'}</h3>
          <p className="text-xs text-ink/50 dark:text-panel/50">
            {reviewMode ? `${reviewIndex + 1}/${reviewTotal} tekrar` : stateLabels[snapshot.reviewState]} - {snapshotDate(snapshot.capturedAt)}
          </p>
          <p className="text-xs text-ink/45 dark:text-panel/45">{snapshotPlacement(snapshot)}</p>
        </div>
        <button className="grid h-9 w-9 place-items-center rounded-md border border-line bg-white dark:border-white/10 dark:bg-white/[0.06]" type="button" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 items-center justify-center bg-ink/5 p-4 dark:bg-black/20">
        <img className="max-h-full max-w-full rounded-md object-contain shadow-sm" src={imageSource(snapshot.localPath)} alt="Hata defteri buyuk onizleme" />
      </div>
      <footer className="border-t border-line p-4 dark:border-white/10">
        {snapshot.caption ? <p className="mb-3 text-sm text-ink/65 dark:text-panel/65">{snapshot.caption}</p> : null}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {reviewMode ? (
              <>
                <button className="grid h-9 w-9 place-items-center rounded-md border border-line bg-white disabled:opacity-35 dark:border-white/10 dark:bg-white/[0.06]" type="button" disabled={reviewIndex === 0} onClick={onPrevious}>
                  <ChevronLeft size={16} />
                </button>
                <button className="grid h-9 w-9 place-items-center rounded-md border border-line bg-white disabled:opacity-35 dark:border-white/10 dark:bg-white/[0.06]" type="button" disabled={reviewIndex >= reviewTotal - 1} onClick={onNext}>
                  <ChevronRight size={16} />
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-2 text-xs text-ink/50 dark:text-panel/50">
                <Maximize2 size={14} />
                Buyuk onizleme
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold dark:border-white/10 dark:bg-white/[0.06]" type="button" onClick={() => void onUpdateState(snapshot.id, 'reviewing')}>
              <RotateCcw size={15} />
              Tekrar
            </button>
            <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.06]" type="button" disabled={!snapshot.weekStart} onClick={() => onReveal?.(snapshot)}>
              <LocateFixed size={15} />
              Tuval
            </button>
            <button className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-moss px-3 text-sm font-semibold text-white" type="button" onClick={() => void onUpdateState(snapshot.id, 'resolved')}>
              <CheckCircle2 size={15} />
              Cozuldu
            </button>
          </div>
        </div>
      </footer>
    </section>
  );
}
