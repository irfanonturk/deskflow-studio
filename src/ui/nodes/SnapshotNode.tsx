import { convertFileSrc } from '@tauri-apps/api/core';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { Camera, Link2Off } from 'lucide-react';
import { isTauri } from '../../lib/tauri';
import type { CanvasNodeData } from '../../types/domain';

type SnapshotCard = Node<CanvasNodeData, 'snapshotCard'>;

export function SnapshotNode({ data }: NodeProps<SnapshotCard>) {
  const localPath = String(data.meta.localPath ?? data.body ?? '');
  const imageSrc = isTauri() && localPath && !/^https?:|^data:/i.test(localPath) ? convertFileSrc(localPath) : localPath;
  const linked = Boolean(data.taskId ?? data.meta.linkedTaskId);
  const highlighted = Boolean(data.meta.isHighlighted);

  return (
    <article
      className={[
        'w-[260px] rounded-md border bg-panel p-2 shadow-soft transition dark:bg-[#1b1f24] dark:text-panel',
        highlighted ? 'border-skysoft ring-4 ring-skysoft/35 dark:border-moss dark:ring-moss/30' : 'border-ink/10 dark:border-white/10',
      ].join(' ')}
    >
      <Handle type="target" position={Position.Left} />
      <div className="mb-2 flex items-center justify-between gap-2 px-1">
        <span className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold">
          <Camera size={16} />
          <span className="truncate">{data.title}</span>
        </span>
        {linked ? (
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-moss" title="Derse bagli" />
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-clay/12 px-1.5 py-0.5 text-[10px] font-semibold text-clay" title="Derse baglanmamis">
            <Link2Off size={11} />
            bos
          </span>
        )}
      </div>
      {imageSrc ? (
        <img
          className="h-40 w-full rounded-md border border-line object-cover dark:border-white/10"
          src={imageSrc}
          alt="Hata defteri fotografi"
        />
      ) : (
        <div className="grid h-40 place-items-center rounded-md border border-dashed border-line text-xs text-ink/45 dark:border-white/10 dark:text-panel/45">
          Gorsel bekleniyor
        </div>
      )}
      <Handle type="source" position={Position.Right} />
    </article>
  );
}
