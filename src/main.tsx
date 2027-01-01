import '@fontsource-variable/inter/index.css';
import './index.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { recordCrash } from './lib/crashLog';

const container = document.getElementById('root');
if (!container) throw new Error('Root element missing');

/**
 * React 19 reports errors that never reach a boundary here. Recording them on the device is what
 * turns "Minified React error #310" into a named component on the crash card.
 */
function describe(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  return typeof error === 'string' ? error : 'Unknown error';
}

createRoot(container, {
  onUncaughtError: (error, info) => {
    recordCrash({ message: describe(error), componentStack: info.componentStack ?? '' });
  },
  onCaughtError: (error, info) => {
    recordCrash({ message: describe(error), componentStack: info.componentStack ?? '' });
  },
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
