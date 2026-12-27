import { create } from 'zustand';
import { addDays, format, startOfWeek } from 'date-fns';
import { addEdge, applyNodeChanges, MarkerType, type Connection, type Edge, type Node, type NodeChange, type Viewport } from '@xyflow/react';
import type { CanvasEdgeRecord, CanvasNodeData, CanvasNodeRecord, PlannedTaskInput, Task, TaskStatus } from '../types/domain';
import {
  archiveTask as archiveTaskCommand,
  createCanvasEdge,
  createPlannedTask,
  listCanvasEdges,
  listCanvasNodes,
  listTasks,
  rescheduleTaskNode,
  setTaskStatus,
  updateCanvasNodePosition,
  updateTask as updateTaskCommand,
} from '../lib/tauri';
import {
  dayColumn,
  formatTimeRange,
  isoToDayIndex,
  isoToStartMinutes,
  positionToSchedule,
  scheduleToPosition,
  taskHeight,
  weekFitViewport,
  yToStartMinutes,
} from '../lib/scheduleLayout';

interface CanvasStore {
  weekStart: string;
  nodes: Node<CanvasNodeData>[];
  edges: Edge[];
  viewport: Viewport;
  tasks: Task[];
  freeLayout: boolean;
  laneOffsets: Record<string, { x: number; y: number }>;
  highlightedNodeId?: string | null;
  load: () => Promise<void>;
  goToPreviousWeek: () => Promise<void>;
  goToNextWeek: () => Promise<void>;
  goToCurrentWeek: () => Promise<void>;
  revealNode: (weekStart: string, nodeId: string, dayIndex?: number | null) => Promise<void>;
  addMobileNote: (id: string, body: string) => void;
  addMobileSnapshot: (id: string, path: string) => void;
  onNodesChange: (changes: NodeChange<Node<CanvasNodeData>>[]) => void;
  createTask: (input: PlannedTaskInput) => Promise<void>;
  updateTask: (taskId: string, input: PlannedTaskInput) => Promise<void>;
  markTaskStatus: (taskId: string, status: Exclude<TaskStatus, 'archived'>) => Promise<void>;
  archiveTask: (taskId: string) => Promise<void>;
  persistNodePosition: (nodeId: string, x: number, y: number) => Promise<void>;
  addDependencyEdge: (connection: Connection) => Promise<void>;
  fitWeekToView: () => void;
  toggleFreeLayout: () => void;
  resetWeekLayout: () => Promise<void>;
  setViewport: (viewport: Viewport) => void;
}

const currentWeekStart = format(startOfWeek(new Date(), { weekStartsOn: 1 }), 'yyyy-MM-dd');
const dayLabels = ['Pzt', 'Sal', 'Car', 'Per', 'Cum', 'Cmt', 'Paz'];
const initialViewport: Viewport = weekFitViewport();

function laneLayoutKey(weekStart: string) {
  return `deskflow.laneOffsets.${weekStart}`;
}

function readLaneOffsets(weekStart: string): Record<string, { x: number; y: number }> {
  if (typeof window === 'undefined') return {};
  try {
    return JSON.parse(window.localStorage.getItem(laneLayoutKey(weekStart)) ?? '{}') as Record<string, { x: number; y: number }>;
  } catch {
    return {};
  }
}

function writeLaneOffsets(weekStart: string, offsets: Record<string, { x: number; y: number }>) {
  if (typeof window === 'undefined') return;
  if (Object.keys(offsets).length === 0) {
    window.localStorage.removeItem(laneLayoutKey(weekStart));
    return;
  }
  window.localStorage.setItem(laneLayoutKey(weekStart), JSON.stringify(offsets));
}

