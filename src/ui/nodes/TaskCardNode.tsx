import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { AlertTriangle, Archive, Bolt, BookImage, CheckCircle2, Clock3, GripHorizontal, Pencil, Play, Timer } from 'lucide-react';
import type { CanvasNodeData, EnergyLevel, TaskStatus } from '../../types/domain';
import { startTaskTimer } from '../../lib/tauri';
import { DAY_LANE_WIDTH } from '../../lib/scheduleLayout';
import { useCanvasStore } from '../../stores/canvasStore';
import { useTimerStore } from '../../stores/timerStore';

const energyLabels: Record<EnergyLevel, string> = {
  low: 'Düşük',
  medium: 'Orta',
  high: 'Yüksek',
};

const statusLabels: Record<TaskStatus, string> = {
  planned: 'Planlandi',
  active: 'Aktif',
  paused: 'Durakladi',
  done: 'Tamamlandi',
  archived: 'Arsiv',
};

type TaskCard = Node<CanvasNodeData, 'taskCard'>;

export function TaskCardNode({ data }: NodeProps<TaskCard>) {
  const { timer, start } = useTimerStore();
  const taskId = data.taskId ?? data.id;
  const meta = data.meta as {
    plannedMinutes?: number;
    actualMinutes?: number;
    energy?: EnergyLevel;
    status?: TaskStatus;
    scheduleLabel?: string;
    displayHeight?: number;
    hasConflict?: boolean;
    snapshotCount?: number;
    isHighlighted?: boolean;
    stackIndex?: number;
    stackCount?: number;
  };
  const plannedMinutes = meta.plannedMinutes ?? 0;
  const actualMinutes = meta.actualMinutes ?? 0;
  const progress = Math.max(0, Math.min(100, Math.round((actualMinutes / Math.max(plannedMinutes, 1)) * 100)));
  const active = timer.taskId === taskId && timer.state !== 'idle';
  const { archiveTask, load, markTaskStatus } = useCanvasStore();
  const done = meta.status === 'done';
  const hasConflict = Boolean(meta.hasConflict);
  const isHighlighted = Boolean(meta.isHighlighted);
  const snapshotCount = Number(meta.snapshotCount ?? 0);
  const remainingMinutes = Math.max(plannedMinutes - actualMinutes, 0);
  const stackIndex = Number(meta.stackIndex ?? 0);
  const stackCount = Number(meta.stackCount ?? 1);

  async function handleStartFocus() {
    start(taskId, data.title, 'pomodoro', Math.max(plannedMinutes, 25) * 60);
    await startTaskTimer(taskId);
    await load();
  }

  return (
    <article
      className={[
        'relative cursor-grab overflow-visible rounded-md border bg-panel shadow-soft transition active:cursor-grabbing dark:bg-[#1b1f24] dark:text-panel',
        isHighlighted
          ? 'border-skysoft ring-4 ring-skysoft/35 dark:border-moss dark:ring-moss/30'
          : hasConflict
          ? 'border-clay ring-2 ring-clay/25'
          : active
            ? 'border-skysoft ring-2 ring-skysoft/40 dark:border-moss dark:ring-moss/30'
            : 'border-ink/10 dark:border-white/10',
      ].join(' ')}
      style={{ minHeight: Number(meta.displayHeight ?? 126), width: DAY_LANE_WIDTH - 24 }}
    >
      <div className="pointer-events-none absolute -left-8 top-8 flex items-center" title="Saat satirina bagli">
        <span className="h-2.5 w-2.5 rounded-full border-2 border-panel bg-moss shadow-[0_0_0_3px_rgba(95,117,97,0.20)] dark:border-[#1b1f24]" />
        <span className="h-px w-5 bg-moss/75" />
        <span className="h-2 w-2 rotate-45 border-r border-t border-moss/75" />
      </div>
      <Handle
        className="!h-4 !w-4 !border-2 !border-panel !bg-moss shadow-[0_0_0_4px_rgba(95,117,97,0.22)] dark:!border-[#1b1f24]"
        type="target"
        position={Position.Left}
      />
      <div className="h-1.5" style={{ backgroundColor: data.color }} />

      <div className="p-3">
      <div className="mb-2 flex items-center justify-between rounded-md bg-ink/[0.035] px-2 py-1 text-[10px] font-semibold text-ink/38 dark:bg-white/[0.04] dark:text-panel/38">
        <span className="inline-flex items-center gap-1">
          <GripHorizontal size={13} />
          Sürükle: gün / saat değiştir
        </span>
        <span>{meta.scheduleLabel ?? 'Saat yok'}</span>
      </div>
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold text-ink/45 dark:text-panel/45">
            <Clock3 size={12} />
            <span>{meta.scheduleLabel ?? 'Saat yok'}</span>
            {hasConflict ? (
              <span className="inline-flex items-center gap-1 rounded bg-clay/12 px-1.5 py-0.5 text-[10px] text-clay" title="Saat cakismasi">
                <AlertTriangle size={11} />
                cakisma
              </span>
            ) : null}
            {stackIndex > 0 ? (
              <span className="rounded bg-skysoft/15 px-1.5 py-0.5 text-[10px] text-skysoft dark:text-moss" title="Ayni saatte baska blok var">
                ust uste
              </span>
            ) : null}
            {stackCount > 1 ? (
              <span className="rounded bg-ink/7 px-1.5 py-0.5 text-[10px] text-ink/55 dark:bg-white/[0.07] dark:text-panel/60" title="Bu saate bagli ders sayisi">
                {stackCount} ders
              </span>
            ) : null}
          </div>
          <h3 className="line-clamp-2 text-sm font-semibold leading-snug">{data.title}</h3>
          {data.body && <p className="mt-1 line-clamp-1 text-xs text-ink/55 dark:text-panel/55">{data.body}</p>}
        </div>
        <button
          className="nodrag grid h-9 w-9 shrink-0 place-items-center rounded-md bg-ink text-panel transition hover:scale-[1.03] dark:bg-panel dark:text-ink"
          title="Bu blokla odaklan"
          onClick={() => void handleStartFocus()}
        >
          <Play size={15} />
        </button>
      </div>

      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="rounded-md bg-ink/5 px-2 py-1 text-[11px] font-semibold text-ink/60 dark:bg-white/[0.06] dark:text-panel/60">
          {energyLabels[meta.energy ?? 'medium']} enerji
        </span>
        <span className="rounded-md bg-ink/5 px-2 py-1 text-[11px] font-semibold text-ink/60 dark:bg-white/[0.06] dark:text-panel/60">
          {statusLabels[meta.status ?? 'planned']}
        </span>
        {remainingMinutes > 0 ? (
          <span className="rounded-md bg-ink/5 px-2 py-1 text-[11px] font-semibold text-ink/60 dark:bg-white/[0.06] dark:text-panel/60">
            {remainingMinutes} dk kaldi
          </span>
        ) : null}
      </div>

      {snapshotCount > 0 ? (
        <div className="mb-2 inline-flex items-center gap-1 rounded-md border border-clay/25 bg-clay/10 px-2 py-1 text-[11px] font-semibold text-clay dark:border-clay/35 dark:bg-clay/15">
          <BookImage size={12} />
          {snapshotCount} hata fotografi
        </div>
      ) : null}

      <div className="mb-3">
        <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-ink/45 dark:text-panel/45">
          <span>{actualMinutes} dk gercek / {plannedMinutes} dk plan</span>
          <span>{progress}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
          <div className="h-full rounded-full" style={{ width: `${progress}%`, backgroundColor: data.color }} />
        </div>
      </div>

      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1 text-xs text-ink/60 dark:text-panel/60">
          {done ? <CheckCircle2 size={13} /> : <Bolt size={13} />}
          {done ? 'Tamamlandi' : active ? 'Odak aktif' : 'Hazir'}
        </span>
        <div className="flex items-center gap-1">
          <button
            className="nodrag grid h-8 w-8 place-items-center rounded-md border border-line bg-white text-ink transition hover:border-ink/25 dark:border-white/10 dark:bg-white/[0.06] dark:text-panel"
            title="Duzenle"
            onClick={() => window.dispatchEvent(new CustomEvent('deskflow:edit-task', { detail: { taskId } }))}
          >
            <Pencil size={14} />
          </button>
          <button
            className="nodrag grid h-8 w-8 place-items-center rounded-md border border-line bg-white text-ink transition hover:border-ink/25 dark:border-white/10 dark:bg-white/[0.06] dark:text-panel"
            title={done ? 'Planlandi yap' : 'Tamamlandi yap'}
            onClick={() => void markTaskStatus(taskId, done ? 'planned' : 'done')}
          >
            <CheckCircle2 size={14} />
          </button>
          <button
            className="nodrag grid h-8 w-8 place-items-center rounded-md border border-line bg-white text-ink transition hover:border-clay/50 dark:border-white/10 dark:bg-white/[0.06] dark:text-panel"
            title="Arsivle"
            onClick={() => void archiveTask(taskId)}
          >
            <Archive size={14} />
          </button>
          <button
            className="nodrag grid h-8 w-8 place-items-center rounded-md border border-line bg-white text-ink transition hover:border-ink/25 dark:border-white/10 dark:bg-white/[0.06] dark:text-panel"
            title="Odak baslat"
            onClick={() => void handleStartFocus()}
          >
            <Timer size={14} />
          </button>
        </div>
      </div>
      </div>
      <Handle
        className="!h-4 !w-4 !border-2 !border-panel !bg-moss shadow-[0_0_0_4px_rgba(95,117,97,0.22)] dark:!border-[#1b1f24]"
        type="source"
        position={Position.Right}
      />
    </article>
  );
}
