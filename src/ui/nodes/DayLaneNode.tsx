import type { Node, NodeProps } from '@xyflow/react';
import { Plus } from 'lucide-react';
import type { CanvasNodeData } from '../../types/domain';
import {
  DAY_END_HOUR,
  DAY_LANE_HEIGHT,
  DAY_LANE_WIDTH,
  DAY_START_HOUR,
  DAY_TOTAL_HOURS,
  HOUR_HEIGHT,
  TIMELINE_START_Y,
  yToStartMinutes,
} from '../../lib/scheduleLayout';

type DayLane = Node<CanvasNodeData, 'dayLane'>;

export function DayLaneNode({ data }: NodeProps<DayLane>) {
  const now = new Date();
  const weekStart = new Date(`${data.weekStart}T00:00:00`);
  const laneDate = new Date(weekStart);
  laneDate.setDate(weekStart.getDate() + Number(data.dayIndex ?? 0));
  const isToday = laneDate.toDateString() === now.toDateString();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const showNowLine = isToday && nowMinutes >= DAY_START_HOUR * 60 && nowMinutes <= DAY_END_HOUR * 60;
  const nowTop = TIMELINE_START_Y - 80 + ((nowMinutes - DAY_START_HOUR * 60) / 60) * HOUR_HEIGHT;
  const freeLayout = Boolean(data.meta.freeLayout);
  const dayIndex = Number(data.dayIndex ?? 0);

  function addTaskAt(startMinutes?: number) {
    window.dispatchEvent(
      new CustomEvent('deskflow:add-task-day', {
        detail: {
          dayIndex,
          startMinutes,
        },
      }),
    );
  }

  return (
    <section
      className={[
        'relative rounded-md border p-3 shadow-[0_18px_45px_rgba(18,20,23,0.10)] transition dark:text-panel',
        isToday
          ? 'border-moss/65 bg-moss/[0.09] ring-1 ring-moss/25 dark:border-moss/50 dark:bg-moss/[0.08]'
          : 'border-line bg-white/55 dark:border-white/10 dark:bg-white/[0.04]',
      ].join(' ')}
      style={{ width: DAY_LANE_WIDTH, height: DAY_LANE_HEIGHT }}
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest('button')) return;
        const rect = event.currentTarget.getBoundingClientRect();
        const localY = event.clientY - rect.top + 80;
        window.dispatchEvent(
          new CustomEvent('deskflow:add-task-day', {
            detail: {
              dayIndex,
              startMinutes: yToStartMinutes(localY),
            },
          }),
        );
      }}
    >
      <div className="pointer-events-none absolute -right-9 top-0 h-full w-px bg-ink/10 dark:bg-white/10" />
      <div className="pointer-events-none absolute -right-12 top-1/2 h-24 w-px -translate-y-1/2 bg-gradient-to-b from-transparent via-moss/55 to-transparent" />
      <header className="mb-3 flex items-center justify-between rounded-md border border-ink/5 bg-panel/62 px-2.5 py-2 dark:border-white/10 dark:bg-[#171a1f]/72">
        <div className="flex items-center gap-2">
          <div>
            <h2 className="text-sm font-semibold">{data.title}</h2>
            <p className="mt-0.5 text-[10px] font-medium text-ink/38 dark:text-panel/38">
              {freeLayout ? 'Serbest tasinabilir' : 'Saat cizelgesi'}
            </p>
          </div>
          <span className={['h-2 w-2 rounded-full', isToday ? 'bg-clay' : 'bg-moss'].join(' ')} />
        </div>
        <button
          className="nodrag grid h-7 w-7 place-items-center rounded-md border border-line bg-white/75 text-ink/65 transition hover:border-ink/25 hover:text-ink dark:border-white/10 dark:bg-white/[0.06] dark:text-panel/65 dark:hover:text-panel"
          title="Bu güne odak blogu ekle"
          type="button"
          onClick={() => addTaskAt()}
        >
          <Plus size={14} />
        </button>
      </header>
      <p className="mb-2 rounded-md bg-ink/5 px-2 py-1 text-[10px] font-semibold text-ink/38 dark:bg-white/[0.04] dark:text-panel/38">
        Saate tikla veya cift tikla, ders ekle
      </p>
      <div className="text-[10px] uppercase tracking-normal text-ink/42 dark:text-panel/42">
        {Array.from({ length: DAY_TOTAL_HOURS }, (_, i) => (
          <button
            key={i}
            className="nodrag nopan group relative block w-full border-t border-dashed border-ink/[0.095] pt-1 text-left transition hover:border-moss/45 hover:bg-moss/[0.045] dark:border-white/[0.09] dark:hover:bg-moss/[0.06]"
            style={{ height: HOUR_HEIGHT }}
            type="button"
            title={`${(DAY_START_HOUR + i).toString().padStart(2, '0')}:00 saatine ders ekle`}
            onClick={() => addTaskAt((DAY_START_HOUR + i) * 60)}
          >
            <span className="inline-flex rounded bg-panel/70 px-1.5 py-0.5 transition group-hover:bg-moss group-hover:text-white dark:bg-[#171a1f]/80">
              {(DAY_START_HOUR + i).toString().padStart(2, '0')}:00
            </span>
          </button>
        ))}
      </div>
      {showNowLine && (
        <div className="pointer-events-none absolute left-3 right-3 z-10" style={{ top: nowTop }}>
          <div className="h-px bg-clay shadow-[0_0_14px_rgba(185,111,74,0.65)]" />
          <span className="absolute -top-2 left-0 rounded bg-clay px-1.5 py-0.5 text-[10px] font-semibold text-white">simdi</span>
        </div>
      )}
    </section>
  );
}
