import { create } from 'zustand';
import type { FocusTimer, TimerMode } from '../types/domain';

interface TimerStore {
  timer: FocusTimer;
  start: (taskId: string, title: string, mode?: TimerMode, targetSeconds?: number) => void;
  setDefaultTargetSeconds: (targetSeconds: number) => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  syncFromStorage: () => void;
  tick: () => void;
}

const storageKey = 'deskflow.timer';

const initialTimer: FocusTimer = {
  title: 'Odak seçilmedi',
  mode: 'pomodoro',
  state: 'idle',
  elapsedSeconds: 0,
  targetSeconds: 25 * 60,
};

function readTimer() {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return initialTimer;
    const timer = JSON.parse(raw) as FocusTimer;
    return {
      ...initialTimer,
      ...timer,
      elapsedSeconds: Number.isFinite(timer.elapsedSeconds) ? timer.elapsedSeconds : 0,
      targetSeconds: Number.isFinite(timer.targetSeconds) ? timer.targetSeconds : initialTimer.targetSeconds,
    };
  } catch {
    return initialTimer;
  }
}

function writeTimer(timer: FocusTimer) {
  window.localStorage.setItem(storageKey, JSON.stringify(timer));
}

function currentElapsed(timer: FocusTimer) {
  if (timer.state !== 'running' || !timer.startedAt) return timer.elapsedSeconds;
  const baseElapsedSeconds = timer.baseElapsedSeconds ?? timer.elapsedSeconds;
  const startedAt = new Date(timer.startedAt).getTime();
  const deltaSeconds = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  return baseElapsedSeconds + deltaSeconds;
}

export const useTimerStore = create<TimerStore>((set) => ({
  timer: readTimer(),
  start: (taskId, title, mode = 'pomodoro', targetSeconds = 25 * 60) => {
    const timer = {
        taskId,
        title,
        mode,
        state: 'running',
        startedAt: new Date().toISOString(),
        baseElapsedSeconds: 0,
        elapsedSeconds: 0,
        targetSeconds,
      } satisfies FocusTimer;
    writeTimer(timer);
    set({ timer });
  },
  setDefaultTargetSeconds: (targetSeconds) =>
    set((state) => {
      if (state.timer.state !== 'idle') return state;
      const timer = {
        ...state.timer,
        targetSeconds,
      } satisfies FocusTimer;
      writeTimer(timer);
      return { timer };
    }),
  pause: () =>
    set((state) => {
      const elapsedSeconds = currentElapsed(state.timer);
      const timer = {
        ...state.timer,
        state: 'paused',
        startedAt: undefined,
        baseElapsedSeconds: elapsedSeconds,
        elapsedSeconds,
      } satisfies FocusTimer;
      writeTimer(timer);
      return { timer };
    }),
  resume: () =>
    set((state) => {
      const timer = {
        ...state.timer,
        state: 'running',
        startedAt: new Date().toISOString(),
        baseElapsedSeconds: state.timer.elapsedSeconds,
      } satisfies FocusTimer;
      writeTimer(timer);
      return { timer };
    }),
  stop: () =>
    set((state) => {
      const timer = {
        ...state.timer,
        state: 'idle',
        taskId: undefined,
        startedAt: undefined,
        baseElapsedSeconds: 0,
        elapsedSeconds: 0,
      } satisfies FocusTimer;
      writeTimer(timer);
      return { timer };
    }),
  syncFromStorage: () => set({ timer: readTimer() }),
  tick: () =>
    set((state) => {
      if (state.timer.state !== 'running') return state;
      const elapsedSeconds = currentElapsed(state.timer);
      const timer = {
        ...state.timer,
        elapsedSeconds,
        state:
          state.timer.mode === 'pomodoro' && elapsedSeconds >= state.timer.targetSeconds
            ? 'break'
            : state.timer.state,
      } satisfies FocusTimer;
      writeTimer(timer);
      return {
        timer,
      };
    }),
}));
