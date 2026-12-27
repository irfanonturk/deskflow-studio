import { invoke } from '@tauri-apps/api/core';
import type {
  AppSettings,
  BackupResult,
  CanvasEdgeRecord,
  CanvasNodeRecord,
  PairingInfo,
  PlannedTaskInput,
  QuestionSnapshot,
  SettingRecord,
  SpacedReview,
  StudySession,
  Task,
  TaskStatus,
  WeeklyReport,
} from '../types/domain';
import { scheduleToIso, scheduleToPosition, taskHeight } from './scheduleLayout';

const fallbackPairing: PairingInfo = {
  lanEnabled: false,
  host: '127.0.0.1',
  port: 8080,
  token: 'dev-preview',
  dashboardUrl: 'http://127.0.0.1:8080/pair/dev-preview',
};

export const isTauri = () => '__TAURI_INTERNALS__' in window;

const fallbackTasks: Task[] = [
  {
    id: 'demo-math',
    title: 'Matematik: Parabol Tekrarı',
    subject: 'TYT Matematik',
    status: 'planned',
    plannedMinutes: 90,
    actualMinutes: 42,
    energy: 'high',
    startsAt: null,
    endsAt: null,
    color: '#b96f4a',
  },
  {
    id: 'demo-bio',
    title: 'Biyoloji: Hücre Bölünmeleri',
    subject: 'AYT Biyoloji',
    status: 'planned',
    plannedMinutes: 60,
    actualMinutes: 15,
    energy: 'medium',
    startsAt: null,
    endsAt: null,
    color: '#5f7561',
  },
];

const fallbackNodes: CanvasNodeRecord[] = [];
const fallbackEdges: CanvasEdgeRecord[] = [];
const fallbackSnapshots: QuestionSnapshot[] = [
  {
    id: 'snapshot-demo-1',
    taskId: 'demo-math',
    taskTitle: 'Matematik: Parabol Tekrarı',
    weekStart: null,
    dayIndex: 0,
    localPath:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520" viewBox="0 0 800 520"><rect width="800" height="520" fill="%23f7f5f0"/><rect x="60" y="60" width="680" height="400" rx="18" fill="%23ffffff" stroke="%23121417" stroke-width="4"/><text x="100" y="135" font-family="Arial" font-size="34" font-weight="700" fill="%23121417">Parabol sorusu</text><path d="M150 380 Q390 90 650 380" fill="none" stroke="%23b96f4a" stroke-width="8"/><line x1="130" y1="380" x2="680" y2="380" stroke="%23121417" stroke-width="4"/><line x1="400" y1="105" x2="400" y2="405" stroke="%23121417" stroke-width="4"/><circle cx="400" cy="235" r="9" fill="%235f7561"/></svg>',
    caption: 'Tepe noktasi ve kokler tekrar edilecek.',
    reviewState: 'inbox',
    capturedAt: new Date().toISOString(),
    nextReviewAt: null,
  },
  {
    id: 'snapshot-demo-2',
    taskId: 'demo-bio',
    taskTitle: 'Biyoloji: Hücre Bölünmeleri',
    weekStart: null,
    dayIndex: 2,
    localPath:
      'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="520" viewBox="0 0 800 520"><rect width="800" height="520" fill="%23eef3f1"/><rect x="78" y="70" width="644" height="380" rx="18" fill="%23ffffff" stroke="%235f7561" stroke-width="4"/><text x="120" y="135" font-family="Arial" font-size="32" font-weight="700" fill="%23121417">Mayoz evreleri</text><circle cx="250" cy="285" r="72" fill="none" stroke="%232f6f8f" stroke-width="8"/><circle cx="550" cy="285" r="72" fill="none" stroke="%23b96f4a" stroke-width="8"/><path d="M325 285 L475 285" stroke="%23121417" stroke-width="5" marker-end="url(%23arrow)"/><defs><marker id="arrow" markerWidth="10" markerHeight="10" refX="7" refY="3" orient="auto"><path d="M0,0 L0,6 L8,3 z" fill="%23121417"/></marker></defs></svg>',
    caption: 'Mayoz I / Mayoz II farklari.',
    reviewState: 'reviewing',
    capturedAt: new Date(Date.now() - 86400000).toISOString(),
    nextReviewAt: new Date().toISOString().slice(0, 10),
  },
];
const fallbackReviews: SpacedReview[] = [
  {
    id: 'review-demo-1',
    snapshotId: 'snapshot-demo-2',
    taskId: 'demo-bio',
    taskTitle: 'Biyoloji: Hücre Bölünmeleri',
    snapshotLocalPath: fallbackSnapshots[1].localPath,
    intervalDays: 1,
    scheduledFor: new Date().toISOString().slice(0, 10),
    completedAt: null,
    reviewState: 'reviewing',
  },
];
const fallbackSessions: StudySession[] = [
  {
    id: 'session-demo-1',
    taskId: 'demo-math',
    startedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    endedAt: new Date(Date.now() - 75 * 60 * 1000).toISOString(),
    durationSeconds: 45 * 60,
    mode: 'stopwatch',
  },
  {
    id: 'session-demo-2',
    taskId: 'demo-bio',
    startedAt: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(),
    endedAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    durationSeconds: 60 * 60,
    mode: 'pomodoro',
  },
];

