import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { StickyNote } from 'lucide-react';
import type { CanvasNodeData } from '../../types/domain';

type NoteCard = Node<CanvasNodeData, 'noteCard'>;

export function NoteNode({ data }: NodeProps<NoteCard>) {
  return (
    <article className="w-[248px] rounded-md border border-ink/10 bg-[#fff4bf] p-3 text-ink shadow-soft dark:border-white/10 dark:bg-[#403922] dark:text-panel">
      <Handle type="target" position={Position.Left} />
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <StickyNote size={16} />
        {data.title}
      </div>
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink/75 dark:text-panel/75">{data.body}</p>
      <Handle type="source" position={Position.Right} />
    </article>
  );
}
