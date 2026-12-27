import React from 'react';
import ReactDOM from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import './styles.css';
import { App } from './ui/App';
import { invoke, isTauri } from '@tauri-apps/api/core';

const root = ReactDOM.createRoot(document.getElementById('root')!);

async function start() {
  if (isTauri()) {
    root.render(<main className="grid h-screen place-items-center bg-panel text-ink" role="status">DeskFlow Studio başlatılıyor…</main>);
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      ready = await invoke<boolean>('backend_ready');
      if (ready) break;
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }
    if (!ready) throw new Error('Backend startup timed out');
  }
  root.render(<React.StrictMode><App /></React.StrictMode>);
}

void start().catch((error) => {
  console.error('DeskFlow startup failed', error);
  root.render(<main className="grid h-screen place-items-center bg-panel px-6 text-center text-ink" role="alert">Uygulama başlatılamadı. Lütfen kapatıp yeniden açın.</main>);
});
