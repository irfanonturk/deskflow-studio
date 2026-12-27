/* global process, setTimeout, fetch, WebSocket, Buffer, console */

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const chromePath = process.env.CHROME_PATH ?? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const appUrl = process.env.DESKFLOW_UI_URL ?? 'http://localhost:1420/';
const debugPort = Number(process.env.DESKFLOW_DEBUG_PORT ?? 9223);
const profileDir = mkdtempSync(join(tmpdir(), 'deskflow-smoke-'));
const screenshotPath = process.env.SMOKE_SCREENSHOT ?? join(process.cwd(), 'tmp-ui-smoke.png');

const chrome = spawn(chromePath, [
  '--headless=new',
  `--remote-debugging-port=${debugPort}`,
  `--user-data-dir=${profileDir}`,
  '--no-first-run',
  '--disable-gpu',
  '--window-size=1440,900',
  appUrl,
], {
  stdio: 'ignore',
});

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getJson(url, attempts = 40) {
  let lastError;
  for (let index = 0; index < attempts; index += 1) {
    try {
      const response = await fetch(url);
      if (response.ok) return response.json();
    } catch (error) {
      lastError = error;
    }
    await sleep(250);
  }
  throw lastError ?? new Error(`Could not fetch ${url}`);
}

function createCdp(wsUrl) {
  const socket = new WebSocket(wsUrl);
  let nextId = 1;
  const pending = new Map();
  const events = new Map();

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
      return;
    }

    const handlers = events.get(message.method) ?? [];
    for (const handler of handlers) handler(message.params);
  });

  return {
    ready: new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    }),
    once(method) {
      return new Promise((resolve) => {
        const handlers = events.get(method) ?? [];
        handlers.push(resolve);
        events.set(method, handlers);
      });
    },
    send(method, params = {}) {
      const id = nextId;
      nextId += 1;
      const promise = new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
      });
      socket.send(JSON.stringify({ id, method, params }));
      return promise;
    },
    close() {
      socket.close();
    },
  };
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text ?? 'Runtime evaluation failed');
  }
  return result.result.value;
}

