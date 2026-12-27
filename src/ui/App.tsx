import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  BarChart3,
  Bell,
  BookImage,
  CalendarRange,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
    Clipboard,
    Clock3,
    Columns3,
  DatabaseBackup,
  ExternalLink,
  Focus,
  Gauge,
  Maximize2,
  Minimize2,
  Moon,
  Move,
  Music2,
  Pause,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Plus,
  Printer,
  QrCode,
  Radio,
  RotateCcw,
  Smartphone,
  Square,
  Sun,
  Target,
  TimerReset,
  Wifi,
  X,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { addDays, format } from 'date-fns';
import { Background, Controls, MiniMap, ReactFlow, type Node, type NodeTypes } from '@xyflow/react';
import {
  completeSpacedReview,
  createSampleSnapshot,
  enterFloatingTimer,
  enterZenMode,
  getAppSettings,
  isTauri,
  listSpacedReviews,
  returnToMainWindow,
  startTaskTimer,
  stopTaskTimer,
  setPhoneAccess,
} from '../lib/tauri';
import { DAY_END_HOUR, DAY_START_HOUR, SLOT_MINUTES, clamp, formatTimeRange, isoToStartMinutes, yToStartMinutes } from '../lib/scheduleLayout';
import { AmbienceEngine } from '../lib/ambienceEngine';
import { notifyDeskFlow } from '../lib/notifications';
import { useCanvasStore } from '../stores/canvasStore';
import { useMobileStore } from '../stores/mobileStore';
import { useThemeStore } from '../stores/themeStore';
import { useTimerStore } from '../stores/timerStore';
import type { AppSettings, CanvasNodeData, MobileEvent, QuestionSnapshot, SpacedReview, Task } from '../types/domain';
import { DayLaneNode } from './nodes/DayLaneNode';
import { ErrorBookPanel } from './ErrorBookPanel';
import { NoteNode } from './nodes/NoteNode';
import { SnapshotNode } from './nodes/SnapshotNode';
import { SettingsPanel } from './SettingsPanel';
import { TaskDetailPanel } from './TaskDetailPanel';
import { TaskDialog } from './TaskDialog';
import { TaskCardNode } from './nodes/TaskCardNode';
import { WeeklyReportPanel } from './WeeklyReportPanel';

const nodeTypes: NodeTypes = {
  dayLane: DayLaneNode,
  taskCard: TaskCardNode,
  noteCard: NoteNode,
  snapshotCard: SnapshotNode,
};

const quickFocusDurations = [25, 45, 60, 90];

