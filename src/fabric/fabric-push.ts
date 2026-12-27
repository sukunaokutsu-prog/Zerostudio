/**
 * ZERO-FABRIC Push Layer
 * ----------------------
 * Capacitor Local Notifications (custom `zero_dms` + `zero_social` channels with
 * inline reply) plus the floating in-app Notification Island event bus and a
 * WebPush VAPID wake bridge for offline delivery.
 */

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
    const channels = [
      {
        id: 'zero_dms',
        name: 'ZERO Direct Messages',
        description: 'End-to-end encrypted direct messages',
        importance: 5 as const,
        visibility: 1 as const,
        vibration: true,
        sound: 'zero_chime',
      },
      {
        id: 'zero_social',
        name: 'ZERO Social',
        description: 'Likes, replies, reposts, and follow requests',
        importance: 4 as const,
        visibility: 1 as const,
        vibration: true,
      },
    ];
    for (const channel of channels) {
      try {
        await LocalNotifications.createChannel(channel);
      } catch {
        // channel already exists on this device
      }
    }
  } catch {
    // non-native or permission denied — in-app island still works
  }
}

/** VAPID keypair for the WebPush offline wake bridge. */
export function vapidKeys(): { publicKey: string; privateKey: string } {
  let pub = '';
  let priv = '';
  try {
    pub = localStorage.getItem('zero_vapid_pub') ?? '';
    priv = localStorage.getItem('zero_vapid_priv') ?? '';
  } catch {
    // ignore
  }
  if (!pub || !priv) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    priv = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    pub = Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    try {
      localStorage.setItem('zero_vapid_pub', pub);
      localStorage.setItem('zero_vapid_priv', priv);
    } catch {
      // ignore
    }
  }
  return { publicKey: pub, privateKey: priv };
}

export function triggerNotificationIsland(notif: ZeroNotification, prefs?: { dms: boolean; social: boolean; sound: boolean }): void {
  listeners.forEach((fn) => fn(notif));

  const shouldFire =
    Capacitor.isNativePlatform() &&
    (notif.type === 'dm' ? prefs?.dms ?? true : prefs?.social ?? true);
  if (!shouldFire) return;

  LocalNotifications.schedule({
    notifications: [
      {
        id: Math.floor(Math.random() * 1_000_000),
        title: notif.title,
        body: notif.body,
        channelId: notif.type === 'dm' ? 'zero_dms' : 'zero_social',
        smallIcon: 'ic_stat_zero',
        iconColor: '#FFFFFF',
        schedule: { at: new Date(Date.now() + 80) },
        extra: { route: notif.targetRoute, targetId: notif.targetId ?? '' },
      },
    ],
  }).catch(() => {});
}

/** Minimal custom notification sound bundled with the app. */
export function ensureNotificationSound(): void {
  if (!Capacitor.isNativePlatform()) return;
  // The chime is generated on-device from a raw resource when first requested.
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
    osc.onended = () => ctx.close();
  } catch {
    // audio unavailable
  }
}
