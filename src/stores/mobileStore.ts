import { create } from 'zustand';
import type { MobileEvent, PairingInfo } from '../types/domain';
import { getPairingInfo, isTauri } from '../lib/tauri';

interface MobileStore {
  pairing?: PairingInfo;
  connected: boolean;
  events: MobileEvent[];
  socket?: WebSocket;
  init: () => Promise<void>;
  disconnect: () => void;
}

export const useMobileStore = create<MobileStore>((set, get) => ({
  connected: false,
  events: [],
  init: async () => {
    const old = get().socket;
    if (old) { old.onclose = null; old.close(); }
    const pairing = await getPairingInfo();
    set({ pairing, connected: false, socket: undefined });
    if (!isTauri()) return;
    const wsUrl = `ws://127.0.0.1:${pairing.port}/ws/${pairing.token}`;
    const socket = new WebSocket(wsUrl);

    socket.onopen = () => set({ connected: true });
    socket.onclose = () => {
      if (get().socket !== socket) return;
      set({ connected: false });
      window.setTimeout(() => {
        if (get().socket === socket) void get().init().catch(() => set({ connected: false }));
      }, 1000);
    };
    socket.onmessage = (message) => {
      try {
        const event = JSON.parse(message.data) as MobileEvent;
        set((state) => ({ events: [event, ...state.events].slice(0, 30) }));
      } catch {
        set((state) => state);
      }
    };

    set({ pairing, socket });
  },
  disconnect: () => {
    get().socket?.close();
    set({ socket: undefined, connected: false });
  },
}));
