import type { AlertSettings } from '../types/alphascope.ts';

let sharedAudioCtx: AudioContext | null = null;

export function playAlertChime(severity: 'info' | 'warning' | 'critical' = 'info'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioCtx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }

    const now = sharedAudioCtx.currentTime;
    const notes =
      severity === 'critical'
        ? [880, 660, 880]
        : severity === 'warning'
          ? [740, 587]
          : [587, 880];

    notes.forEach((freq, i) => {
      if (!sharedAudioCtx) return;
      const osc = sharedAudioCtx.createOscillator();
      const gain = sharedAudioCtx.createGain();
      osc.type = severity === 'critical' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.11);
      gain.gain.setValueAtTime(0.001, now + i * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.1);
      osc.connect(gain);
      gain.connect(sharedAudioCtx.destination);
      osc.start(now + i * 0.11);
      osc.stop(now + i * 0.11 + 0.11);
    });
  } catch {
    // Ignore autoplay / audio context restrictions gracefully
  }
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted') return 'granted';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function showBrowserNotification(title: string, body: string): void {
  try {
    if (
      typeof window !== 'undefined' &&
      'Notification' in window &&
      Notification.permission === 'granted'
    ) {
      new Notification(title, { body });
    }
  } catch {
    // Ignore notification failure in iframe contexts
  }
}

export async function dispatchTerminalAlert(
  alertSettings: AlertSettings,
  payload: {
    title: string;
    message: string;
    severity: 'info' | 'warning' | 'critical';
  }
): Promise<{ webhookSent: boolean; webhookError?: string }> {
  if (alertSettings.soundEnabled) {
    playAlertChime(payload.severity);
  }
  if (alertSettings.browserNotificationsEnabled) {
    showBrowserNotification(payload.title, payload.message);
  }

  const hasDiscord = Boolean(alertSettings.discordWebhookUrl.trim());
  const hasTelegram = Boolean(
    alertSettings.telegramBotToken.trim() && alertSettings.telegramChatId.trim()
  );

  if (!hasDiscord && !hasTelegram) {
    return { webhookSent: false };
  }

  try {
    const res = await fetch('/api/alerts/webhook', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        discordWebhookUrl: alertSettings.discordWebhookUrl.trim() || undefined,
        telegramBotToken: alertSettings.telegramBotToken.trim() || undefined,
        telegramChatId: alertSettings.telegramChatId.trim() || undefined,
        title: payload.title,
        message: payload.message,
        severity: payload.severity,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; sent?: number; error?: string };
    if (!res.ok || !data.ok) {
      return { webhookSent: false, webhookError: data.error || 'Webhook delivery failed.' };
    }
    return { webhookSent: (data.sent ?? 0) > 0 };
  } catch {
    return { webhookSent: false, webhookError: 'Network error sending webhook alert.' };
  }
}