function fallbackId(prefix: string) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function fallbackTaskMetadata(task: Task) {
  return JSON.stringify({
    plannedMinutes: task.plannedMinutes,
    actualMinutes: task.actualMinutes,
    energy: task.energy,
    status: task.status,
    startsAt: task.startsAt,
    endsAt: task.endsAt,
  });
}

function ensureFallbackNodes(weekStart: string) {
  if (fallbackNodes.length > 0) return;

  fallbackNodes.push(
    {
      id: 'task-demo-math',
      kind: 'task',
      taskId: 'demo-math',
      weekStart,
      dayIndex: 0,
      title: 'Matematik: Parabol Tekrarı',
      body: 'TYT Matematik',
      x: 12,
      y: 172,
      width: 308,
      height: 154,
      color: '#b96f4a',
      metadata: fallbackTaskMetadata(fallbackTasks[0]),
    },
    {
      id: 'task-demo-bio',
      kind: 'task',
      taskId: 'demo-bio',
      weekStart,
      dayIndex: 2,
      title: 'Biyoloji: Hücre Bölünmeleri',
      body: 'AYT Biyoloji',
      x: 820,
      y: 172,
      width: 308,
      height: 154,
      color: '#5f7561',
      metadata: fallbackTaskMetadata(fallbackTasks[1]),
    },
  );
}

export async function getPairingInfo(): Promise<PairingInfo> {
  if (!isTauri()) return fallbackPairing;
  return invoke<PairingInfo>('get_pairing_info');
}

export async function setPhoneAccess(enabled: boolean): Promise<PairingInfo> {
  if (!isTauri()) return { ...fallbackPairing, lanEnabled: false };
  return invoke<PairingInfo>('set_phone_access', { enabled });
}

const defaultSettings: AppSettings = {
  focusMinutes: 25,
  breakMinutes: 5,
  eyeBreakEnabled: true,
  waterReminderMinutes: 45,
  lanPort: 8080,
  ambience: 'rain',
  ambienceVolume: 35,
};

