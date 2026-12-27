/**
 * Saving and sharing. On the web this triggers a local download / system share sheet;
 * inside the Capacitor Android shell it writes to the app's Documents folder and can
 * hand the file to the Android share sheet. No network calls are involved.
 */

export type SaveOutcome = 'downloaded' | 'saved' | 'shared';

interface NativeCapacitor {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

function capacitor(): NativeCapacitor | undefined {
  return (globalThis as { Capacitor?: NativeCapacitor }).Capacitor;
}

export function isNativePlatform(): boolean {
  try {
    return capacitor()?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function blobFor(bytes: Uint8Array, mimeType: string): Blob {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: mimeType });
}

export async function saveFile(file: { name: string; bytes: Uint8Array; mimeType: string }): Promise<SaveOutcome> {
  if (isNativePlatform()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem');
    const data = toBase64(file.bytes);
    try {
      // Public Documents/PageForge on Android 10+; older devices fall back below.
      await Filesystem.writeFile({
        path: `PageForge/${file.name}`,
        data,
        directory: Directory.Documents,
        recursive: true,
      });
      return 'saved';
    } catch {
      // Fallback: hand the file to the system share/save sheet from the app cache.
      const written = await Filesystem.writeFile({
        path: file.name,
        data,
        directory: Directory.Cache,
        recursive: true,
      });
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: file.name, url: written.uri, dialogTitle: 'Save from PageForge' });
      return 'shared';
    }
  }

  const url = URL.createObjectURL(blobFor(file.bytes, file.mimeType));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

export async function shareFile(file: { name: string; bytes: Uint8Array; mimeType: string }): Promise<boolean> {
  if (isNativePlatform()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);
    const written = await Filesystem.writeFile({
      path: file.name,
      data: toBase64(file.bytes),
      directory: Directory.Cache,
      recursive: true,
    });
    await Share.share({ title: file.name, url: written.uri, dialogTitle: 'Share from PageForge' });
    return true;
  }

  const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
  const payload: ShareData = {
    files: [new File([blobFor(file.bytes, file.mimeType)], file.name, { type: file.mimeType })],
    title: file.name,
  };
  if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare(payload))) {
    try {
      await nav.share(payload);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function canShareFiles(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}
