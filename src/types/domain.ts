export type EnergyLevel = 'low' | 'medium' | 'high';
export type TaskStatus = 'planned' | 'active' | 'paused' | 'done' | 'archived';
export type NodeKind = 'task' | 'note' | 'milestone' | 'snapshot' | 'review';
export type TimerMode = 'pomodoro' | 'stopwatch';
export type TimerState = 'idle' | 'running' | 'paused' | 'break';

export interface Task {
  id: string;
  title: string;
  subject?: string | null;
  status: TaskStatus;
  plannedMinutes: number;
  actualMinutes: number;
  energy: EnergyLevel;
  startsAt?: string | null;
  endsAt?: string | null;
  color: string;
}

export interface CanvasNodeData {
  [key: string]: unknown;
  id: string;
  kind: NodeKind;
  taskId?: string | null;
  weekStart: string;
  dayIndex?: number | null;
  title: string;
  body?: string | null;
  color: string;
  meta: Record<string, unknown>;
}

export interface CanvasNodeRecord {
  id: string;
  kind: NodeKind;
  taskId?: string | null;
  weekStart?: string | null;
  dayIndex?: number | null;
  title: string;
  body?: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  metadata: string;
}

export interface CanvasEdgeData {
  [key: string]: unknown;
  id: string;
  source: string;
  target: string;
  kind: 'dependency' | 'reference';
}

export interface CanvasEdgeRecord {
  id: string;
  sourceNodeId: string;
  targetNodeId: string;
  kind: 'dependency' | 'reference';
  metadata: string;
}

export interface QuestionSnapshot {
  id: string;
  taskId?: string | null;
  taskTitle?: string | null;
  weekStart?: string | null;
  dayIndex?: number | null;
  localPath: string;
  caption?: string | null;
  reviewState: 'inbox' | 'scheduled' | 'reviewing' | 'resolved' | 'archived';
  capturedAt: string;
  nextReviewAt?: string | null;
}

export interface SpacedReview {
  id: string;
  snapshotId?: string | null;
  taskId: string;
  taskTitle: string;
  snapshotLocalPath?: string | null;
  intervalDays: number;
  scheduledFor: string;
  completedAt?: string | null;
  reviewState?: QuestionSnapshot['reviewState'] | null;
}

export interface StudySession {
  id: string;
  taskId: string;
  startedAt: string;
  endedAt?: string | null;
  durationSeconds: number;
  mode: 'pomodoro' | 'stopwatch' | 'break' | string;
}

export interface SettingRecord {
  key: string;
  value: string;
  valueType: 'json' | 'string' | 'number' | 'boolean';
}

export interface AppSettings {
  focusMinutes: number;
  breakMinutes: number;
  eyeBreakEnabled: boolean;
  waterReminderMinutes: number;
  lanPort: number;
  ambience: string;
  ambienceVolume: number;
}

export interface WeeklyDayReport {
  dayIndex: number;
  plannedMinutes: number;
  actualMinutes: number;
  totalTasks: number;
  completedTasks: number;
  sessionSeconds: number;
}

export interface WeeklyReport {
  weekStart: string;
  plannedMinutes: number;
  actualMinutes: number;
  totalTasks: number;
  completedTasks: number;
  focusSeconds: number;
  snapshotCount: number;
  resolvedSnapshotCount: number;
  completedReviewCount: number;
  days: WeeklyDayReport[];
}

export interface BackupResult {
  backupPath: string;
  databasePath: string;
  snapshotCount: number;
  createdAt: string;
}

export interface FocusTimer {
  taskId?: string;
  title: string;
  mode: TimerMode;
  state: TimerState;
  startedAt?: string;
  baseElapsedSeconds?: number;
  elapsedSeconds: number;
  targetSeconds: number;
}

export interface PairingInfo {
  lanEnabled: boolean;
  host: string;
  port: number;
  token: string;
  dashboardUrl: string;
}

export type MobileEvent =
  | { type: 'timer_started'; taskId: string; title: string; startedAt: string }
  | { type: 'timer_paused'; taskId?: string; elapsedSeconds: number }
  | { type: 'timer_stopped'; taskId?: string; elapsedSeconds: number }
  | { type: 'quick_note'; id: string; body: string; createdAt: string }
  | {
      type: 'snapshot_created';
      id: string;
      taskId?: string | null;
      path: string;
      weekStart: string;
      dayIndex: number;
      createdAt: string;
    };

export interface PlannedTaskInput {
  title: string;
  subject?: string | null;
  plannedMinutes: number;
  startMinutes: number;
  energy: EnergyLevel;
  color: string;
  weekStart: string;
  dayIndex: number;
}