function settingNumber(records: SettingRecord[], key: string, fallback: number) {
  const value = records.find((record) => record.key === key)?.value;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function settingBoolean(records: SettingRecord[], key: string, fallback: boolean) {
  const value = records.find((record) => record.key === key)?.value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return fallback;
}

function settingJsonString(records: SettingRecord[], key: string, fallback: string) {
  const value = records.find((record) => record.key === key)?.value;
  if (!value) return fallback;
  try {
    const parsed = JSON.parse(value) as unknown;
    return typeof parsed === 'string' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export async function listSettings(): Promise<SettingRecord[]> {
  if (!isTauri()) {
    return [
      { key: 'timer.default_focus_minutes', value: String(defaultSettings.focusMinutes), valueType: 'number' },
      { key: 'timer.default_break_minutes', value: String(defaultSettings.breakMinutes), valueType: 'number' },
      { key: 'health.eye_break_enabled', value: String(defaultSettings.eyeBreakEnabled), valueType: 'boolean' },
      { key: 'health.water_reminder_minutes', value: String(defaultSettings.waterReminderMinutes), valueType: 'number' },
      { key: 'lan.port', value: String(defaultSettings.lanPort), valueType: 'number' },
      { key: 'audio.default_ambience', value: JSON.stringify(defaultSettings.ambience), valueType: 'json' },
      { key: 'audio.ambience_volume', value: String(defaultSettings.ambienceVolume), valueType: 'number' },
    ];
  }
  return invoke<SettingRecord[]>('list_settings');
}

export async function getAppSettings(): Promise<AppSettings> {
  const records = await listSettings();
  return {
    focusMinutes: settingNumber(records, 'timer.default_focus_minutes', defaultSettings.focusMinutes),
    breakMinutes: settingNumber(records, 'timer.default_break_minutes', defaultSettings.breakMinutes),
    eyeBreakEnabled: settingBoolean(records, 'health.eye_break_enabled', defaultSettings.eyeBreakEnabled),
    waterReminderMinutes: settingNumber(records, 'health.water_reminder_minutes', defaultSettings.waterReminderMinutes),
    lanPort: settingNumber(records, 'lan.port', defaultSettings.lanPort),
    ambience: settingJsonString(records, 'audio.default_ambience', defaultSettings.ambience),
    ambienceVolume: settingNumber(records, 'audio.ambience_volume', defaultSettings.ambienceVolume),
  };
}

export async function updateSetting(key: string, value: string, valueType: SettingRecord['valueType']) {
  if (!isTauri()) return;
  await invoke('update_setting', { key, value, valueType });
}

export async function saveAppSettings(settings: AppSettings) {
  await Promise.all([
    updateSetting('timer.default_focus_minutes', String(settings.focusMinutes), 'number'),
    updateSetting('timer.default_break_minutes', String(settings.breakMinutes), 'number'),
    updateSetting('health.eye_break_enabled', String(settings.eyeBreakEnabled), 'boolean'),
    updateSetting('health.water_reminder_minutes', String(settings.waterReminderMinutes), 'number'),
    updateSetting('lan.port', String(settings.lanPort), 'number'),
    updateSetting('audio.default_ambience', JSON.stringify(settings.ambience), 'json'),
    updateSetting('audio.ambience_volume', String(settings.ambienceVolume), 'number'),
  ]);
}

export async function exportBackup(targetDir: string): Promise<BackupResult> {
  if (!isTauri()) {
    return {
      backupPath: targetDir,
      databasePath: `${targetDir}/deskflow.db`,
      snapshotCount: 0,
      createdAt: new Date().toISOString(),
    };
  }
  return invoke<BackupResult>('export_backup', { targetDir });
}

export async function restoreBackup(backupDir: string): Promise<BackupResult> {
  if (!isTauri()) {
    return {
      backupPath: backupDir,
      databasePath: `${backupDir}/deskflow.db`,
      snapshotCount: 0,
      createdAt: new Date().toISOString(),
    };
  }
  return invoke<BackupResult>('restore_backup', { backupDir });
}

export async function getWeeklyReport(weekStart: string): Promise<WeeklyReport> {
  if (!isTauri()) {
    return {
      weekStart,
      plannedMinutes: 150,
      actualMinutes: 57,
      totalTasks: 2,
      completedTasks: 0,
      focusSeconds: 57 * 60,
      snapshotCount: 1,
      resolvedSnapshotCount: 0,
      completedReviewCount: fallbackReviews.filter((review) => review.completedAt).length,
      days: Array.from({ length: 7 }, (_, dayIndex) => ({
        dayIndex,
        plannedMinutes: dayIndex === 0 ? 90 : dayIndex === 2 ? 60 : 0,
        actualMinutes: dayIndex === 0 ? 42 : dayIndex === 2 ? 15 : 0,
        totalTasks: dayIndex === 0 || dayIndex === 2 ? 1 : 0,
        completedTasks: 0,
        sessionSeconds: dayIndex === 0 ? 42 * 60 : dayIndex === 2 ? 15 * 60 : 0,
      })),
    };
  }
  return invoke<WeeklyReport>('get_weekly_report', { weekStart });
}

export async function listTasks(): Promise<Task[]> {
  if (!isTauri()) {
    return fallbackTasks.filter((task) => task.status !== 'archived').map((task) => ({ ...task }));
  }
  return invoke<Task[]>('list_tasks');
}

export async function listTaskSessions(taskId: string): Promise<StudySession[]> {
  if (!isTauri()) {
    return fallbackSessions
      .filter((session) => session.taskId === taskId)
      .map((session) => ({ ...session }));
  }
  return invoke<StudySession[]>('list_task_sessions', { taskId });
}

export async function createQuickTask(input: Pick<Task, 'title' | 'subject' | 'plannedMinutes' | 'energy' | 'color'>) {
  if (!isTauri()) {
    fallbackTasks.push({
      id: fallbackId('task'),
      title: input.title,
      subject: input.subject,
      status: 'planned',
      plannedMinutes: input.plannedMinutes,
      actualMinutes: 0,
      energy: input.energy,
      startsAt: null,
      endsAt: null,
      color: input.color,
    });
    return;
  }
  await invoke('create_quick_task', {
    title: input.title,
    subject: input.subject ?? null,
    plannedMinutes: input.plannedMinutes,
    energy: input.energy,
    color: input.color,
  });
}

export async function createSampleSnapshot(taskId?: string | null) {
  if (!isTauri()) {
    const id = fallbackId('snapshot');
    const task = taskId ? fallbackTasks.find((item) => item.id === taskId) : fallbackTasks[0];
    fallbackSnapshots.unshift({
      id,
      taskId: task?.id ?? null,
      taskTitle: task?.title ?? null,
      weekStart: null,
      dayIndex: 0,
      localPath:
        'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="900" height="620" viewBox="0 0 900 620"><rect width="900" height="620" fill="%23f7f5f0"/><rect x="62" y="58" width="776" height="504" rx="22" fill="%23ffffff" stroke="%23121417" stroke-width="4"/><text x="104" y="132" font-family="Arial" font-size="38" font-weight="700" fill="%23121417">Ornek hata sorusu</text><text x="104" y="184" font-family="Arial" font-size="25" fill="%235f7561">Parabolun tepe noktasi ve koklerini bul.</text><path d="M160 470 Q450 110 740 470" fill="none" stroke="%23b96f4a" stroke-width="10"/><line x1="138" y1="470" x2="770" y2="470" stroke="%23121417" stroke-width="5"/><line x1="450" y1="140" x2="450" y2="500" stroke="%23121417" stroke-width="5"/><circle cx="450" cy="290" r="11" fill="%232f6f8f"/><text x="104" y="535" font-family="Arial" font-size="22" fill="%23121417">Ipuclari: simetri ekseni, diskriminant, grafik yorumu.</text></svg>',
      caption: 'Ilk kullanim icin ornek hata karti.',
      reviewState: 'inbox',
      capturedAt: new Date().toISOString(),
      nextReviewAt: null,
    });
    return id;
  }
  return invoke<string>('create_sample_snapshot', { taskId: taskId ?? null });
}

export async function createPlannedTask(input: PlannedTaskInput & { x: number; y: number }) {
  const startsAt = scheduleToIso(input.weekStart, input.dayIndex, input.startMinutes);
  const endsAt = scheduleToIso(input.weekStart, input.dayIndex, input.startMinutes + input.plannedMinutes);
  const height = taskHeight(input.plannedMinutes);

  if (!isTauri()) {
    ensureFallbackNodes(input.weekStart);
    const taskId = fallbackId('task');
    const nodeId = fallbackId('task-node');
    const task: Task = {
      id: taskId,
      title: input.title,
      subject: input.subject,
      status: 'planned',
      plannedMinutes: input.plannedMinutes,
      actualMinutes: 0,
      energy: input.energy,
      startsAt,
      endsAt,
      color: input.color,
    };
    fallbackTasks.push(task);
    fallbackNodes.push({
      id: nodeId,
      kind: 'task',
      taskId,
      weekStart: input.weekStart,
      dayIndex: input.dayIndex,
      title: input.title,
      body: input.subject,
      x: input.x,
      y: input.y,
      width: 308,
      height,
      color: input.color,
      metadata: fallbackTaskMetadata(task),
    });
    return taskId;
  }
  return invoke<string>('create_planned_task', {
    title: input.title,
    subject: input.subject ?? null,
    plannedMinutes: input.plannedMinutes,
    energy: input.energy,
    color: input.color,
    weekStart: input.weekStart,
    dayIndex: input.dayIndex,
    startsAt,
    endsAt,
    x: input.x,
    y: input.y,
    height,
  });
}

export async function updateTask(taskId: string, input: PlannedTaskInput) {
  const startsAt = scheduleToIso(input.weekStart, input.dayIndex, input.startMinutes);
  const endsAt = scheduleToIso(input.weekStart, input.dayIndex, input.startMinutes + input.plannedMinutes);
  const height = taskHeight(input.plannedMinutes);
  const position = scheduleToPosition(input.dayIndex, input.startMinutes);

  if (!isTauri()) {
    const task = fallbackTasks.find((item) => item.id === taskId);
    if (!task) return;
    task.title = input.title;
    task.subject = input.subject;
    task.plannedMinutes = input.plannedMinutes;
    task.energy = input.energy;
    task.color = input.color;
    task.startsAt = startsAt;
    task.endsAt = endsAt;
    const node = fallbackNodes.find((item) => item.taskId === taskId);
    if (node) {
      node.dayIndex = input.dayIndex;
      node.title = input.title;
      node.body = input.subject;
      node.color = input.color;
      node.x = position.x;
      node.y = position.y;
      node.height = height;
      node.metadata = fallbackTaskMetadata(task);
    }
    return;
  }
  await invoke('update_task', {
    taskId,
    title: input.title,
    subject: input.subject ?? null,
    plannedMinutes: input.plannedMinutes,
    energy: input.energy,
    color: input.color,
    weekStart: input.weekStart,
    dayIndex: input.dayIndex,
    startsAt,
    endsAt,
    x: position.x,
    y: position.y,
    height,
  });
}

export async function setTaskStatus(taskId: string, status: Exclude<TaskStatus, 'archived'>) {
  if (!isTauri()) {
    const task = fallbackTasks.find((item) => item.id === taskId);
    if (!task) return;
    task.status = status;
    const node = fallbackNodes.find((item) => item.taskId === taskId);
    if (node) node.metadata = fallbackTaskMetadata(task);
    return;
  }
  await invoke('set_task_status', { taskId, status });
}

export async function archiveTask(taskId: string) {
  if (!isTauri()) {
    const task = fallbackTasks.find((item) => item.id === taskId);
    if (task) task.status = 'archived';
    return;
  }
  await invoke('archive_task', { taskId });
}

export async function listCanvasNodes(weekStart: string): Promise<CanvasNodeRecord[]> {
  if (!isTauri()) {
    ensureFallbackNodes(weekStart);
    return fallbackNodes
      .filter((node) => node.weekStart === weekStart || node.weekStart === null)
      .map((node) => ({ ...node }));
  }
  return invoke<CanvasNodeRecord[]>('list_canvas_nodes', { weekStart });
}

export async function listQuestionSnapshots(includeArchived = false): Promise<QuestionSnapshot[]> {
  if (!isTauri()) {
    return fallbackSnapshots
      .filter((snapshot) => includeArchived || snapshot.reviewState !== 'archived')
      .map((snapshot) => ({ ...snapshot }));
  }
  return invoke<QuestionSnapshot[]>('list_question_snapshots', { includeArchived });
}

export async function setSnapshotReviewState(snapshotId: string, reviewState: QuestionSnapshot['reviewState']) {
  if (!isTauri()) {
    const snapshot = fallbackSnapshots.find((item) => item.id === snapshotId);
    if (snapshot) {
      snapshot.reviewState = reviewState;
      if (reviewState === 'resolved') {
        const today = new Date();
        [1, 3, 7].forEach((days) => {
          if (fallbackReviews.some((review) => review.snapshotId === snapshotId && review.intervalDays === days)) return;
          const scheduled = new Date(today);
          scheduled.setDate(today.getDate() + days);
          fallbackReviews.push({
            id: fallbackId('review'),
            snapshotId,
            taskId: snapshot.taskId ?? 'demo-math',
            taskTitle: snapshot.taskTitle ?? 'Baglanmamis tekrar',
            snapshotLocalPath: snapshot.localPath,
            intervalDays: days,
            scheduledFor: scheduled.toISOString().slice(0, 10),
            completedAt: null,
            reviewState,
          });
        });
        snapshot.nextReviewAt = fallbackReviews
          .filter((review) => review.snapshotId === snapshotId && !review.completedAt)
          .map((review) => review.scheduledFor)
          .sort()[0] ?? null;
      }
    }
    return;
  }
  await invoke('set_snapshot_review_state', { snapshotId, reviewState });
}

export async function listSpacedReviews(includeCompleted = false): Promise<SpacedReview[]> {
  if (!isTauri()) {
    return fallbackReviews
      .filter((review) => includeCompleted || !review.completedAt)
      .map((review) => ({ ...review }));
  }
  return invoke<SpacedReview[]>('list_spaced_reviews', { includeCompleted });
}

export async function completeSpacedReview(reviewId: string) {
  if (!isTauri()) {
    const review = fallbackReviews.find((item) => item.id === reviewId);
    if (review) review.completedAt = new Date().toISOString();
    return;
  }
  await invoke('complete_spaced_review', { reviewId });
}

export async function linkSnapshotToTask(snapshotId: string, taskId: string) {
  if (!isTauri()) {
    const snapshot = fallbackSnapshots.find((item) => item.id === snapshotId);
    const task = fallbackTasks.find((item) => item.id === taskId);
    if (snapshot && task) {
      snapshot.taskId = taskId;
      snapshot.taskTitle = task.title;
    }
    return;
  }
  await invoke('link_snapshot_to_task', { snapshotId, taskId });
}

export async function updateCanvasNodePosition(nodeId: string, x: number, y: number) {
  if (!isTauri()) {
    const node = fallbackNodes.find((item) => item.id === nodeId);
    if (node) {
      node.x = x;
      node.y = y;
    }
    return;
  }
  await invoke('update_canvas_node_position', { nodeId, x, y });
}

export async function listCanvasEdges(weekStart: string) {
  if (!isTauri()) {
    const nodeIds = new Set(fallbackNodes.filter((node) => node.weekStart === weekStart || node.weekStart == null).map((node) => node.id));
    return fallbackEdges.filter((edge) => nodeIds.has(edge.sourceNodeId) && nodeIds.has(edge.targetNodeId)).map((edge) => ({ ...edge }));
  }
  return invoke<CanvasEdgeRecord[]>('list_canvas_edges', { weekStart });
}

export async function createCanvasEdge(sourceNodeId: string, targetNodeId: string, kind: CanvasEdgeRecord['kind'] = 'dependency') {
  if (!isTauri()) {
    const existing = fallbackEdges.find((edge) => edge.sourceNodeId === sourceNodeId && edge.targetNodeId === targetNodeId);
    if (existing) return existing.id;
    const id = fallbackId('edge');
    fallbackEdges.push({ id, sourceNodeId, targetNodeId, kind, metadata: '{}' });
    return id;
  }
  return invoke<string>('create_canvas_edge', { sourceNodeId, targetNodeId, kind });
}

export async function rescheduleTaskNode(input: {
  nodeId: string;
  taskId: string;
  weekStart: string;
  dayIndex: number;
  startMinutes: number;
  plannedMinutes: number;
  x: number;
  y: number;
}) {
  const startsAt = scheduleToIso(input.weekStart, input.dayIndex, input.startMinutes);
  const endsAt = scheduleToIso(input.weekStart, input.dayIndex, input.startMinutes + input.plannedMinutes);
  const height = taskHeight(input.plannedMinutes);

  if (!isTauri()) {
    const task = fallbackTasks.find((item) => item.id === input.taskId);
    if (task) {
      task.startsAt = startsAt;
      task.endsAt = endsAt;
    }
    const node = fallbackNodes.find((item) => item.id === input.nodeId);
    if (node) {
      node.dayIndex = input.dayIndex;
      node.x = input.x;
      node.y = input.y;
      node.height = height;
      if (task) node.metadata = fallbackTaskMetadata(task);
    }
    return;
  }

  await invoke('reschedule_task_node', {
    nodeId: input.nodeId,
    taskId: input.taskId,
    dayIndex: input.dayIndex,
    startsAt,
    endsAt,
    x: input.x,
    y: input.y,
    height,
  });
}

export async function startTaskTimer(taskId: string) {
  if (!isTauri()) return;
  await invoke('start_task_timer', { taskId });
}

export async function stopTaskTimer(taskId: string, elapsedSeconds: number) {
  if (!isTauri()) return;
  await invoke('stop_task_timer', { taskId, elapsedSeconds });
}

export async function enterFloatingTimer() {
  if (!isTauri()) return;
  await invoke('enter_floating_timer');
}

export async function enterZenMode() {
  if (!isTauri()) return;
  await invoke('enter_zen_mode');
}

export async function returnToMainWindow() {
  if (!isTauri()) return;
  await invoke('return_to_main_window');
}