async function waitFor(cdp, expression, label, attempts = 60) {
  for (let index = 0; index < attempts; index += 1) {
    if (await evaluate(cdp, expression)) return;
    await sleep(250);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const checks = [];

try {
  const pages = await getJson(`http://127.0.0.1:${debugPort}/json/list`);
  const page = pages.find((item) => item.url.startsWith(appUrl));
  if (!page?.webSocketDebuggerUrl) throw new Error('Chrome page target not found');

  const cdp = createCdp(page.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: "localStorage.setItem('deskflow.onboarding.dismissed', 'true');",
  });
  const loaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.reload', { ignoreCache: true });
  await loaded;
  await waitFor(cdp, 'document.readyState === "complete"', 'page load');
  await waitFor(cdp, 'document.body?.innerText?.includes("DeskFlow Studio")', 'app render');

  // The command panel starts collapsed; open it before checking its content.
  await evaluate(cdp, `document.querySelector('button[title="Sol paneli goster"]')?.click()`);
  await waitFor(cdp, 'document.body?.innerText?.includes("Bugunun sirasi")', 'command panel');

  const appText = await evaluate(cdp, 'document.body.innerText');
  checks.push(['main title', appText.includes('DeskFlow Studio')]);
  checks.push(['weekly toolbar', appText.includes('Haftalik panorama')]);
  checks.push(['left panel', appText.includes('Bugunun sirasi')]);

  await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
  await waitFor(cdp, 'Boolean(document.querySelector(".deskflow-print-sheet"))', 'print sheet');
  const printVisible = await evaluate(
    cdp,
    `
    (() => {
      const sheet = document.querySelector('.deskflow-print-sheet');
      const screen = document.querySelector('.screen-app');
      if (!sheet || !screen) return false;
      return getComputedStyle(sheet).display !== 'none' && getComputedStyle(screen).display === 'none';
    })()
    `,
  );
  const printText = await evaluate(cdp, 'document.querySelector(".deskflow-print-sheet")?.textContent ?? ""');
  checks.push(['print sheet visible', printVisible]);
  checks.push(['print sheet content', printText.includes('A4 Haftalik Plan') && printText.includes('Tamamlanan')]);
  await cdp.send('Emulation.setEmulatedMedia', { media: 'screen' });
  await waitFor(cdp, 'document.body?.innerText?.includes("Bugunun sirasi")', 'screen media restore');

  await evaluate(cdp, `document.querySelector('button[title="Duzenle"]')?.click()`);
  await waitFor(cdp, 'Boolean(document.querySelector("form"))', 'task editor');
  checks.push(['edit opens only the task dialog', (await evaluate(cdp, `document.querySelectorAll('button[title="Kapat"]').length`)) === 1]);
  await evaluate(cdp, `document.querySelector('form button[title="Kapat"]')?.click()`);
  await sleep(250);
  await evaluate(cdp, `document.querySelector('.react-flow__node h3')?.click()`);
  await waitFor(cdp, 'Boolean(document.querySelector(\'button[title="Kapat"]\'))', 'task detail panel');
  checks.push(['card body opens task details', (await evaluate(cdp, `document.querySelectorAll('button[title="Kapat"]').length`)) === 1]);
  await evaluate(cdp, `document.querySelector('button[title="Kapat"]')?.click()`);
  await sleep(250);

  const clickedSystem = await evaluate(
    cdp,
    `
    (() => {
      const buttons = [...document.querySelectorAll('button')];
      const button = buttons.find((item) => item.title === 'Sistem durumu');
      if (!button) return false;
      button.click();
      return true;
    })()
    `,
  );
  if (!clickedSystem) {
    const titles = await evaluate(cdp, `[...document.querySelectorAll('button')].map((button) => button.title || button.innerText.trim()).filter(Boolean)`);
    throw new Error(`System status button not found. Buttons: ${titles.join(' | ')}`);
  }
  await waitFor(cdp, 'document.body?.innerText?.includes("Sistem Durumu")', 'system panel');
  const systemText = await evaluate(cdp, 'document.body.innerText');
  checks.push(['system panel lan', systemText.includes('LAN sunucusu')]);
  checks.push(['system panel backup', systemText.includes('Yedekleme')]);

  await evaluate(cdp, `document.querySelector('button[title="Kapat"]')?.click()`);
  await sleep(250);

  const clickedMobilePanel = await evaluate(
    cdp,
    `
    (() => {
      const buttons = [...document.querySelectorAll('button')];
      const button = buttons.find((item) => item.title === 'Telefon QR paneli');
      if (!button) return false;
      button.click();
      return true;
    })()
    `,
  );
  if (!clickedMobilePanel) {
    const titles = await evaluate(cdp, `[...document.querySelectorAll('button')].map((button) => button.title || button.innerText.trim()).filter(Boolean)`);
    throw new Error(`Mobile QR button not found. Buttons: ${titles.join(' | ')}`);
  }
  await waitFor(cdp, 'document.body?.innerText?.includes("Telefon Baglantisi")', 'mobile QR panel');
  const mobilePanelText = await evaluate(cdp, 'document.body.innerText');
  checks.push(['mobile panel title', mobilePanelText.includes('Telefon Baglantisi')]);
  checks.push(['mobile panel network cards', ['LAN', 'Host', 'Port'].every((text) => mobilePanelText.includes(text))]);
  checks.push(['mobile panel link actions', ['Telefon linki', 'Kopyala', 'Test', 'Ac'].every((text) => mobilePanelText.includes(text))]);
  checks.push(['mobile panel guidance', mobilePanelText.includes('ayni Wi-Fi') || mobilePanelText.includes('ayni Wi-Fi aginda')]);
  checks.push(['mobile panel test flow', ['Telefon kurulum sirasi', 'PC baglantisini test et', 'Telefondan bir odak blogu sec', 'Son mobil olay'].every((text) => mobilePanelText.includes(text))]);

  await evaluate(cdp, `document.querySelector('button[title="Kapat"]')?.click()`);
  await sleep(250);

  await evaluate(
    cdp,
    `
    (() => {
      const button = [...document.querySelectorAll('button')].find((item) => item.title === 'Bu blokla odaklan');
      button?.click();
      return Boolean(button);
    })()
    `,
  );
  await waitFor(cdp, 'document.body?.innerText?.includes("Odak akiyor")', 'timer running');
  checks.push(['card start flow', (await evaluate(cdp, 'document.body.innerText')).includes('Odak akiyor')]);
  checks.push(['start leaves task details closed', (await evaluate(cdp, `document.querySelectorAll('button[title="Kapat"]').length`)) === 0]);

  await evaluate(
    cdp,
    `
    (() => {
      const button = [...document.querySelectorAll('button')].find((item) => item.title === 'Tamamlandi yap');
      button?.click();
      return Boolean(button);
    })()
    `,
  );
  await waitFor(cdp, 'document.body?.innerText?.includes("Tamamlandi")', 'task done state');
  checks.push(['card done flow', (await evaluate(cdp, 'document.body.innerText')).includes('Tamamlandi')]);

  await evaluate(cdp, `document.querySelector('button[title="Hızlı görev ekle"]')?.click()`);
  await waitFor(cdp, 'document.body?.innerText?.includes("Hizli odak ekle")', 'quick focus dialog');
  const dialogText = await evaluate(cdp, 'document.body.innerText');
  checks.push(['quick dialog title', dialogText.includes('Hizli odak ekle')]);
  checks.push(['quick durations', ['25 dk', '45 dk', '60 dk', '90 dk'].every((text) => dialogText.includes(text))]);
  checks.push(['quick schedule controls', dialogText.includes('Baslangic saati') && ['08:00', '10:00', '13:00', '16:00'].every((text) => dialogText.includes(text))]);
  await evaluate(
    cdp,
    `
    (() => {
      const title = document.querySelector('input[placeholder="Matematik: Fonksiyon denemesi"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(title, 'Smoke Test Odak');
      title.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'Smoke Test Odak' }));
      const button = [...document.querySelectorAll('button')].find((item) => item.innerText.includes('Tuvale ekle'));
      button?.click();
      return Boolean(button);
    })()
    `,
  );
  await waitFor(cdp, 'document.body?.innerText?.includes("Smoke Test Odak")', 'created task card');
  checks.push(['quick create flow', (await evaluate(cdp, 'document.body.innerText')).includes('Smoke Test Odak')]);

  await evaluate(cdp, `document.querySelector('button[title="Kapat"]')?.click()`);
  await sleep(250);
  await evaluate(cdp, `document.querySelector('button[title="Hata Defteri"]')?.click()`);
  await waitFor(cdp, 'document.body?.innerText?.includes("Hata Defteri") && document.body?.innerText?.includes("Bekleyen")', 'error book panel');
  const errorBookText = await evaluate(cdp, 'document.body.innerText');
  checks.push(['error book filters', ['Tumu', 'Bekleyen', 'Tekrar', 'Planli', 'Cozuldu', 'Arsiv'].every((text) => errorBookText.includes(text))]);
  checks.push(['error book summary', errorBookText.includes('aktif fotograf') && errorBookText.includes('arsiv')]);
  await evaluate(
    cdp,
    `
    (() => {
      const button = [...document.querySelectorAll('button')].find((item) => item.innerText.includes('Tekrar'));
      button?.click();
      return Boolean(button);
    })()
    `,
  );
  await waitFor(cdp, 'document.body?.innerText?.includes("1/") || document.body?.innerText?.includes("Buyuk onizleme")', 'error book preview');
  checks.push(['error book preview', (await evaluate(cdp, 'document.body.innerText')).includes('Cozuldu')]);
  await evaluate(
    cdp,
    `
    (() => {
      const imageButton = [...document.querySelectorAll('button')].find((item) =>
        item.querySelector('img[alt="Hata defteri fotografi"]')
      );
      imageButton?.click();
      return Boolean(imageButton);
    })()
    `,
  );
  await waitFor(cdp, 'document.body?.innerText?.includes("Buyuk onizleme")', 'error book large preview');
  checks.push(['error book large preview', (await evaluate(cdp, 'document.body.innerText')).includes('Buyuk onizleme')]);

  const screenshot = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
  writeFileSync(screenshotPath, Buffer.from(screenshot.data, 'base64'));

  cdp.close();
} finally {
  chrome.kill();
  await sleep(500);
  try {
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
  } catch {
    // Chrome can hold the temp profile briefly on Windows; the OS will clear it later.
  }
}

const failed = checks.filter(([, passed]) => !passed);
for (const [label, passed] of checks) {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
}
console.log(`SCREENSHOT ${screenshotPath}`);

if (failed.length > 0) {
  process.exitCode = 1;
}
