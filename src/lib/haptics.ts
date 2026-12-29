import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

/**
 * Native touch feedback. Every call is fire-and-forget and silently no-ops on the
 * web build or a device without a vibrator, so callers never need try/catch.
 */

const enabled = () => Capacitor.isNativePlatform();

export function hapticTap(style: ImpactStyle = ImpactStyle.Light): void {
  if (!enabled()) return;
  void Haptics.impact({ style }).catch(() => undefined);
}

export function hapticSuccess(): void {
  if (!enabled()) return;
  void Haptics.notification({ type: NotificationType.Success }).catch(() => undefined);
}

export function hapticError(): void {
  if (!enabled()) return;
  void Haptics.notification({ type: NotificationType.Error }).catch(() => undefined);
}
