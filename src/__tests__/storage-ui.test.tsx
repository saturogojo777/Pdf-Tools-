// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { ThemeProvider } from '@/state/theme';
import { ToastProvider } from '@/state/toast';
import { LibraryProvider } from '@/state/library';
import { RouterProvider } from '@/state/router';
import { FilesScreen } from '@/screens/FilesScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';

/**
 * Phase 1 UI: when on-device storage is session-only, both Files and Settings say so.
 * The platform APIs are mocked here because jsdom's IndexedDB always works — the whole
 * point of the banner is the case where it does not.
 */

let mode: 'persistent' | 'memory' = 'memory';
let reason: 'unavailable' | 'blocked' | null = 'blocked';
let quota: { usage: number; quota: number } | null = null;

vi.mock('@/lib/fileStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/fileStore')>();
  return {
    ...actual,
    storageMode: () => mode,
    storageFallbackReason: () => reason,
    storageEstimate: async () => quota,
    requestPersistentStorage: async () => mode === 'persistent',
    listDocuments: async () => [],
  };
});

function mount(which: 'files' | 'settings') {
  return render(
    <ThemeProvider>
      <ToastProvider>
        <LibraryProvider>
          <RouterProvider>{which === 'files' ? <FilesScreen /> : <SettingsScreen />}</RouterProvider>
        </LibraryProvider>
      </ToastProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  mode = 'memory';
  reason = 'blocked';
  quota = null;
});

describe('storage honesty in the UI', () => {
  it('warns on Files that imports are session-only', async () => {
    mount('files');
    await waitFor(() => expect(screen.getByTestId('files-storage-memory')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByTestId('files-storage-memory').textContent).toContain('session-only');
  });

  it('warns in Settings too, and never shows the "kept permanently" line in memory mode', async () => {
    mount('settings');
    await waitFor(() => expect(screen.getByTestId('settings-storage-memory')).toBeTruthy(), { timeout: 5000 });
    expect(screen.queryByTestId('settings-storage-persist')).toBeNull();
  });

  it('uses the real device quota when Android reports one', async () => {
    mode = 'persistent';
    reason = null;
    quota = { usage: 12 * 1024 * 1024, quota: 512 * 1024 * 1024 };
    mount('settings');
    await waitFor(() => expect(screen.getByTestId('settings-storage-quota').textContent).toContain('available'), {
      timeout: 5000,
    });
    expect(screen.getByTestId('settings-storage-quota').textContent).toContain('512');
    expect(screen.queryByTestId('settings-storage-memory')).toBeNull();
  });

  it('falls back to the app budget when there is no estimate API', async () => {
    mode = 'persistent';
    reason = null;
    quota = null;
    mount('files');
    await waitFor(() => expect(screen.getByTestId('files-storage')).toBeTruthy(), { timeout: 5000 });
    expect(screen.getByTestId('files-storage').textContent).toContain('200');
    expect(screen.queryByTestId('files-storage-memory')).toBeNull();
  });
});
