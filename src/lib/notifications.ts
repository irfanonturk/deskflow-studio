import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import { isTauri } from './tauri';

interface DeskFlowNotification {
  title: string;
  body: string;
}

export async function notifyDeskFlow({ title, body }: DeskFlowNotification) {
  if (isTauri()) {
    let granted = await isPermissionGranted();
    if (!granted) {
      const permission = await requestPermission();
      granted = permission === 'granted';
    }

    if (granted) {
      sendNotification({ title, body });
    }
    return;
  }

  if (!('Notification' in window)) return;

  if (Notification.permission === 'default') {
    await Notification.requestPermission();
  }

  if (Notification.permission === 'granted') {
    new Notification(title, { body });
  }
}