function formatSeconds(value: number) {
  const minutes = Math.floor(value / 60).toString().padStart(2, '0');
  const seconds = (value % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function clampPercent(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function weekDayIndex() {
  const jsDay = new Date().getDay();
  return jsDay === 0 ? 6 : jsDay - 1;
}

function currentStartMinutes() {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  return clamp(Math.round(minutes / SLOT_MINUTES) * SLOT_MINUTES, DAY_START_HOUR * 60, DAY_END_HOUR * 60 - SLOT_MINUTES);
}

function taskProgress(task: Task) {
  return clampPercent((task.actualMinutes / Math.max(task.plannedMinutes, 1)) * 100);
}

function minutesLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours <= 0) return `${rest} dk`;
  if (rest === 0) return `${hours} sa`;
  return `${hours} sa ${rest} dk`;
}

function timerStateLabel(state: string) {
  if (state === 'running') return 'Odak akiyor';
  if (state === 'paused') return 'Duraklatildi';
  if (state === 'break') return 'Mola zamani';
  return 'Hazir';
}

function timerPlayTitle(state: string) {
  if (state === 'running') return 'Duraklat';
  if (state === 'paused') return 'Devam et';
  if (state === 'break') return 'Sure doldu';
  return 'Baslat';
}

function weekRangeLabel(weekStart: string) {
  const start = new Date(`${weekStart}T00:00:00`);
  const end = addDays(start, 6);
  return `${format(start, 'dd.MM')} - ${format(end, 'dd.MM.yyyy')}`;
}

function todayKey() {
  return format(new Date(), 'yyyy-MM-dd');
}

export function App() {
  const route = window.location.hash;
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [taskDialogDayIndex, setTaskDialogDayIndex] = useState(weekDayIndex());
  const [taskDialogStartMinutes, setTaskDialogStartMinutes] = useState(DAY_START_HOUR * 60);
  const [errorBookOpen, setErrorBookOpen] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [mobileAccessBusy, setMobileAccessBusy] = useState(false);
  const [mobileAccessError, setMobileAccessError] = useState('');
  const [mobileLinkCopied, setMobileLinkCopied] = useState(false);
  const [mobileLinkStatus, setMobileLinkStatus] = useState<'idle' | 'checking' | 'ok' | 'error'>('idle');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [weeklyReportOpen, setWeeklyReportOpen] = useState(false);
  const [systemPanelOpen, setSystemPanelOpen] = useState(false);
  const [commandPanelOpen, setCommandPanelOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [ambiencePlaying, setAmbiencePlaying] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [spacedReviews, setSpacedReviews] = useState<SpacedReview[]>([]);
  const ambienceEngine = useRef<AmbienceEngine | null>(null);
  const notificationKeys = useRef(new Set<string>());
  const {
    nodes,
    edges,
    tasks,
    viewport,
    weekStart,
    freeLayout,
    load,
    goToPreviousWeek,
    goToNextWeek,
    goToCurrentWeek,
    revealNode,
    createTask,
    updateTask,
    markTaskStatus,
    archiveTask,
    addMobileNote,
    addDependencyEdge,
    onNodesChange,
    persistNodePosition,
    fitWeekToView,
    toggleFreeLayout,
    resetWeekLayout,
    setViewport,
  } = useCanvasStore();
  const { timer, start, pause, resume, stop, setDefaultTargetSeconds, syncFromStorage, tick } = useTimerStore();
  const { pairing, connected, events, init } = useMobileStore();
  const { theme, toggleTheme } = useThemeStore();
  const todayIndex = weekDayIndex();
  const activeTasks = tasks.filter((task) => task.status !== 'archived');
  const emptyWeek = activeTasks.length === 0;
  const taskDayIndexById = new Map(
    nodes
      .filter((node) => node.data.kind === 'task' && node.data.taskId)
      .map((node) => [String(node.data.taskId), Number(node.data.dayIndex ?? 0)]),
  );
  const taskStartMinutesById = new Map(
    nodes
      .filter((node) => node.data.kind === 'task' && node.data.taskId)
      .map((node) => [String(node.data.taskId), Number(node.data.meta.startMinutes ?? DAY_START_HOUR * 60)]),
  );
  const editingTask = editingTaskId ? tasks.find((task) => task.id === editingTaskId) : null;
  const detailTask = detailTaskId ? tasks.find((task) => task.id === detailTaskId) : null;
  const plannedMinutes = activeTasks.reduce((total, task) => total + task.plannedMinutes, 0);
  const actualMinutes = activeTasks.reduce((total, task) => total + task.actualMinutes, 0);
  const doneCount = activeTasks.filter((task) => task.status === 'done').length;
  const completion = clampPercent((actualMinutes / Math.max(plannedMinutes, 1)) * 100);
  const todayTasks = activeTasks
    .map((task) => ({ task, dayIndex: taskDayIndexById.get(task.id) ?? 0 }))
    .filter((item) => item.dayIndex === todayIndex)
    .slice(0, 5);
  const dueReviews = spacedReviews
    .filter((review) => !review.completedAt && review.scheduledFor.slice(0, 10) <= todayKey())
    .slice(0, 4);
  const zoomLabel = viewport.zoom < 0.45 ? 'Aylik isı haritası' : viewport.zoom > 1.18 ? 'Saatlik odak' : 'Haftalik panorama';
  const timerProgress = clampPercent((timer.elapsedSeconds / Math.max(timer.targetSeconds, 1)) * 100);
  const timerRemainingSeconds = Math.max(0, timer.targetSeconds - timer.elapsedSeconds);
  const lastMobileEvent = events[0];

  useEffect(() => {
    void load();
    void init();
  }, [load, init]);

  useEffect(() => {
    if (window.localStorage.getItem('deskflow.onboarding.dismissed') === 'true') return;
    const id = window.setTimeout(() => setOnboardingOpen(true), 650);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    ambienceEngine.current = new AmbienceEngine();
    return () => ambienceEngine.current?.stop();
  }, []);

  useEffect(() => {
    void listSpacedReviews().then(setSpacedReviews);
  }, []);

  useEffect(() => {
    void getAppSettings().then((settings) => {
      setAppSettings(settings);
      setDefaultTargetSeconds(settings.focusMinutes * 60);
    });
  }, [setDefaultTargetSeconds]);

  useEffect(() => {
    if (!appSettings || !ambiencePlaying) return;
    void ambienceEngine.current?.play(appSettings.ambience, appSettings.ambienceVolume);
  }, [ambiencePlaying, appSettings?.ambience, appSettings?.ambienceVolume, appSettings]);

  useEffect(() => {
    if (!appSettings) return;

    const sessionKey = timer.startedAt ?? timer.taskId ?? 'timer';
    const elapsed = timer.elapsedSeconds;

    if ((timer.state === 'running' || timer.state === 'break') && timer.mode === 'pomodoro' && elapsed >= timer.targetSeconds) {
      const key = `${sessionKey}:focus-complete`;
      if (!notificationKeys.current.has(key)) {
        notificationKeys.current.add(key);
        void notifyDeskFlow({
          title: 'Odak tamamlandi',
          body: `${timer.title} icin hedef sure doldu. Kisa bir mola iyi gelir.`,
        });
      }
    }

    if (timer.state !== 'running') return;

    if (appSettings.eyeBreakEnabled && elapsed >= 20 * 60) {
      const bucket = Math.floor(elapsed / (20 * 60));
      const key = `${sessionKey}:eye:${bucket}`;
      if (!notificationKeys.current.has(key)) {
        notificationKeys.current.add(key);
        void notifyDeskFlow({
          title: '20-20-20 molasi',
          body: '20 saniye boyunca uzaktaki bir noktaya bak.',
        });
      }
    }

    const waterSeconds = appSettings.waterReminderMinutes * 60;
    if (waterSeconds > 0 && elapsed >= waterSeconds) {
      const bucket = Math.floor(elapsed / waterSeconds);
      const key = `${sessionKey}:water:${bucket}`;
      if (!notificationKeys.current.has(key)) {
        notificationKeys.current.add(key);
        void notifyDeskFlow({
          title: 'Su molasi',
          body: 'Kisa bir yudum su ve dik oturus zamani.',
        });
      }
    }
  }, [appSettings, timer.elapsedSeconds, timer.mode, timer.startedAt, timer.state, timer.targetSeconds, timer.taskId, timer.title]);

  useEffect(() => {
    const openEditor = (event: Event) => {
      const detail = (event as CustomEvent<{ taskId?: string }>).detail;
      if (detail?.taskId) setEditingTaskId(detail.taskId);
    };
    const openDayTaskDialog = (event: Event) => {
      const detail = (event as CustomEvent<{ dayIndex?: number; startMinutes?: number }>).detail;
      setTaskDialogDayIndex(Number(detail?.dayIndex ?? todayIndex));
      setTaskDialogStartMinutes(Number(detail?.startMinutes ?? currentStartMinutes()));
      setTaskDialogOpen(true);
    };

    window.addEventListener('deskflow:edit-task', openEditor);
    window.addEventListener('deskflow:add-task-day', openDayTaskDialog);
    return () => {
      window.removeEventListener('deskflow:edit-task', openEditor);
      window.removeEventListener('deskflow:add-task-day', openDayTaskDialog);
    };
  }, [todayIndex]);

  useEffect(() => {
    const id = window.setInterval(() => {
      syncFromStorage();
      tick();
    }, 1000);
    return () => window.clearInterval(id);
  }, [syncFromStorage, tick]);

  useEffect(() => {
    const syncTimer = (event: StorageEvent) => {
      if (event.key === 'deskflow.timer') syncFromStorage();
    };
    window.addEventListener('storage', syncTimer);
    return () => window.removeEventListener('storage', syncTimer);
  }, [syncFromStorage]);

  useEffect(() => {
    const event = events[0];
    if (!event) return;

    if (event.type === 'timer_started') {
      start(event.taskId, event.title);
    }

    if (event.type === 'timer_paused') {
      pause();
    }

    if (event.type === 'timer_stopped') {
      stop();
      void load();
    }

    if (event.type === 'quick_note') {
      addMobileNote(event.id, event.body);
      void load();
    }

    if (event.type === 'snapshot_created') {
      void load();
    }
  }, [addMobileNote, events, load, pause, start, stop]);

  async function handleStartDemo() {
    const firstTask = activeTasks[0];
    if (!firstTask) {
      setTaskDialogOpen(true);
      return false;
    }

    start(firstTask.id, firstTask.title, 'pomodoro', firstTask.plannedMinutes * 60);
    await startTaskTimer(firstTask.id);
    return true;
  }

  function handleStartTask(task: Task) {
    start(task.id, task.title, 'pomodoro', Math.max(task.plannedMinutes, 25) * 60);
    void startTaskTimer(task.id);
  }

  async function ensureFocusTimer() {
    if (timer.state !== 'idle' && timer.taskId) return true;
    return handleStartDemo();
  }

  async function handleEnterFloatingTimer() {
    const ready = await ensureFocusTimer();
    if (ready) await enterFloatingTimer();
  }

  async function handleEnterZenMode() {
    const ready = await ensureFocusTimer();
    if (ready) await enterZenMode();
  }

  function handleToggleTimer() {
    if (timer.state === 'running') {
      pause();
      return;
    }

    if (timer.state === 'paused') {
      resume();
      return;
    }

    if (timer.state === 'idle') {
      void handleStartDemo();
    }
  }

  async function handleToggleAmbience() {
    if (ambiencePlaying) {
      ambienceEngine.current?.stop();
      setAmbiencePlaying(false);
      return;
    }

    const settings = appSettings ?? await getAppSettings();
    setAppSettings(settings);
    await ambienceEngine.current?.play(settings.ambience, settings.ambienceVolume);
    setAmbiencePlaying(true);
  }

  function dismissOnboarding() {
    window.localStorage.setItem('deskflow.onboarding.dismissed', 'true');
    setOnboardingOpen(false);
  }

  function openTaskDialog(dayIndex = todayIndex, startMinutes = currentStartMinutes()) {
    setTaskDialogDayIndex(dayIndex);
    setTaskDialogStartMinutes(startMinutes);
    setTaskDialogOpen(true);
  }

  async function handleQuickFocus(minutes: number) {
    await createTask({
      title: `${minutes} dk odak blogu`,
      subject: null,
      plannedMinutes: minutes,
      startMinutes: currentStartMinutes(),
      energy: minutes >= 60 ? 'high' : 'medium',
      color: minutes >= 60 ? '#2f6f8f' : '#5f7561',
      weekStart,
      dayIndex: todayIndex,
    });
  }

  async function handleCreateSampleSnapshot() {
    await createSampleSnapshot(activeTasks[0]?.id ?? null);
    await load();
  }

  function handleRevealSnapshot(snapshot: QuestionSnapshot) {
    if (!snapshot.weekStart) return;
    setErrorBookOpen(false);
    void revealNode(snapshot.weekStart, snapshot.id, snapshot.dayIndex);
  }

  async function handleStop() {
    if (timer.taskId) {
      await stopTaskTimer(timer.taskId, timer.elapsedSeconds);
      await load();
    }
    stop();
  }

  async function handleCompleteReview(reviewId: string) {
    await completeSpacedReview(reviewId);
    setSpacedReviews(await listSpacedReviews());
  }

  async function handleDetailDone(task: Task) {
    await markTaskStatus(task.id, task.status === 'done' ? 'planned' : 'done');
  }

  async function handleDetailArchive(task: Task) {
    await archiveTask(task.id);
    setDetailTaskId(null);
  }

  async function handleCopyMobileLink() {
    if (!pairing?.lanEnabled) return;
    await navigator.clipboard?.writeText(pairing.dashboardUrl);
    setMobileLinkCopied(true);
    window.setTimeout(() => setMobileLinkCopied(false), 1600);
  }

  async function handlePhoneAccess(enabled: boolean) {
    setMobileAccessBusy(true);
    setMobileAccessError('');
    try {
      await setPhoneAccess(enabled);
    } catch (error) {
      setMobileAccessError(String(error));
    } finally {
      await init();
      await load();
      setMobileAccessBusy(false);
      setMobileLinkCopied(false);
      setMobileLinkStatus('idle');
    }
  }

  async function handleTestMobileLink() {
    if (!pairing) return;
    setMobileLinkStatus('checking');
    try {
      const response = await fetch(`http://${isTauri() ? '127.0.0.1' : pairing.host}:${pairing.port}/health`);
      setMobileLinkStatus(response.ok ? 'ok' : 'error');
    } catch {
      setMobileLinkStatus('error');
    }
  }

  if (route === '#/floating') {
    return (
      <div className="grid h-full w-full place-items-center bg-transparent p-2">
        <div
          className="w-[420px] overflow-hidden rounded-md border border-white/10 bg-[#101318]/92 text-panel shadow-soft backdrop-blur"
          data-tauri-drag-region
        >
          <div className="h-1 bg-white/10" data-tauri-drag-region>
            <div className="h-full bg-moss transition-[width]" style={{ width: `${timerProgress}%` }} />
          </div>
          <div className="flex items-center justify-between gap-3 px-3 py-2.5" data-tauri-drag-region>
            <div className="min-w-0" data-tauri-drag-region>
              <p className="truncate text-sm font-semibold" data-tauri-drag-region>{timer.title}</p>
              <p className="inline-flex items-center gap-1 text-xs text-panel/55" data-tauri-drag-region>
                <Radio size={11} />
                {timerStateLabel(timer.state)} - kalan {formatSeconds(timerRemainingSeconds)}
              </p>
            </div>
            <strong className="shrink-0 tabular-nums text-3xl font-semibold" data-tauri-drag-region>{formatSeconds(timer.elapsedSeconds)}</strong>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                className="grid h-9 w-9 place-items-center rounded-md bg-panel text-ink disabled:opacity-45"
                title={timerPlayTitle(timer.state)}
                disabled={timer.state === 'break'}
                onClick={handleToggleTimer}
              >
                {timer.state === 'running' ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button
                className="grid h-9 w-9 place-items-center rounded-md bg-white/10 text-panel"
                title="Bitir ve kaydet"
                onClick={() => void handleStop()}
              >
                <Square size={15} />
              </button>
              <button
                className="grid h-9 w-9 place-items-center rounded-md bg-white/10 text-panel"
                title="Ana pencereye dön"
                onClick={() => void returnToMainWindow()}
              >
                <Maximize2 size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (route === '#/zen') {
    return (
      <div className="grid h-full w-full place-items-center bg-[#050607] px-6 text-panel" onClick={() => void returnToMainWindow()}>
        <section className="w-[min(720px,100%)] text-center" onClick={(event) => event.stopPropagation()}>
          <p className="mb-3 text-sm font-semibold uppercase tracking-normal text-panel/35">{timerStateLabel(timer.state)}</p>
          <h1 className="mx-auto mb-8 max-w-[620px] truncate text-3xl font-semibold">{timer.title}</h1>
          <strong className="block tabular-nums text-[clamp(5rem,13vw,11rem)] font-semibold leading-none">{formatSeconds(timer.elapsedSeconds)}</strong>
          <div className="mx-auto mt-8 h-1.5 max-w-[520px] overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-moss transition-[width]" style={{ width: `${timerProgress}%` }} />
          </div>
          <p className="mt-4 text-sm text-panel/45">
            {timer.mode === 'pomodoro' ? `${formatSeconds(timerRemainingSeconds)} kaldi` : 'Serbest kronometre'}
          </p>
          <div className="mx-auto mt-8 flex w-fit items-center gap-2">
            <button
              className="grid h-11 w-11 place-items-center rounded-md border border-white/10 bg-white/10 text-panel disabled:opacity-35"
              title={timerPlayTitle(timer.state)}
              disabled={timer.state === 'break'}
              onClick={handleToggleTimer}
            >
              {timer.state === 'running' ? <Pause size={18} /> : <Play size={18} />}
            </button>
            <button
              className="grid h-11 w-11 place-items-center rounded-md border border-white/10 bg-white/10 text-panel"
              title="Bitir ve kaydet"
              onClick={() => void handleStop()}
            >
              <Square size={17} />
            </button>
            <button
              className="grid h-11 w-11 place-items-center rounded-md border border-white/10 bg-white/10 text-panel"
              title="Ana pencereye dön"
              onClick={() => void returnToMainWindow()}
            >
              <Minimize2 size={18} />
            </button>
          </div>
          <p className="mt-8 text-xs text-panel/28">Bos alana tiklayinca ana pencereye doner.</p>
        </section>
      </div>
    );
  }

  return (
    <>
      <WeeklyPrintSheet
        activeTasks={activeTasks}
        actualMinutes={actualMinutes}
        completion={completion}
        doneCount={doneCount}
        nodes={nodes}
        plannedMinutes={plannedMinutes}
        taskDayIndexById={taskDayIndexById}
        taskStartMinutesById={taskStartMinutesById}
        weekStart={weekStart}
      />
    <div className="screen-app h-full w-full bg-[#eeebe4] text-ink dark:bg-[#111318] dark:text-panel">
      <header className="absolute left-0 right-0 top-0 z-20 flex h-16 items-center justify-between border-b border-line bg-panel/90 px-4 backdrop-blur dark:border-white/10 dark:bg-[#171a1f]/95">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-md bg-ink text-panel shadow-sm dark:bg-panel dark:text-ink">
            <Focus size={20} />
          </div>
          <div>
            <h1 className="text-base font-semibold leading-tight">DeskFlow Studio</h1>
            <p className="text-xs text-ink/60 dark:text-panel/60">Local-first haftalik calisma istasyonu</p>
          </div>
        </div>

        <div className="hidden items-center gap-2 rounded-md border border-line bg-white/70 px-2 py-1.5 text-xs shadow-sm dark:border-white/10 dark:bg-white/[0.06] lg:flex">
          <button
            className="grid h-7 w-7 place-items-center rounded bg-white text-ink transition hover:bg-panel dark:bg-white/[0.08] dark:text-panel"
            title="Onceki hafta"
            onClick={() => void goToPreviousWeek()}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            className="inline-flex h-7 items-center gap-1 rounded bg-white px-2 font-medium text-ink transition hover:bg-panel dark:bg-white/[0.08] dark:text-panel"
            title="Bu haftaya don"
            onClick={() => void goToCurrentWeek()}
          >
            <CalendarRange size={13} />
            {weekRangeLabel(weekStart)}
          </button>
          <button
            className="grid h-7 w-7 place-items-center rounded bg-white text-ink transition hover:bg-panel dark:bg-white/[0.08] dark:text-panel"
            title="Sonraki hafta"
            onClick={() => void goToNextWeek()}
          >
            <ChevronRight size={15} />
          </button>
          <span className="inline-flex items-center gap-1 rounded bg-ink px-2 py-1 text-panel dark:bg-panel dark:text-ink">
            <Gauge size={13} />
            {zoomLabel}
          </span>
          <span className="px-2 text-ink/55 dark:text-panel/55">{completion}% hafta</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="Hızlı görev ekle"
            onClick={() => openTaskDialog()}
          >
            <Plus size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="Haftayı hizala ve günleri ayır"
            onClick={fitWeekToView}
          >
            <Columns3 size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm transition hover:border-clay/45 dark:border-white/10 dark:bg-white/[0.07]"
            title="Yerleşimi sıfırla: günleri ve dersleri saat çizelgesine toparla"
            onClick={() => void resetWeekLayout()}
          >
            <RotateCcw size={18} />
          </button>
          <button
            className={[
              'grid h-10 w-10 place-items-center rounded-md border shadow-sm transition',
              freeLayout
                ? 'border-skysoft bg-skysoft text-white dark:border-moss dark:bg-moss'
                : 'border-line bg-white dark:border-white/10 dark:bg-white/[0.07]',
            ].join(' ')}
            title={freeLayout ? 'Serbest taşı açık: günleri ve dersleri istediğin yere sürükle' : 'Serbest taşı modunu aç'}
            onClick={toggleFreeLayout}
          >
            <Move size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="Haftalik rapor"
            onClick={() => setWeeklyReportOpen(true)}
          >
            <BarChart3 size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="Hata Defteri"
            onClick={() => setErrorBookOpen(true)}
          >
            <BookImage size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="Telefon QR paneli"
            onClick={() => setMobilePanelOpen(true)}
          >
            <QrCode size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="Ayarlar"
            onClick={() => setSettingsOpen(true)}
          >
            <SlidersHorizontal size={18} />
          </button>
          <button
            className={[
              'grid h-10 w-10 place-items-center rounded-md border shadow-sm transition',
              ambiencePlaying
                ? 'border-moss bg-moss text-white'
                : 'border-line bg-white dark:border-white/10 dark:bg-white/[0.07]',
            ].join(' ')}
            title={ambiencePlaying ? 'Ambiyansı durdur' : 'Ambiyans başlat'}
            onClick={() => void handleToggleAmbience()}
          >
            <Music2 size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="Sistem durumu"
            onClick={() => setSystemPanelOpen(true)}
          >
            <ShieldCheck size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="Mini sayaç"
            onClick={() => void handleEnterFloatingTimer()}
          >
            <Minimize2 size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="Zen modu"
            onClick={() => void handleEnterZenMode()}
          >
            <Maximize2 size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="A4 PDF çıktısı"
            onClick={() => window.print()}
          >
            <Printer size={18} />
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title={theme === 'dark' ? 'Aydınlık mod' : 'Karanlık mod'}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title={timer.state === 'running' ? 'Duraklat' : 'Başlat'}
            onClick={handleToggleTimer}
            disabled={timer.state === 'break'}
          >
            {timer.state === 'running' ? <Pause size={18} /> : <Play size={18} />}
          </button>
          <button
            className="grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.07]"
            title="Bitir"
            onClick={() => void handleStop()}
          >
            <Square size={16} />
          </button>
        </div>
      </header>

      <main className="h-full pt-16">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onConnect={(connection) => void addDependencyEdge(connection)}
          onNodeDragStop={(_, node) => void persistNodePosition(node.id, node.position.x, node.position.y)}
          onNodeDoubleClick={(event, node) => {
            if (node.data.kind === 'task' && node.data.taskId) {
              setEditingTaskId(String(node.data.taskId));
              return;
            }

            if (node.id.startsWith('lane-')) {
              const element = (event.target as HTMLElement).closest('.react-flow__node') as HTMLElement | null;
              const rect = element?.getBoundingClientRect();
              const localY = rect ? event.clientY - rect.top + 80 : undefined;
              window.dispatchEvent(
                new CustomEvent('deskflow:add-task-day', {
                  detail: {
                    dayIndex: Number(node.data.dayIndex ?? 0),
                    startMinutes: localY == null ? undefined : yToStartMinutes(localY),
                  },
                }),
              );
            }
          }}
          onNodeClick={(event, node) => {
            if ((event.target as Element).closest('button, a, input, select, textarea')) return;
            if (node.data.kind === 'task' && node.data.taskId) setDetailTaskId(String(node.data.taskId));
          }}
          defaultViewport={viewport}
          viewport={viewport}
          minZoom={0.18}
          maxZoom={2.2}
          onViewportChange={setViewport}
          fitView={false}
          connectionRadius={36}
          elevateEdgesOnSelect
          className="deskflow-grid"
        >
          <Background gap={32} color={theme === 'dark' ? 'rgba(247, 245, 240, 0.08)' : 'rgba(18, 20, 23, 0.08)'} />
          <Controls position="bottom-left" className="deskflow-controls" />
          <MiniMap
            position="bottom-left"
            pannable
            zoomable
            className="deskflow-minimap deskflow-minimap-compact"
            maskColor={theme === 'dark' ? 'rgba(17, 19, 24, 0.72)' : 'rgba(238, 235, 228, 0.72)'}
            nodeColor={(node) => String(node.data?.color ?? '#5f7561')}
          />
        </ReactFlow>
      </main>

      {emptyWeek ? (
        <section className="absolute left-1/2 top-1/2 z-10 w-[min(500px,calc(100vw-48px))] -translate-x-1/2 -translate-y-1/2 rounded-md border border-line bg-panel/94 p-5 text-center shadow-soft backdrop-blur dark:border-white/10 dark:bg-[#171a1f]/94">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-md bg-ink text-panel dark:bg-panel dark:text-ink">
            <CalendarRange size={20} />
          </div>
          <h2 className="text-lg font-semibold">Bu hafta henuz bos</h2>
          <p className="mx-auto mt-2 max-w-[340px] text-sm leading-relaxed text-ink/55 dark:text-panel/55">
            Once bugune bir odak blogu ekle; telefon notlari ve hata fotograflari bu bloklara baglanacak.
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-ink px-5 text-sm font-semibold text-panel dark:bg-panel dark:text-ink"
              type="button"
              onClick={() => openTaskDialog(todayIndex)}
            >
              <Plus size={16} />
              Bugune blok ekle
            </button>
            <button
              className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-line bg-white px-5 text-sm font-semibold dark:border-white/10 dark:bg-white/[0.06]"
              type="button"
              onClick={() => setMobilePanelOpen(true)}
            >
              <QrCode size={16} />
              Telefonu bagla
            </button>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 border-t border-ink/10 pt-3 text-xs dark:border-white/10">
            <button
              className="inline-flex h-8 items-center justify-center gap-2 rounded-md px-2 font-semibold text-ink/50 transition hover:bg-ink/5 hover:text-ink dark:text-panel/50 dark:hover:bg-white/[0.06] dark:hover:text-panel"
              type="button"
              onClick={() => void handleCreateSampleSnapshot()}
            >
              <BookImage size={14} />
              Ornek hata ekle
            </button>
            {quickFocusDurations.map((minutes) => (
              <button
                key={minutes}
                className="h-8 rounded-md px-3 font-semibold text-ink/45 transition hover:bg-ink/5 hover:text-ink dark:text-panel/45 dark:hover:bg-white/[0.06] dark:hover:text-panel"
                type="button"
                onClick={() => void handleQuickFocus(minutes)}
              >
                {minutes} dk
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <AnimatePresence>
        {onboardingOpen && !taskDialogOpen && !mobilePanelOpen && !settingsOpen && !errorBookOpen && !weeklyReportOpen && !systemPanelOpen ? (
          <OnboardingPanel
            onClose={dismissOnboarding}
            onAddTask={() => {
              dismissOnboarding();
              openTaskDialog(todayIndex);
            }}
            onOpenMobile={() => {
              dismissOnboarding();
              setMobilePanelOpen(true);
            }}
            onOpenErrorBook={() => {
              dismissOnboarding();
              setErrorBookOpen(true);
            }}
            onPrint={() => {
              dismissOnboarding();
              window.setTimeout(() => window.print(), 120);
            }}
            onToggleAmbience={() => {
              dismissOnboarding();
              void handleToggleAmbience();
            }}
          />
        ) : null}
      </AnimatePresence>

      <button
        className="absolute left-4 top-20 z-30 grid h-10 w-10 place-items-center rounded-md border border-line bg-white shadow-soft dark:border-white/10 dark:bg-[#1b1f24]"
        title={commandPanelOpen ? 'Sol paneli gizle' : 'Sol paneli goster'}
        type="button"
        onClick={() => setCommandPanelOpen((value) => !value)}
      >
        {commandPanelOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
      </button>

      <AnimatePresence>
        {commandPanelOpen && (
          <motion.section
            className="pointer-events-none absolute left-4 top-[132px] z-20 w-[312px]"
            initial={{ x: -16, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -16, opacity: 0 }}
          >
        <div className="pointer-events-auto rounded-md border border-line bg-white/88 p-3 shadow-soft backdrop-blur dark:border-white/10 dark:bg-[#1b1f24]/92">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-normal text-ink/45 dark:text-panel/45">Hafta komut merkezi</p>
              <h2 className="text-lg font-semibold">{weekRangeLabel(weekStart)}</h2>
            </div>
            <span className="grid h-9 w-9 place-items-center rounded-md bg-ink text-panel dark:bg-panel dark:text-ink">
              <Activity size={17} />
            </span>
          </div>

          <div className="mb-3 h-2 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
            <div className="h-full rounded-full bg-moss" style={{ width: `${completion}%` }} />
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <Metric icon={<Target size={14} />} label="Plan" value={minutesLabel(plannedMinutes)} />
            <Metric icon={<Clock3 size={14} />} label="Gercek" value={minutesLabel(actualMinutes)} />
            <Metric icon={<CheckCircle2 size={14} />} label="Biten" value={`${doneCount}/${activeTasks.length}`} />
          </div>

          <div className="mt-3 grid grid-cols-7 gap-1">
            {Array.from({ length: 7 }, (_, index) => {
              const dayTasks = activeTasks.filter((task) => (taskDayIndexById.get(task.id) ?? 0) === index);
              const dayActual = dayTasks.reduce((total, task) => total + task.actualMinutes, 0);
              const dayPlanned = dayTasks.reduce((total, task) => total + task.plannedMinutes, 0);
              const intensity = clampPercent((dayActual / Math.max(dayPlanned, 1)) * 100);
              return (
                <div
                  key={index}
                  className="h-8 rounded border border-ink/5 bg-moss/15 dark:border-white/10"
                  title={`${intensity}%`}
                >
                  <div className="h-full rounded bg-moss" style={{ opacity: Math.max(0.12, intensity / 100) }} />
                </div>
              );
            })}
          </div>
        </div>

        <div className="pointer-events-auto mt-3 rounded-md border border-line bg-white/88 p-3 shadow-soft backdrop-blur dark:border-white/10 dark:bg-[#1b1f24]/92">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Bugunun sirasi</h2>
            <span className="text-xs text-ink/45 dark:text-panel/45">{todayTasks.length} blok</span>
          </div>

          <div className="space-y-2">
            {todayTasks.length > 0 ? (
              todayTasks.map(({ task }) => (
                <button
                  key={task.id}
                  className="group flex w-full items-center gap-3 rounded-md border border-line bg-panel/70 p-2 text-left transition hover:border-ink/25 dark:border-white/10 dark:bg-white/[0.05] dark:hover:border-white/25"
                  type="button"
                  onClick={() => {
                    start(task.id, task.title, 'pomodoro', task.plannedMinutes * 60);
                    void startTaskTimer(task.id);
                  }}
                >
                  <span className="h-8 w-1 rounded-full" style={{ backgroundColor: task.color }} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{task.title}</span>
                    <span className="text-xs text-ink/50 dark:text-panel/50">
                      {minutesLabel(task.actualMinutes)} / {minutesLabel(task.plannedMinutes)}
                    </span>
                    <span className="mt-1 block h-1 overflow-hidden rounded-full bg-ink/10 dark:bg-white/10">
                      <span className="block h-full rounded-full" style={{ width: `${taskProgress(task)}%`, backgroundColor: task.color }} />
                    </span>
                  </span>
                  <Play size={15} className="opacity-45 transition group-hover:opacity-100" />
                </button>
              ))
            ) : (
              <div className="rounded-md border border-dashed border-ink/20 p-2 dark:border-white/15">
                <button
                  className="flex h-12 w-full items-center justify-center rounded-md text-sm font-semibold text-ink/70 transition hover:bg-panel dark:text-panel/70 dark:hover:bg-white/[0.05]"
                  type="button"
                  onClick={() => openTaskDialog(todayIndex)}
                >
                  Bugune odak blogu ekle
                </button>
                <div className="mt-2 grid grid-cols-4 gap-1">
                  {quickFocusDurations.map((minutes) => (
                    <button
                      key={minutes}
                      className="h-8 rounded-md bg-ink/5 text-xs font-semibold text-ink/65 transition hover:bg-ink hover:text-panel dark:bg-white/[0.06] dark:text-panel/65 dark:hover:bg-panel dark:hover:text-ink"
                      type="button"
                      onClick={() => void handleQuickFocus(minutes)}
                    >
                      {minutes}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="pointer-events-auto mt-3 rounded-md border border-line bg-white/88 p-3 shadow-soft backdrop-blur dark:border-white/10 dark:bg-[#1b1f24]/92">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
              <BookImage size={15} />
              Bugunun tekrarlari
            </h2>
            <span className="text-xs text-ink/45 dark:text-panel/45">{dueReviews.length} tekrar</span>
          </div>

          <div className="space-y-2">
            {dueReviews.length > 0 ? (
              dueReviews.map((review) => {
                const overdue = review.scheduledFor.slice(0, 10) < todayKey();
                return (
                  <article
                    key={review.id}
                    className="rounded-md border border-line bg-panel/70 p-2 dark:border-white/10 dark:bg-white/[0.05]"
                  >
                    <div className="mb-2 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{review.taskTitle}</p>
                        <p className={['text-xs font-medium', overdue ? 'text-clay' : 'text-ink/50 dark:text-panel/50'].join(' ')}>
                          {overdue ? 'Gecikti' : 'Bugun'} - {review.intervalDays}. gun tekrari
                        </p>
                      </div>
                      <button
                        className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-moss text-white"
                        type="button"
                        title="Tekrar tamamlandi"
                        onClick={() => void handleCompleteReview(review.id)}
                      >
                        <CheckCircle2 size={15} />
                      </button>
                    </div>
                    <button
                      className="text-xs font-semibold text-ink/55 underline-offset-2 hover:underline dark:text-panel/55"
                      type="button"
                      onClick={() => setErrorBookOpen(true)}
                    >
                      Hata Defteri'nde ac
                    </button>
                  </article>
                );
              })
            ) : (
              <div className="rounded-md border border-dashed border-ink/20 p-3 text-center text-sm text-ink/50 dark:border-white/15 dark:text-panel/50">
                Bugune dusen tekrar yok.
              </div>
            )}
          </div>
        </div>

        <div className="pointer-events-auto mt-3 rounded-md border border-line bg-white/88 p-3 shadow-soft backdrop-blur dark:border-white/10 dark:bg-[#1b1f24]/92">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="inline-flex items-center gap-2 text-sm font-semibold">
              <Smartphone size={15} />
              Telefon akisi
            </h2>
            <span className={connected ? 'text-xs font-semibold text-moss' : 'text-xs text-ink/45 dark:text-panel/45'}>
              {connected ? 'bagli' : pairing ? 'hazir' : 'bekliyor'}
            </span>
          </div>

          <div className="space-y-2">
            {events.length > 0 ? (
              events.slice(0, 4).map((event) => (
                <article
                  key={`${event.type}-${'id' in event ? event.id : event.type}`}
                  className="rounded-md border border-line bg-panel/70 p-2 dark:border-white/10 dark:bg-white/[0.05]"
                >
                  <div className="mb-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{mobileEventLabel(event)}</p>
                      <p className="truncate text-xs text-ink/50 dark:text-panel/50">{mobileEventPreview(event)}</p>
                    </div>
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-ink/6 text-ink/55 dark:bg-white/[0.06] dark:text-panel/60">
                      {event.type === 'snapshot_created' ? <BookImage size={14} /> : event.type === 'quick_note' ? <Clipboard size={14} /> : <Radio size={14} />}
                    </span>
                  </div>
                  {event.type === 'snapshot_created' ? (
                    <button
                      className="text-xs font-semibold text-ink/55 underline-offset-2 hover:underline dark:text-panel/55"
                      type="button"
                      onClick={() => void revealNode(event.weekStart, event.id, event.dayIndex)}
                    >
                      Tuvalde goster
                    </button>
                  ) : event.type === 'quick_note' ? (
                    <button
                      className="text-xs font-semibold text-ink/55 underline-offset-2 hover:underline dark:text-panel/55"
                      type="button"
                      onClick={() => void revealNode(weekStart, event.id, todayIndex)}
                    >
                      Notu bul
                    </button>
                  ) : null}
                </article>
              ))
            ) : (
              <div className="rounded-md border border-dashed border-ink/20 p-3 text-center text-sm text-ink/50 dark:border-white/15 dark:text-panel/50">
                Telefondan gelen not ve fotograf burada gorunecek.
              </div>
            )}
          </div>

          <button
            className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-md border border-line bg-white text-sm font-semibold dark:border-white/10 dark:bg-white/[0.06]"
            type="button"
            onClick={() => setMobilePanelOpen(true)}
          >
            <QrCode size={15} />
            QR panelini ac
          </button>
        </div>
          </motion.section>
        )}
      </AnimatePresence>

      {!(emptyWeek && timer.state === 'idle') ? (
      <aside className="absolute bottom-5 right-5 z-20">
        <motion.div
          layout
          className="w-[360px] overflow-hidden rounded-md border border-ink/10 bg-ink text-panel shadow-soft dark:border-white/10 dark:bg-panel dark:text-ink"
        >
          <div className="h-1 bg-panel/12 dark:bg-ink/10">
            <div className="h-full bg-skysoft dark:bg-moss" style={{ width: `${timerProgress}%` }} />
          </div>
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <p className="max-w-[150px] truncate text-sm font-medium">{timer.title}</p>
              <p className="inline-flex items-center gap-1 text-xs text-panel/60 dark:text-ink/60">
                <Radio size={12} />
                {timerStateLabel(timer.state)}
              </p>
            </div>
            <strong className="tabular-nums text-2xl font-semibold tracking-normal">{formatSeconds(timer.elapsedSeconds)}</strong>
            <div className="flex items-center gap-2">
              <button
                className="grid h-9 w-9 place-items-center rounded-md bg-panel text-ink dark:bg-ink dark:text-panel"
                title={timerPlayTitle(timer.state)}
                onClick={handleToggleTimer}
                disabled={timer.state === 'break'}
              >
                {timer.state === 'running' ? <Pause size={16} /> : <Play size={16} />}
              </button>
              <button
                className="grid h-9 w-9 place-items-center rounded-md bg-panel/12 text-panel dark:bg-ink/10 dark:text-ink"
                title="Bitir ve kaydet"
                onClick={() => void handleStop()}
              >
                <TimerReset size={16} />
              </button>
            </div>
          </div>
        </motion.div>
      </aside>
      ) : null}

      <AnimatePresence>
        {mobilePanelOpen && (
          <motion.section
            className="absolute inset-0 z-40 bg-ink/30 backdrop-blur-sm dark:bg-black/55"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setMobilePanelOpen(false)}
          >
            <motion.aside
              className="absolute bottom-0 right-0 top-0 flex w-full max-w-[420px] flex-col border-l border-line bg-panel shadow-soft dark:border-white/10 dark:bg-[#171a1f] dark:text-panel"
              initial={{ x: 36, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 36, opacity: 0 }}
              onClick={(event) => event.stopPropagation()}
            >
              <header className="flex h-16 items-center justify-between border-b border-line px-4 dark:border-white/10">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 place-items-center rounded-md bg-ink text-panel dark:bg-panel dark:text-ink">
                    <Smartphone size={18} />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold">Telefon Baglantisi</h2>
                    <p className="text-xs text-ink/55 dark:text-panel/55">Ayni Wi-Fi uzerinden kontrol paneli</p>
                  </div>
                </div>
                <button
                  className="grid h-9 w-9 place-items-center rounded-md border border-line bg-white dark:border-white/10 dark:bg-white/[0.06]"
                  title="Kapat"
                  type="button"
                  onClick={() => setMobilePanelOpen(false)}
                >
                  <X size={16} />
                </button>
              </header>

              <div className="flex-1 overflow-y-auto p-5">
                {pairing ? (
                  <>
                    <div className="mb-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
                      <p className="text-sm font-semibold">{pairing.lanEnabled ? 'Telefon erisimi acik' : 'Telefon erisimi kapali'}</p>
                      <p className="mt-1 text-xs text-ink/60 dark:text-panel/60">Yalnizca guvendiginiz ozel Wi-Fi aginda acin. Baglanti sifrelenmez. Kapatinca veya kodu yenileyince eski baglantilar iptal edilir.</p>
                      <button type="button" disabled={mobileAccessBusy || !isTauri()} onClick={() => void handlePhoneAccess(!pairing.lanEnabled)} className="mt-3 h-10 w-full rounded-md bg-ink px-3 text-sm font-semibold text-panel disabled:opacity-40 dark:bg-panel dark:text-ink">
                        {mobileAccessBusy ? 'Guncelleniyor...' : pairing.lanEnabled ? 'Telefon erisimini kapat' : 'Telefon erisimini ac'}
                      </button>
                      {pairing.lanEnabled && <button type="button" disabled={mobileAccessBusy} onClick={() => void handlePhoneAccess(true)} className="mt-2 h-9 w-full rounded-md border border-line text-sm">QR kodunu yenile</button>}
                      {!isTauri() && <p className="mt-2 text-xs">Telefon baglantisi masaustu surumunu gerektirir.</p>}
                      {mobileAccessError && <p role="alert" className="mt-2 text-xs text-clay">{mobileAccessError}</p>}
                    </div>
                    <div className="mb-4 grid grid-cols-3 gap-2 text-xs">
                      <div className="rounded-md border border-line bg-white p-2 dark:border-white/10 dark:bg-white/[0.05]">
                        <p className="text-ink/45 dark:text-panel/45">LAN</p>
                        <strong className={pairing.lanEnabled ? 'text-moss' : 'text-clay'}>{pairing.lanEnabled ? 'Acik' : 'Kapali'}</strong>
                      </div>
                      <div className="rounded-md border border-line bg-white p-2 dark:border-white/10 dark:bg-white/[0.05]">
                        <p className="text-ink/45 dark:text-panel/45">Host</p>
                        <strong className="break-all">{pairing.host}</strong>
                      </div>
                      <div className="rounded-md border border-line bg-white p-2 dark:border-white/10 dark:bg-white/[0.05]">
                        <p className="text-ink/45 dark:text-panel/45">Port</p>
                        <strong>{pairing.port}</strong>
                      </div>
                    </div>

                    <div className="rounded-md border border-line bg-white p-5 dark:border-white/10">
                      <div className="grid place-items-center rounded-md bg-white p-3">
                        {pairing.lanEnabled ? <QRCodeSVG value={pairing.dashboardUrl} size={232} /> : <div className="grid h-[232px] w-[232px] place-items-center text-center text-sm text-ink/60">QR kodu icin telefon erisimini acin.</div>}
                      </div>
                      <p className="mt-3 text-center text-xs text-ink/50 dark:text-panel/50">
                        Telefon kamerasi ile okut. Telefon ve PC ayni Wi-Fi aginda olmali.
                      </p>
                    </div>

                    <div className="mt-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.06]">
                      <p className="mb-2 text-xs font-medium text-ink/50 dark:text-panel/50">Telefon linki</p>
                      <p className="break-all text-sm">{pairing.lanEnabled ? pairing.dashboardUrl : 'Erisim kapaliyken baglanti paylasilmaz.'}</p>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2">
                      <button
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-md bg-ink px-3 text-sm font-semibold text-panel dark:bg-panel dark:text-ink"
                        type="button"
                        onClick={() => void handleCopyMobileLink()}
                        disabled={!pairing.lanEnabled}
                      >
                        {mobileLinkCopied ? <CheckCircle2 size={16} /> : <Clipboard size={16} />}
                        {mobileLinkCopied ? 'Kopyalandi' : 'Kopyala'}
                      </button>
                      <button
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold dark:border-white/10 dark:bg-white/[0.06]"
                        type="button"
                        onClick={() => void handleTestMobileLink()}
                      >
                        <Wifi size={16} />
                        {mobileLinkStatus === 'checking'
                          ? 'Test'
                          : mobileLinkStatus === 'ok'
                            ? 'Hazir'
                            : mobileLinkStatus === 'error'
                              ? 'Hata'
                              : 'Test'}
                      </button>
                      <button
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-md border border-line bg-white px-3 text-sm font-semibold dark:border-white/10 dark:bg-white/[0.06]"
                        type="button"
                        disabled={!pairing.lanEnabled}
                        onClick={() => { if (pairing.lanEnabled) window.open(pairing.dashboardUrl, '_blank', 'noopener,noreferrer'); }}
                      >
                        <ExternalLink size={16} />
                        Ac
                      </button>
                    </div>

                    <div className="mt-4 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.06]">
                      <div className="mb-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-semibold">Telefon kurulum sirasi</p>
                          <p className="text-xs text-ink/50 dark:text-panel/50">Ayni Wi-Fi uzerinden uc adim</p>
                        </div>
                        <span className="rounded-full bg-moss/15 px-2 py-1 text-[11px] font-semibold text-moss">
                          {connected ? 'Canli' : mobileLinkStatus === 'ok' ? 'Hazir' : 'Bekliyor'}
                        </span>
                      </div>
                      <div className="grid gap-2 text-xs">
                        <MobileTestStep done={mobileLinkStatus === 'ok' || connected} icon={<Wifi size={14} />} label="1. PC baglantisini test et" />
                        <MobileTestStep done={connected} icon={<Smartphone size={14} />} label="2. QR ile telefon panelini ac" />
                        <MobileTestStep done={Boolean(lastMobileEvent?.type === 'timer_started' || lastMobileEvent?.type === 'timer_paused' || lastMobileEvent?.type === 'timer_stopped')} icon={<TimerReset size={14} />} label="3. Telefondan bir odak blogu sec" />
                        <MobileTestStep done={Boolean(lastMobileEvent?.type === 'quick_note' || lastMobileEvent?.type === 'snapshot_created')} icon={<BookImage size={14} />} label="4. Not veya fotograf gonder" />
                      </div>
                      <div className="mt-3 rounded-md bg-ink/[0.04] p-2 text-xs text-ink/55 dark:bg-white/[0.05] dark:text-panel/55">
                        Son mobil olay: <strong className="text-ink dark:text-panel">{mobileEventLabel(lastMobileEvent)}</strong>
                      </div>
                    </div>

                    <div className="mt-4 rounded-md border border-line bg-white p-3 text-sm leading-relaxed text-ink/55 dark:border-white/10 dark:bg-white/[0.05] dark:text-panel/55">
                      Acilan panelden sayaci baslatabilir, hizli not veya soru fotografi gonderebilirsin.
                      Baglanti calismazsa telefonun PC ile ayni Wi-Fi aginda oldugundan emin ol.
                    </div>
                  </>
                ) : (
                  <div className="grid h-56 place-items-center rounded-md border border-dashed border-ink/20 text-sm text-ink/55 dark:border-white/15 dark:text-panel/55">
                    Telefon paneli hazirlaniyor.
                  </div>
                )}
              </div>
            </motion.aside>
          </motion.section>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {systemPanelOpen && (
          <motion.section
            className="absolute inset-0 z-40 bg-ink/30 backdrop-blur-sm dark:bg-black/55"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSystemPanelOpen(false)}
          >
            <motion.aside
              className="absolute bottom-0 right-0 top-0 flex w-full max-w-[420px] flex-col border-l border-line bg-panel shadow-soft dark:border-white/10 dark:bg-[#171a1f] dark:text-panel"
              initial={{ x: 36, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: 36, opacity: 0 }}
              onClick={(event) => event.stopPropagation()}
            >
              <header className="flex h-16 items-center justify-between border-b border-line px-4 dark:border-white/10">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 place-items-center rounded-md bg-ink text-panel dark:bg-panel dark:text-ink">
                    <ShieldCheck size={18} />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold">Sistem Durumu</h2>
                    <p className="text-xs text-ink/55 dark:text-panel/55">LAN, bildirim ve veri guvenligi</p>
                  </div>
                </div>
                <button
                  className="grid h-9 w-9 place-items-center rounded-md border border-line bg-white dark:border-white/10 dark:bg-white/[0.06]"
                  title="Kapat"
                  type="button"
                  onClick={() => setSystemPanelOpen(false)}
                >
                  <X size={16} />
                </button>
              </header>

              <div className="flex-1 overflow-y-auto p-4">
                <SystemStatusRow
                  icon={<Wifi size={16} />}
                  label="LAN sunucusu"
                  value={pairing ? `${pairing.host}:${pairing.port}` : 'Hazirlaniyor'}
                  state={pairing ? 'Hazir' : 'Beklemede'}
                />
                <SystemStatusRow
                  icon={<QrCode size={16} />}
                  label="Telefon paneli"
                  value={pairing?.dashboardUrl ?? 'QR linki bekleniyor'}
                  state={connected ? 'Bagli' : pairing ? 'Hazir' : 'Beklemede'}
                />
                <SystemStatusRow
                  icon={<Bell size={16} />}
                  label="Bildirimler"
                  value={appSettings?.eyeBreakEnabled ? 'Goz molasi ve su hatirlatici aktif' : 'Su hatirlatici aktif'}
                  state={appSettings ? 'Hazir' : 'Beklemede'}
                />
                <SystemStatusRow
                  icon={<Music2 size={16} />}
                  label="Ambiyans"
                  value={`${appSettings?.ambience ?? 'rain'} - ${appSettings?.ambienceVolume ?? 35}%`}
                  state={ambiencePlaying ? 'Calıyor' : 'Kapali'}
                />
                <SystemStatusRow
                  icon={<DatabaseBackup size={16} />}
                  label="Yedekleme"
                  value="Ayarlar > Veri guvenligi bolumunden alinabilir"
                  state="Hazir"
                />
                <div className="rounded-md border border-line bg-white p-3 text-sm dark:border-white/10 dark:bg-white/[0.05]">
                  <p className="mb-2 font-semibold">Odak varsayilanlari</p>
                  <div className="grid grid-cols-3 gap-2 text-xs">
                    <Metric icon={<TimerReset size={13} />} label="Odak" value={`${appSettings?.focusMinutes ?? 25} dk`} />
                    <Metric icon={<Clock3 size={13} />} label="Mola" value={`${appSettings?.breakMinutes ?? 5} dk`} />
                    <Metric icon={<Bell size={13} />} label="Su" value={`${appSettings?.waterReminderMinutes ?? 45} dk`} />
                  </div>
                </div>
              </div>
            </motion.aside>
          </motion.section>
        )}
      </AnimatePresence>

      <TaskDialog
        weekStart={weekStart}
        open={taskDialogOpen || Boolean(editingTask)}
        initialTask={editingTask}
        initialDayIndex={editingTask ? taskDayIndexById.get(editingTask.id) ?? taskDialogDayIndex : taskDialogDayIndex}
        initialStartMinutes={
          editingTask
            ? isoToStartMinutes(editingTask.startsAt) ?? taskStartMinutesById.get(editingTask.id) ?? taskDialogStartMinutes
            : taskDialogStartMinutes
        }
        onClose={() => {
          setTaskDialogOpen(false);
          setEditingTaskId(null);
        }}
        onSubmit={async (input) => {
          if (editingTask) {
            await updateTask(editingTask.id, input);
            setEditingTaskId(null);
            return;
          }

          await createTask(input);
        }}
      />

      <ErrorBookPanel
        open={errorBookOpen}
        onClose={() => setErrorBookOpen(false)}
        tasks={activeTasks}
        onRevealSnapshot={handleRevealSnapshot}
        onReviewsChanged={() => void listSpacedReviews().then(setSpacedReviews)}
        onCreateSample={async () => {
          await handleCreateSampleSnapshot();
          setErrorBookOpen(false);
        }}
        onOpenMobilePanel={() => {
          setErrorBookOpen(false);
          setMobilePanelOpen(true);
        }}
      />
      <TaskDetailPanel
        open={Boolean(detailTask)}
        task={detailTask}
        onClose={() => setDetailTaskId(null)}
        onStart={handleStartTask}
        onDone={(task) => void handleDetailDone(task)}
        onArchive={(task) => void handleDetailArchive(task)}
        onEdit={(task) => {
          setEditingTaskId(task.id);
          setDetailTaskId(null);
        }}
        onOpenErrorBook={() => {
          setDetailTaskId(null);
          setErrorBookOpen(true);
        }}
        onOpenMobilePanel={() => {
          setDetailTaskId(null);
          setMobilePanelOpen(true);
        }}
      />
      <WeeklyReportPanel open={weeklyReportOpen} weekStart={weekStart} onClose={() => setWeeklyReportOpen(false)} />
      <SettingsPanel
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false);
          void getAppSettings().then((settings) => {
            setAppSettings(settings);
            setDefaultTargetSeconds(settings.focusMinutes * 60);
          });
        }}
      />
    </div>
    </>
  );
}

function mobileEventLabel(event?: MobileEvent) {
  if (!event) return 'Henüz yok';
  if (event.type === 'timer_started') return 'Sayaç başlatıldı';
  if (event.type === 'timer_paused') return 'Sayaç duraklatıldı';
  if (event.type === 'timer_stopped') return 'Sayaç kaydedildi';
  if (event.type === 'quick_note') return 'Telefon notu geldi';
  if (event.type === 'snapshot_created') return 'Fotoğraf geldi';
  return 'Mobil olay';
}

function mobileEventPreview(event: MobileEvent) {
  if (event.type === 'quick_note') return event.body || 'Bos not';
  if (event.type === 'snapshot_created') return event.taskId ? 'Hata fotografi ders bloguna baglandi' : 'Hata fotografi gelen kutusunda';
  if (event.type === 'timer_started') return event.title;
  if (event.type === 'timer_paused') return `${Math.round(event.elapsedSeconds / 60)} dk sonra duraklatildi`;
  if (event.type === 'timer_stopped') return `${Math.round(event.elapsedSeconds / 60)} dk kaydedildi`;
  return 'Telefon olayi';
}

function MobileTestStep({ done, icon, label }: { done: boolean; icon: ReactNode; label: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-line bg-panel/60 px-2 py-2 dark:border-white/10 dark:bg-white/[0.04]">
      <span className="inline-flex min-w-0 items-center gap-2">
        <span className={done ? 'text-moss' : 'text-ink/35 dark:text-panel/35'}>{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      <span className={done ? 'text-moss' : 'text-ink/35 dark:text-panel/35'}>
        <CheckCircle2 size={14} />
      </span>
    </div>
  );
}

function OnboardingPanel({
  onAddTask,
  onClose,
  onOpenErrorBook,
  onOpenMobile,
  onPrint,
  onToggleAmbience,
}: {
  onAddTask: () => void;
  onClose: () => void;
  onOpenErrorBook: () => void;
  onOpenMobile: () => void;
  onPrint: () => void;
  onToggleAmbience: () => void;
}) {
  const steps = [
    { icon: <Plus size={15} />, label: 'Bugune odak blogu ekle', action: onAddTask },
    { icon: <Play size={15} />, label: 'Sayaçtan odak baslat', action: onClose },
    { icon: <Smartphone size={15} />, label: 'Telefon panelini ac', action: onOpenMobile },
    { icon: <BookImage size={15} />, label: 'Hata Defteri paneline bak', action: onOpenErrorBook },
    { icon: <Music2 size={15} />, label: 'Ambiyansi dene', action: onToggleAmbience },
    { icon: <Printer size={15} />, label: 'A4 çıktıyı onizle', action: onPrint },
  ];

  return (
    <motion.section
      className="absolute right-5 top-20 z-30 w-[min(420px,calc(100vw-40px))] rounded-md border border-line bg-white/94 p-4 text-ink shadow-soft backdrop-blur dark:border-white/10 dark:bg-[#171a1f]/96 dark:text-panel"
      initial={{ y: -10, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: -10, opacity: 0 }}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-md bg-ink text-panel dark:bg-panel dark:text-ink">
            <Focus size={18} />
          </span>
          <div>
            <h2 className="text-base font-semibold">Baslangic akisi</h2>
            <p className="text-xs text-ink/55 dark:text-panel/55">Planla, odaklan, telefondan yakala.</p>
          </div>
        </div>
        <button
          className="grid h-8 w-8 place-items-center rounded-md border border-line bg-panel/70 dark:border-white/10 dark:bg-white/[0.06]"
          title="Kapat"
          type="button"
          onClick={onClose}
        >
          <X size={15} />
        </button>
      </div>

      <div className="grid gap-2">
        {steps.map((step, index) => (
          <button
            key={step.label}
            className="flex h-11 items-center justify-between gap-3 rounded-md border border-line bg-panel/70 px-3 text-left text-sm font-semibold transition hover:border-ink/25 hover:bg-panel dark:border-white/10 dark:bg-white/[0.05] dark:hover:border-white/25"
            type="button"
            onClick={step.action}
          >
            <span className="inline-flex min-w-0 items-center gap-2">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-ink/5 text-ink/70 dark:bg-white/[0.08] dark:text-panel/70">
                {step.icon}
              </span>
              <span className="truncate">{step.label}</span>
            </span>
            <span className="text-xs text-ink/35 dark:text-panel/35">{index + 1}</span>
          </button>
        ))}
      </div>

      <button
        className="mt-3 inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-ink text-sm font-semibold text-panel dark:bg-panel dark:text-ink"
        type="button"
        onClick={onClose}
      >
        <CheckCircle2 size={15} />
        Hazirim
      </button>
    </motion.section>
  );
}

function WeeklyPrintSheet({
  activeTasks,
  actualMinutes,
  completion,
  doneCount,
  nodes,
  plannedMinutes,
  taskDayIndexById,
  taskStartMinutesById,
  weekStart,
}: {
  activeTasks: Task[];
  actualMinutes: number;
  completion: number;
  doneCount: number;
  nodes: Node<CanvasNodeData>[];
  plannedMinutes: number;
  taskDayIndexById: Map<string, number>;
  taskStartMinutesById: Map<string, number>;
  weekStart: string;
}) {
  const days = ['Pazartesi', 'Sali', 'Carsamba', 'Persembe', 'Cuma', 'Cumartesi', 'Pazar'];
  const generatedAt = format(new Date(), 'dd.MM.yyyy HH:mm');
  const taskNodeById = new Map(
    nodes
      .filter((node) => node.data.kind === 'task' && node.data.taskId)
      .map((node) => [String(node.data.taskId), node]),
  );
  const snapshotCountByTaskId = new Map<string, number>();
  const snapshotsByDay = new Map<number, number>();
  const notesByDay = new Map<number, number>();

  for (const node of nodes) {
    if (node.data.kind === 'snapshot') {
      const taskId = typeof node.data.taskId === 'string' ? node.data.taskId : null;
      const dayIndex = typeof node.data.dayIndex === 'number' ? node.data.dayIndex : null;
      if (taskId) snapshotCountByTaskId.set(taskId, (snapshotCountByTaskId.get(taskId) ?? 0) + 1);
      if (dayIndex !== null) snapshotsByDay.set(dayIndex, (snapshotsByDay.get(dayIndex) ?? 0) + 1);
    }

    if (node.data.kind === 'note') {
      const dayIndex = typeof node.data.dayIndex === 'number' ? node.data.dayIndex : null;
      if (dayIndex !== null) notesByDay.set(dayIndex, (notesByDay.get(dayIndex) ?? 0) + 1);
    }
  }

  const daySummaries = days.map((day, dayIndex) => {
    const dayTasks = activeTasks
      .filter((task) => (taskDayIndexById.get(task.id) ?? 0) === dayIndex)
      .sort((first, second) => (taskStartMinutesById.get(first.id) ?? 0) - (taskStartMinutesById.get(second.id) ?? 0));
    const planned = dayTasks.reduce((total, task) => total + task.plannedMinutes, 0);
    const actual = dayTasks.reduce((total, task) => total + task.actualMinutes, 0);
    const done = dayTasks.filter((task) => task.status === 'done').length;
    const date = format(addDays(new Date(`${weekStart}T00:00:00`), dayIndex), 'dd.MM');
    return {
      actual,
      date,
      day,
      dayIndex,
      done,
      notes: notesByDay.get(dayIndex) ?? 0,
      planned,
      snapshots: snapshotsByDay.get(dayIndex) ?? 0,
      tasks: dayTasks,
    };
  });
  const maxDayMinutes = Math.max(...daySummaries.map((day) => Math.max(day.planned, day.actual)), 1);
  const totalSnapshots = Array.from(snapshotCountByTaskId.values()).reduce((total, count) => total + count, 0);
  const totalNotes = Array.from(notesByDay.values()).reduce((total, count) => total + count, 0);

  return (
    <section className="deskflow-print-sheet">
      <div className="print-sheet-header">
        <div>
          <p className="print-eyebrow">DeskFlow Studio</p>
          <h1>A4 Haftalik Plan</h1>
          <p>{weekRangeLabel(weekStart)} - PDF/çıktı zamanı: {generatedAt}</p>
        </div>
        <div className="print-summary-grid">
          <PrintMetric label="Plan" value={minutesLabel(plannedMinutes)} />
          <PrintMetric label="Gercek" value={minutesLabel(actualMinutes)} />
          <PrintMetric label="Tamamlanan" value={`${doneCount}/${activeTasks.length}`} />
          <PrintMetric label="Hafta" value={`${completion}%`} />
          <PrintMetric label="Hata" value={`${totalSnapshots}`} />
          <PrintMetric label="Not" value={`${totalNotes}`} />
        </div>
      </div>

      <div className="print-week-strip">
        {daySummaries.map((day) => (
          <div key={day.day} className="print-week-strip-day">
            <span>{day.day.slice(0, 3)}</span>
            <div>
              <i style={{ height: `${Math.max(7, (Math.max(day.planned, day.actual) / maxDayMinutes) * 100)}%` }} />
            </div>
            <strong>{minutesLabel(day.actual)}</strong>
          </div>
        ))}
      </div>

      <div className="print-days-grid">
        {daySummaries.map((day) => {
          const dayProgress = clampPercent((day.actual / Math.max(day.planned, 1)) * 100);

          return (
            <article key={day.day} className="print-day-card">
              <div className="print-day-title">
                <strong>{day.day}</strong>
                <span>{day.date}</span>
              </div>
              <div className="print-day-progress">
                <div style={{ width: `${dayProgress}%` }} />
              </div>
              <div className="print-day-totals">
                <span>Plan {minutesLabel(day.planned)}</span>
                <span>Gercek {minutesLabel(day.actual)}</span>
              </div>
              <div className="print-day-badges">
                <span>{day.done}/{day.tasks.length} bitti</span>
                <span>{day.snapshots} hata</span>
                <span>{day.notes} not</span>
              </div>
              <div className="print-task-list">
                {day.tasks.length > 0 ? (
                  day.tasks.map((task) => {
                    const node = taskNodeById.get(task.id);
                    const startMinutes = taskStartMinutesById.get(task.id) ?? null;
                    const scheduleLabel = String(node?.data.meta.scheduleLabel ?? formatTimeRange(startMinutes, task.plannedMinutes));
                    const taskActualProgress = clampPercent((task.actualMinutes / Math.max(task.plannedMinutes, 1)) * 100);
                    const snapshotCount = snapshotCountByTaskId.get(task.id) ?? 0;

                    return (
                      <div key={task.id} className="print-task-card">
                        <div className="print-task-color" style={{ background: task.color }} />
                        <div>
                          <div className="print-task-heading">
                            <strong>{task.title}</strong>
                            <b>{task.status === 'done' ? 'Bitti' : task.status === 'active' ? 'Aktif' : 'Plan'}</b>
                          </div>
                          <p>{task.subject || 'Odak blogu'} - {scheduleLabel}</p>
                          <div className="print-task-progress">
                            <i style={{ width: `${taskActualProgress}%`, background: task.color }} />
                          </div>
                          <span>
                            {minutesLabel(task.actualMinutes)} / {minutesLabel(task.plannedMinutes)}
                            {snapshotCount > 0 ? ` - ${snapshotCount} hata fotografi` : ''}
                          </span>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="print-empty">Bos</div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <div className="print-footer">
        <span>Local-first verilerden olusturuldu.</span>
        <span>DeskFlow Studio</span>
      </div>
    </section>
  );
}

function PrintMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="print-metric">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function Metric({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-md border border-line bg-panel/70 p-2 dark:border-white/10 dark:bg-white/[0.05]">
      <div className="mb-1 flex items-center gap-1 text-ink/45 dark:text-panel/45">
        {icon}
        <span>{label}</span>
      </div>
      <strong className="block truncate text-sm">{value}</strong>
    </div>
  );
}

function SystemStatusRow({
  icon,
  label,
  value,
  state,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  state: string;
}) {
  return (
    <div className="mb-3 rounded-md border border-line bg-white p-3 dark:border-white/10 dark:bg-white/[0.05]">
      <div className="mb-2 flex items-center justify-between gap-3">
        <span className="inline-flex min-w-0 items-center gap-2 text-sm font-semibold">
          {icon}
          {label}
        </span>
        <span className="shrink-0 rounded-full bg-moss/15 px-2 py-1 text-[11px] font-semibold text-moss">
          {state}
        </span>
      </div>
      <p className="break-all text-xs leading-relaxed text-ink/55 dark:text-panel/55">{value}</p>
    </div>
  );
}
