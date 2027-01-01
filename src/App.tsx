import { motion } from 'framer-motion';
import { screenVariants } from '@/lib/motion';
import { RouterProvider, useRouter } from '@/state/router';
import { ThemeProvider } from '@/state/theme';
import { ToastProvider } from '@/state/toast';
import { LibraryProvider } from '@/state/library';
import { AppShell } from '@/components/shell/AppShell';
import { HomeScreen } from '@/screens/HomeScreen';
import { ToolsScreen } from '@/screens/ToolsScreen';
import { FilesScreen } from '@/screens/FilesScreen';
import { SettingsScreen } from '@/screens/SettingsScreen';
import { ReaderScreen } from '@/screens/ReaderScreen';
import { MergeTool } from '@/tools/MergeTool';
import { SplitTool } from '@/tools/SplitTool';
import { CompressTool } from '@/tools/CompressTool';
import { OrganizeTool } from '@/tools/OrganizeTool';
import { ImagesToPdfTool } from '@/tools/ImagesToPdfTool';
import { PdfToImagesTool } from '@/tools/PdfToImagesTool';
import { ProtectTool } from '@/tools/ProtectTool';
import { MarkupTool } from '@/tools/MarkupTool';
import { SignTool } from '@/tools/SignTool';
import { PdfToTextTool } from '@/tools/PdfToTextTool';
import { ExtractImagesTool } from '@/tools/ExtractImagesTool';
import { RepairTool } from '@/tools/RepairTool';
import { MetadataTool } from '@/tools/MetadataTool';
import { CompareTool } from '@/tools/CompareTool';
import { FormTool } from '@/tools/FormTool';
import { OcrTool } from '@/tools/OcrTool';
import { toolById } from '@/tools/registry';
import { Button } from '@/components/ui/Button';
import { ErrorBoundary } from '@/components/ErrorBoundary';

const NAV_ROUTES = new Set(['/', '/tools', '/files', '/settings']);

function ScreenRouter() {
  const { path, navigate } = useRouter();

  if (path === '/') return <HomeScreen />;
  if (path === '/tools') return <ToolsScreen />;
  if (path === '/files') return <FilesScreen />;
  if (path === '/settings') return <SettingsScreen />;
  if (path === '/reader') return <ReaderScreen />;

  if (path.startsWith('/tool/')) {
    const id = path.slice('/tool/'.length);
    const tool = toolById(id);
    if (tool) {
      switch (tool.id) {
        case 'merge':
          return <MergeTool />;
        case 'split':
          return <SplitTool />;
        case 'compress':
          return <CompressTool />;
        case 'organize':
          return <OrganizeTool />;
        case 'images-to-pdf':
          return <ImagesToPdfTool />;
        case 'pdf-to-images':
          return <PdfToImagesTool />;
        case 'protect':
          return <ProtectTool />;
        case 'markup':
          return <MarkupTool />;
        case 'sign':
          return <SignTool />;
        case 'pdf-to-text':
          return <PdfToTextTool />;
        case 'extract-images':
          return <ExtractImagesTool />;
        case 'repair':
          return <RepairTool />;
        case 'metadata':
          return <MetadataTool />;
        case 'compare':
          return <CompareTool />;
        case 'forms':
          return <FormTool />;
        case 'ocr':
          return <OcrTool />;
        case 'reader':
          return <ReaderScreen />;
      }
    }
  }

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-8 text-center" data-testid="not-found">
      <p className="text-title text-ink">Screen not found</p>
      <p className="mt-1 text-meta text-muted">That route does not exist in this offline build.</p>
      <div className="mt-4 w-full max-w-[240px]">
        <Button label="Back to Home" icon="home" testId="not-found-home" onClick={() => navigate('/')} />
      </div>
    </div>
  );
}

function Shell() {
  const { path, navigate } = useRouter();
  const isTool = path.startsWith('/tool/');
  const showNav = NAV_ROUTES.has(path) || (!isTool && path !== '/reader');

  return (
    <AppShell showNav={showNav}>
      {/*
        One keyed element, enter-only.

        The previous root used <AnimatePresence mode="wait">. Framer Motion's wait mode is known to
        keep a stale child mounted when the key changes near the end of an exit animation
        (motiondivision/motion#3803, reproduced on Android WebView with the 12.43 line this app
        ships), so a screen could survive after navigation and keep its own state alive. Navigation
        now swaps the subtree immediately and only the entrance is animated — the exit animation was
        120 ms of polish and never worth a stuck screen.
      */}
      <motion.div
        key={path}
        variants={screenVariants}
        initial="initial"
        animate="animate"
        className="min-h-full"
        data-testid={`screen-${path === '/' ? 'home' : path.replace(/^\//, '').replace(/\//g, '-')}`}
      >
        <ErrorBoundary onHome={() => navigate('/files')}>
          <ScreenRouter />
        </ErrorBoundary>
      </motion.div>
    </AppShell>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <LibraryProvider>
          <RouterProvider>
            <Shell />
          </RouterProvider>
        </LibraryProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
