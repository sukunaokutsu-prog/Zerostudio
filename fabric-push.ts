import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import type { ZeroNotification } from '../types/zero';

type IslandListener = (notif: ZeroNotification) => void;

const listeners = new Set<IslandListener>();

export function onNotificationIsland(listener: IslandListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function initNotificationChannels(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await LocalNotifications.requestPermissions();
    await LocalNotifications.createChannel({
      id: 'zero_dms',
      name: 'ZERO Direct Messages',
      description: 'End-to-end encrypted direct messages',
      importance: 5,
      visibility: 0,
      vibration: true,
    });
    await LocalNotifications.createChannel({
      id: 'zero_social',
      name: 'ZERO Social',
      description: 'Likes, replies, reposts, and follow requests',
      importance: 4,
      visibility: 1,
      vibration: true,
    });
  } catch {
    // ignore in non-native environments
  }
}

export function triggerNotificationIsland(notif: ZeroNotification): void {
  listeners.forEach((fn) => fn(notif));

  if (Capacitor.isNativePlatform()) {
    LocalNotifications.schedule({
      notifications: [
        {
          id: Math.floor(Math.random() * 1000000),
          title: notif.title,
          body: notif.body,
          channelId: notif.type === 'dm' ? 'zero_dms' : 'zero_social',
          smallIcon: 'ic_stat_zero',
          iconColor: '#FFFFFF',
          schedule: { at: new Date(Date.now() + 80) },
        },
      ],
    }).catch(() => {});
  }
}