function parseMeta(record?: CanvasNodeRecord) {
  if (!record?.metadata) return {};
  try {
    return JSON.parse(record.metadata) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function shiftWeek(weekStart: string, days: number) {
  return format(addDays(new Date(`${weekStart}T00:00:00`), days), 'yyyy-MM-dd');
}

function focusViewportFor(x: number, y: number, zoom = 0.96): Viewport {
  return {
    x: Math.round(520 - x * zoom),
    y: Math.round(190 - y * zoom),
    zoom,
  };
}

function withHighlight(nodes: Node<CanvasNodeData>[], highlightedNodeId?: string | null) {
  if (!highlightedNodeId) return nodes;
  return nodes.map((node) => ({
    ...node,
    data: {
      ...node.data,
      meta: {
        ...node.data.meta,
        isHighlighted: node.id === highlightedNodeId,
      },
    },
  }));
}

function taskToNode(
  task: Task,
  index: number,
  weekStart: string,
  savedNode: CanvasNodeRecord,
  snapshotCount = 0,
): Node<CanvasNodeData> {
  const taskDayIndex = isoToDayIndex(weekStart, task.startsAt);
  const dayIndex = taskDayIndex ?? savedNode?.dayIndex ?? index % 7;
  const startMinutes = isoToStartMinutes(task.startsAt) ?? (savedNode ? yToStartMinutes(savedNode.y) : null);
  const pos = dayColumn(dayIndex);
  const meta = parseMeta(savedNode);
  const position = {
    x: savedNode?.x ?? pos.x + 12,
    y: savedNode?.y ?? (startMinutes == null ? pos.y + 92 + Math.floor(index / 7) * 180 : scheduleToPosition(dayIndex, startMinutes).y),
  };
  return {
    id: savedNode.id,
    type: 'taskCard',
    position,
    data: {
      id: savedNode.id,
      kind: 'task',
      taskId: task.id,
      weekStart,
      dayIndex,
      title: task.title,
      body: task.subject,
      color: savedNode?.color ?? task.color,
      meta: {
        ...meta,
        plannedMinutes: task.plannedMinutes,
        actualMinutes: task.actualMinutes,
        energy: task.energy,
        status: task.status,
        startsAt: task.startsAt,
        endsAt: task.endsAt,
        startMinutes,
        scheduleLabel: formatTimeRange(startMinutes, task.plannedMinutes),
        displayHeight: taskHeight(task.plannedMinutes),
        snapshotCount,
      },
    },
  };
}

function noteToNode(record: CanvasNodeRecord, weekStart: string): Node<CanvasNodeData> {
  return {
    id: record.id,
    type: record.kind === 'snapshot' ? 'snapshotCard' : 'noteCard',
    position: { x: record.x, y: record.y },
    data: {
      id: record.id,
      kind: record.kind,
      taskId: record.taskId,
      weekStart: record.weekStart ?? weekStart,
      dayIndex: record.dayIndex,
      title: record.title,
      body: record.body,
      color: record.color,
      meta: parseMeta(record),
    },
  };
}

function edgeRecordToEdge(record: CanvasEdgeRecord): Edge {
  return {
    id: record.id,
    source: record.sourceNodeId,
    target: record.targetNodeId,
    type: 'smoothstep',
    animated: record.kind === 'dependency',
    markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
    style: { stroke: '#8aa18c', strokeWidth: 2 },
    data: {
      id: record.id,
      source: record.sourceNodeId,
      target: record.targetNodeId,
      kind: record.kind,
    },
  };
}

function floatingNode(kind: 'note' | 'snapshot', id: string, body: string, weekStart: string): Node<CanvasNodeData> {
  const index = Math.floor(Math.random() * 4);
  return {
    id,
    type: kind === 'snapshot' ? 'snapshotCard' : 'noteCard',
    position: { x: 120 + index * 32, y: 160 + index * 28 },
    data: {
      id,
      kind,
      weekStart,
      dayIndex: null,
      title: kind === 'snapshot' ? 'Hata Defteri' : 'Telefon Notu',
      body,
      color: kind === 'snapshot' ? '#b96f4a' : '#b9d7df',
      meta: kind === 'snapshot' ? { localPath: body } : { source: 'mobile-web' },
    },
  };
}

function weekLaneNodes(
  weekStart: string,
  laneOffsets: Record<string, { x: number; y: number }> = {},
  freeLayout = false,
): Node<CanvasNodeData>[] {
  return dayLabels.map((label, dayIndex) => ({
    id: `lane-${dayIndex}`,
    type: 'dayLane',
    draggable: freeLayout,
    selectable: freeLayout,
    position: laneOffsets[String(dayIndex)] ?? dayColumn(dayIndex),
    data: {
      id: `lane-${dayIndex}`,
      kind: 'review',
      weekStart,
      dayIndex,
      title: `${label} ${format(addDays(new Date(`${weekStart}T00:00:00`), dayIndex), 'dd.MM')}`,
      color: '#ded8cf',
      meta: { freeLayout },
    },
  }));
}

function annotateConflicts(nodes: Node<CanvasNodeData>[]) {
  const taskNodes = nodes.filter((node) => node.data.kind === 'task');
  const conflicts = new Set<string>();

  for (let index = 0; index < taskNodes.length; index += 1) {
    const current = taskNodes[index];
    const currentStart = Number(current.data.meta.startMinutes);
    const currentDuration = Number(current.data.meta.plannedMinutes ?? 0);
    if (!Number.isFinite(currentStart) || currentDuration <= 0) continue;

    for (let otherIndex = index + 1; otherIndex < taskNodes.length; otherIndex += 1) {
      const other = taskNodes[otherIndex];
      if (Number(current.data.dayIndex ?? -1) !== Number(other.data.dayIndex ?? -2)) continue;

      const otherStart = Number(other.data.meta.startMinutes);
      const otherDuration = Number(other.data.meta.plannedMinutes ?? 0);
      if (!Number.isFinite(otherStart) || otherDuration <= 0) continue;

      const overlaps = currentStart < otherStart + otherDuration && otherStart < currentStart + currentDuration;
      if (overlaps) {
        conflicts.add(current.id);
        conflicts.add(other.id);
      }
    }
  }

  if (conflicts.size === 0) return nodes;

  return nodes.map((node) => {
    if (!conflicts.has(node.id)) return node;
    return {
      ...node,
      data: {
        ...node.data,
        meta: {
          ...node.data.meta,
          hasConflict: true,
        },
      },
    };
  });
}

function offsetStackedTaskNodes(nodes: Node<CanvasNodeData>[]) {
  const seen = new Map<string, number>();
  const groups = new Map<string, number>();

  for (const node of nodes) {
    if (node.data.kind !== 'task') continue;

    const dayIndex = Number(node.data.dayIndex ?? -1);
    const startMinutes = Number(node.data.meta.startMinutes);
    if (!Number.isFinite(dayIndex) || !Number.isFinite(startMinutes)) continue;

    const key = `${dayIndex}:${startMinutes}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }

  return nodes.map((node) => {
    if (node.data.kind !== 'task') return node;

    const dayIndex = Number(node.data.dayIndex ?? -1);
    const startMinutes = Number(node.data.meta.startMinutes);
    if (!Number.isFinite(dayIndex) || !Number.isFinite(startMinutes)) return node;

    const key = `${dayIndex}:${startMinutes}`;
    const count = seen.get(key) ?? 0;
    const groupCount = groups.get(key) ?? 1;
    seen.set(key, count + 1);
    if (count === 0) {
      if (groupCount <= 1) return node;
      return {
        ...node,
        data: {
          ...node.data,
          meta: {
            ...node.data.meta,
            hasConflict: true,
            stackCount: groupCount,
          },
        },
      };
    }

    const offset = Math.min(count, 3) * 24;
    return {
      ...node,
      position: {
        x: node.position.x + offset,
        y: node.position.y + offset,
      },
      data: {
        ...node.data,
        meta: {
          ...node.data.meta,
          hasConflict: true,
          stackIndex: count,
          stackCount: groupCount,
        },
      },
    };
  });
}

export const useCanvasStore = create<CanvasStore>((set, get) => ({
  weekStart: currentWeekStart,
  nodes: weekLaneNodes(currentWeekStart),
  edges: [],
  viewport: initialViewport,
  tasks: [],
  freeLayout: false,
  laneOffsets: readLaneOffsets(currentWeekStart),
  highlightedNodeId: null,
  load: async () => {
    const weekStart = get().weekStart;
    const laneOffsets = readLaneOffsets(weekStart);
    const freeLayout = get().freeLayout;
    const [tasks, savedNodes, savedEdges] = await Promise.all([listTasks(), listCanvasNodes(weekStart), listCanvasEdges(weekStart)]);
    const taskNodes = new Map(savedNodes.filter((node) => node.kind === 'task' && node.taskId).map((node) => [node.taskId, node]));
    const weekTasks = tasks.filter((task) => taskNodes.has(task.id));
    const nonTaskNodes = savedNodes.filter((node) => node.kind !== 'task').map((node) => noteToNode(node, weekStart));
    const snapshotCounts = new Map<string, number>();
    for (const node of savedNodes) {
      if (node.kind !== 'snapshot' || !node.taskId) continue;
      snapshotCounts.set(node.taskId, (snapshotCounts.get(node.taskId) ?? 0) + 1);
    }

    const visualNodes = offsetStackedTaskNodes([
      ...weekLaneNodes(weekStart, laneOffsets, freeLayout),
      ...weekTasks.map((task, index) =>
        taskToNode(task, index, weekStart, taskNodes.get(task.id)!, snapshotCounts.get(task.id) ?? 0),
      ),
      ...nonTaskNodes,
    ]);

    set({
      laneOffsets,
      tasks: weekTasks,
      nodes: withHighlight(annotateConflicts(visualNodes), get().highlightedNodeId),
      edges: savedEdges.map(edgeRecordToEdge),
    });
  },
  goToPreviousWeek: async () => {
    set((state) => ({
      weekStart: shiftWeek(state.weekStart, -7),
      viewport: { ...initialViewport, zoom: state.viewport.zoom },
    }));
    await get().load();
  },
  goToNextWeek: async () => {
    set((state) => ({
      weekStart: shiftWeek(state.weekStart, 7),
      viewport: { ...initialViewport, zoom: state.viewport.zoom },
    }));
    await get().load();
  },
  goToCurrentWeek: async () => {
    set((state) => ({
      weekStart: currentWeekStart,
      viewport: { ...initialViewport, zoom: state.viewport.zoom },
    }));
    await get().load();
  },
  revealNode: async (weekStart, nodeId, dayIndex) => {
    set({
      weekStart,
      highlightedNodeId: nodeId,
      viewport: focusViewportFor(dayColumn(dayIndex ?? 0).x + 12, 160),
    });
    await get().load();
    const node = get().nodes.find((item) => item.id === nodeId);
    if (node) {
      set({ viewport: focusViewportFor(node.position.x, node.position.y) });
    }
  },
  onNodesChange: (changes) =>
    set((state) => ({
      nodes: applyNodeChanges(changes, state.nodes),
    })),
  addMobileNote: (id, body) =>
    set((state) => {
      if (state.nodes.some((node) => node.id === id)) return state;
      return { nodes: [...state.nodes, floatingNode('note', id, body, state.weekStart)] };
    }),
  addMobileSnapshot: (id, path) =>
    set((state) => {
      if (state.nodes.some((node) => node.id === id)) return state;
      return { nodes: [...state.nodes, floatingNode('snapshot', id, path, state.weekStart)] };
    }),
  createTask: async (input) => {
    const pos = scheduleToPosition(input.dayIndex, input.startMinutes);
    await createPlannedTask({
      ...input,
      x: pos.x,
      y: pos.y,
    });
    await get().load();
  },
  updateTask: async (taskId, input) => {
    await updateTaskCommand(taskId, input);
    await get().load();
  },
  markTaskStatus: async (taskId, status) => {
    await setTaskStatus(taskId, status);
    await get().load();
  },
  archiveTask: async (taskId) => {
    await archiveTaskCommand(taskId);
    await get().load();
  },
  persistNodePosition: async (nodeId, x, y) => {
    if (nodeId.startsWith('lane-')) {
      const dayIndex = nodeId.replace('lane-', '');
      const offsets = {
        ...get().laneOffsets,
        [dayIndex]: { x, y },
      };
      writeLaneOffsets(get().weekStart, offsets);
      set({ laneOffsets: offsets });
      return;
    }
    const node = get().nodes.find((item) => item.id === nodeId);
    if (node?.data.kind === 'task' && node.data.taskId) {
      if (get().freeLayout) {
        set((state) => ({
          nodes: state.nodes.map((item) => (item.id === nodeId ? { ...item, position: { x, y } } : item)),
        }));
        await updateCanvasNodePosition(nodeId, x, y);
        return;
      }

      const plannedMinutes = Number(node.data.meta.plannedMinutes ?? 45);
      const schedule = positionToSchedule(x, y);
      set((state) => ({
        nodes: state.nodes.map((item) =>
          item.id === nodeId
            ? {
                ...item,
                position: { x: schedule.x, y: schedule.y },
                data: {
                  ...item.data,
                  dayIndex: schedule.dayIndex,
                  meta: {
                    ...item.data.meta,
                    startMinutes: schedule.startMinutes,
                    scheduleLabel: formatTimeRange(schedule.startMinutes, plannedMinutes),
                    displayHeight: taskHeight(plannedMinutes),
                  },
                },
              }
            : item,
        ),
      }));
      await rescheduleTaskNode({
        nodeId,
        taskId: String(node.data.taskId),
        weekStart: get().weekStart,
        dayIndex: schedule.dayIndex,
        startMinutes: schedule.startMinutes,
        plannedMinutes,
        x: schedule.x,
        y: schedule.y,
      });
      await get().load();
      return;
    }

    await updateCanvasNodePosition(nodeId, x, y);
  },
  addDependencyEdge: async (connection) => {
    if (!connection.source || !connection.target || connection.source === connection.target) return;

    const optimisticId = `edge-${connection.source}-${connection.target}`;
    const optimisticEdge: Edge = {
      id: optimisticId,
      source: connection.source,
      target: connection.target,
      type: 'smoothstep',
      animated: true,
      markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
      style: { stroke: '#8aa18c', strokeWidth: 2 },
      data: {
        id: optimisticId,
        source: connection.source,
        target: connection.target,
        kind: 'dependency',
      },
    };

    set((state) => {
      const exists = state.edges.some((edge) => edge.source === connection.source && edge.target === connection.target);
      if (exists) return state;
      return { edges: addEdge(optimisticEdge, state.edges) };
    });

    await createCanvasEdge(connection.source, connection.target, 'dependency');
    await get().load();
  },
  fitWeekToView: () => set((state) => ({ viewport: { ...weekFitViewport(), zoom: state.viewport.zoom < 0.58 ? 0.72 : weekFitViewport().zoom } })),
  toggleFreeLayout: () => {
    set((state) => ({ freeLayout: !state.freeLayout }));
    void get().load();
  },
  resetWeekLayout: async () => {
    const weekStart = get().weekStart;
    writeLaneOffsets(weekStart, {});
    set({ laneOffsets: {} });

    const updates = get().nodes
      .filter((node) => node.data.kind === 'task')
      .map((node) => {
        const dayIndex = Number(node.data.dayIndex ?? 0);
        const startMinutes = Number(node.data.meta.startMinutes);
        if (!Number.isFinite(dayIndex) || !Number.isFinite(startMinutes)) return null;

        const position = scheduleToPosition(dayIndex, startMinutes);
        return updateCanvasNodePosition(node.id, position.x, position.y);
      })
      .filter((update): update is Promise<void> => Boolean(update));

    await Promise.all(updates);
    await get().load();
    set({ viewport: weekFitViewport() });
  },
  setViewport: (viewport) => set({ viewport }),
}));
