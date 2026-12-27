/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_APP_VERSION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare const __APP_VERSION__: string;
declare const __COMMIT_SHA__: string;

declare module '*?url' {
  const src: string;
  export default src;
}

/** pdf.js ships types only for its main entry; the legacy build has the same API. */
declare module 'pdfjs-dist/legacy/build/pdf.mjs' {
  export * from 'pdfjs-dist';
}

/** Test-only: fake-indexeddb ships types that the bundler cannot resolve from its exports map. */
declare module 'fake-indexeddb/auto';
