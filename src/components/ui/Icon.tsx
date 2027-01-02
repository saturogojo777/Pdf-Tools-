import type { SVGProps } from 'react';

export type IconName =
  | 'home'
  | 'tools'
  | 'files'
  | 'settings'
  | 'merge'
  | 'split'
  | 'compress'
  | 'organize'
  | 'image'
  | 'images'
  | 'lock'
  | 'unlock'
  | 'markup'
  | 'sign'
  | 'reader'
  | 'search'
  | 'plus'
  | 'close'
  | 'check'
  | 'check-circle'
  | 'chevron-right'
  | 'chevron-left'
  | 'arrow-left'
  | 'arrow-right'
  | 'download'
  | 'share'
  | 'trash'
  | 'rotate'
  | 'undo'
  | 'redo'
  | 'grip'
  | 'shield'
  | 'sparkles'
  | 'sun'
  | 'moon'
  | 'info'
  | 'warning'
  | 'zoom'
  | 'page'
  | 'cloud-off'
  | 'clock'
  | 'drag-horizontal'
  | 'eye'
  | 'eye-off'
  | 'pin'
  | 'list'
  | 'stamp'
  | 'bookmark';

const PATHS: Record<IconName, string[]> = {
  list: ['M8 6h12', 'M8 12h12', 'M8 18h12', 'M4 6h.01', 'M4 12h.01', 'M4 18h.01'],
  bookmark: ['M7 4h10v17l-5-3.6L7 21z'],
  home: ['M4 10.5 12 4l8 6.5', 'M6 9.8V20h12V9.8', 'M10 20v-5.5h4V20'],
  tools: ['M4 6h7', 'M17 6h3', 'M4 12h3', 'M13 12h7', 'M4 18h9', 'M19 18h1', 'M13 6a2 2 0 1 0-4 0 2 2 0 0 0 4 0Z', 'M9 12a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z', 'M15 18a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z'],
  files: ['M7 3h7l4 4v14H7z', 'M14 3v5h4', 'M9.5 13h6', 'M9.5 17h4'],
  settings: ['M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z', 'M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06A2 2 0 1 1 4.14 16.9l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06A2 2 0 1 1 7.1 4.14l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1Z'],
  merge: ['M8 3h8a1 1 0 0 1 1 1v5H7V4a1 1 0 0 1 1-1Z', 'M4 12h16v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-8Z', 'M12 9v4', 'M9 12h6'],
  split: ['M12 3v6', 'M9 6h6', 'M12 9 6 15v6', 'M12 9l6 6v6', 'M3 18h6v6H3z', 'M15 18h6v6h-6z'],
  compress: ['M4 8V5a1 1 0 0 1 1-1h3', 'M20 8V5a1 1 0 0 0-1-1h-3', 'M4 16v3a1 1 0 0 0 1 1h3', 'M20 16v3a1 1 0 0 1-1 1h-3', 'M8 12h8', 'M12 9v6'],
  organize: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  image: ['M4 5h16v14H4z', 'M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z', 'M4 16.5 9 12l4 3.5 3-2.5 4 3.5'],
  images: ['M7 3h11a1 1 0 0 1 1 1v11', 'M3 7h11a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z', 'M6 17l3.5-3.5 2.5 2 2-1.5 3 3'],
  lock: ['M6 10h12v10H6z', 'M9 10V7a3 3 0 0 1 6 0v3', 'M12 14v2'],
  unlock: ['M6 10h12v10H6z', 'M9 10V7a3 3 0 0 1 5.6-1.5', 'M12 14v2'],
  markup: ['M4 6h16', 'M4 12h10', 'M4 18h6', 'M16.5 12.5l4 4L17 20l-2.5.5.5-2.5 3.5-3.5a1 1 0 0 1 1.4 0Z'],
  sign: ['M3 17c3.5 0 3.5-11 6.5-11S12 17 15 17s3-4 6-4', 'M3 21h18'],
  reader: ['M4 5.5A2.5 2.5 0 0 1 6.5 3H11v18H6.5A2.5 2.5 0 0 1 4 18.5z', 'M20 5.5A2.5 2.5 0 0 0 17.5 3H13v18h4.5A2.5 2.5 0 0 0 20 18.5z'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z', 'M16.2 16.2 21 21'],
  plus: ['M12 5v14', 'M5 12h14'],
  close: ['M6 6l12 12', 'M18 6 6 18'],
  check: ['M5 12.5l4.5 4.5L19 7'],
  'check-circle': ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M8 12.5l2.5 2.5L16 9.5'],
  'chevron-right': ['M9.5 6l6 6-6 6'],
  'chevron-left': ['M14.5 6l-6 6 6 6'],
  'arrow-left': ['M20 12H4', 'M10 6l-6 6 6 6'],
  'arrow-right': ['M4 12h16', 'M14 6l6 6-6 6'],
  download: ['M12 4v11', 'M7.5 10.5 12 15l4.5-4.5', 'M4 19.5h16'],
  share: ['M12 3v12', 'M8 7l4-4 4 4', 'M5 13v7h14v-7'],
  trash: ['M4 7h16', 'M9 7V4.5h6V7', 'M6 7l1 13h10l1-13', 'M10 11v6', 'M14 11v6'],
  rotate: ['M20 12a8 8 0 1 1-2.34-5.66', 'M20 4v4.5h-4.5'],
  undo: ['M9 7 4 12l5 5', 'M4 12h9a6 6 0 0 1 6 6v1'],
  redo: ['M15 7l5 5-5 5', 'M20 12h-9a6 6 0 0 0-6 6v1'],
  grip: ['M9 6h.01', 'M15 6h.01', 'M9 12h.01', 'M15 12h.01', 'M9 18h.01', 'M15 18h.01'],
  shield: ['M12 3l7 3v5.5c0 4.2-2.8 7.7-7 9.5-4.2-1.8-7-5.3-7-9.5V6Z', 'M8.8 12l2.2 2.2 4.2-4.4'],
  sparkles: ['M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6Z', 'M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z'],
  sun: ['M12 16.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Z', 'M12 2v2', 'M12 20v2', 'M2 12h2', 'M20 12h2', 'M5 5l1.5 1.5', 'M17.5 17.5 19 19', 'M19 5l-1.5 1.5', 'M6.5 17.5 5 19'],
  moon: ['M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z'],
  info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 11v5', 'M12 8h.01'],
  warning: ['M12 4l9 16H3Z', 'M12 10v4', 'M12 17h.01'],
  zoom: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z', 'M16.2 16.2 21 21', 'M8 11h6'],
  page: ['M6 3h7l5 5v13H6z', 'M13 3v5h5'],
  'cloud-off': ['M6 8a4 4 0 0 0 1 7.9h9.5', 'M18.5 15.5A4 4 0 0 0 17 8h-1a5 5 0 0 0-7.9-3.4', 'M3 3l18 18'],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7v5.2l3 1.8'],
  'drag-horizontal': ['M4 12h16', 'M8 8l-4 4 4 4', 'M16 8l4 4-4 4'],
  eye: ['M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z'],
  'eye-off': ['M3 3l18 18', 'M10.6 6.1A9.8 9.8 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-2.6 3.3', 'M6.3 8.2A17 17 0 0 0 2.5 12s3.5 6 9.5 6a9.6 9.6 0 0 0 4-.9', 'M10 10a3 3 0 0 0 4 4'],
  pin: ['M12 21s6-5.3 6-10a6 6 0 1 0-12 0c0 4.7 6 10 6 10Z', 'M12 13a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z'],
  stamp: ['M6 20h12', 'M7 16.5h10l-1.2-3.5H8.2Z', 'M12 13V8.5', 'M9.5 6.2a2.5 2.5 0 1 1 4.4 2.3L12 13'],
};

interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number;
  strokeWidth?: number;
}

export function Icon({ name, size = 20, strokeWidth = 1.75, className, ...rest }: IconProps) {
  const paths = PATHS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      {paths.map((path, index) => (
        <path key={`${name}-${index}`} d={path} />
      ))}
    </svg>
  );
}
