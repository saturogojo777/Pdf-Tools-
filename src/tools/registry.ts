import type { IconName } from '@/components/ui/Icon';

export type ToolId =
  | 'merge'
  | 'split'
  | 'compress'
  | 'organize'
  | 'images-to-pdf'
  | 'pdf-to-images'
  | 'protect'
  | 'markup'
  | 'sign'
  | 'pdf-to-text'
  | 'extract-images'
  | 'repair'
  | 'metadata'
  | 'compare'
  | 'forms'
  | 'ocr'
  | 'reader';

export type ToolCategory = 'Arrange' | 'Optimize' | 'Convert' | 'Secure' | 'Review';

export interface ToolDefinition {
  id: ToolId;
  title: string;
  /** Compact label for chips and nav. */
  short: string;
  description: string;
  icon: IconName;
  category: ToolCategory;
  gradient: string;
  keywords: string[];
  featured?: boolean;
  route: string;
}

export const TOOLS: ToolDefinition[] = [
  {
    id: 'merge',
    title: 'Merge PDFs',
    short: 'Merge',
    description: 'Combine documents, drag to set the order',
    icon: 'merge',
    category: 'Arrange',
    gradient: 'from-[#6366F1] to-[#8B5CF6]',
    keywords: ['combine', 'join', 'append', 'order'],
    featured: true,
    route: '/tool/merge',
  },
  {
    id: 'split',
    title: 'Split & Extract',
    short: 'Split',
    description: 'Pick single pages, ranges or custom sets',
    icon: 'split',
    category: 'Arrange',
    gradient: 'from-[#0EA5E9] to-[#6366F1]',
    keywords: ['extract', 'pages', 'range', 'separate'],
    featured: true,
    route: '/tool/split',
  },
  {
    id: 'compress',
    title: 'Compress PDF',
    short: 'Compress',
    description: 'Smart, balanced or max — see real savings',
    icon: 'compress',
    category: 'Optimize',
    gradient: 'from-[#10B981] to-[#0EA5E9]',
    keywords: ['smaller', 'size', 'shrink', 'optimize', 'reduce'],
    featured: true,
    route: '/tool/compress',
  },
  {
    id: 'organize',
    title: 'Organize Pages',
    short: 'Organize',
    description: 'Reorder, rotate and delete with undo',
    icon: 'organize',
    category: 'Arrange',
    gradient: 'from-[#F59E0B] to-[#F97316]',
    keywords: ['reorder', 'rotate', 'delete', 'move', 'arrange'],
    featured: true,
    route: '/tool/organize',
  },
  {
    id: 'images-to-pdf',
    title: 'Images to PDF',
    short: 'To PDF',
    description: 'JPG, PNG and WebP with page presets',
    icon: 'images',
    category: 'Convert',
    gradient: 'from-[#EC4899] to-[#F43F5E]',
    keywords: ['jpg', 'png', 'webp', 'photo', 'convert', 'image'],
    route: '/tool/images-to-pdf',
  },
  {
    id: 'pdf-to-images',
    title: 'PDF to Images',
    short: 'To Images',
    description: 'Export pages as PNG or JPG in a ZIP',
    icon: 'image',
    category: 'Convert',
    gradient: 'from-[#8B5CF6] to-[#EC4899]',
    keywords: ['png', 'jpg', 'export', 'zip', 'screenshot', 'convert'],
    route: '/tool/pdf-to-images',
  },
  {
    id: 'protect',
    title: 'Protect / Unlock',
    short: 'Protect',
    description: 'AES-256 passwords, remove protection',
    icon: 'lock',
    category: 'Secure',
    gradient: 'from-[#64748B] to-[#334155]',
    keywords: ['password', 'encrypt', 'decrypt', 'unlock', 'secure', 'aes'],
    route: '/tool/protect',
  },
  {
    id: 'markup',
    title: 'Watermark & Numbers',
    short: 'Markup',
    description: 'Stamps and page numbers with live preview',
    icon: 'markup',
    category: 'Review',
    gradient: 'from-[#F59E0B] to-[#EAB308]',
    keywords: ['watermark', 'stamp', 'numbering', 'confidential', 'footer'],
    route: '/tool/markup',
  },
  {
    id: 'sign',
    title: 'Sign & Annotate',
    short: 'Sign',
    description: 'Draw a signature, drag it into place',
    icon: 'sign',
    category: 'Secure',
    gradient: 'from-[#6366F1] to-[#0EA5E9]',
    keywords: ['signature', 'sign', 'annotate', 'note', 'initial'],
    route: '/tool/sign',
  },
  {
    id: 'pdf-to-text',
    title: 'PDF to Text',
    short: 'To Text',
    description: 'Pull the real text out of any page',
    icon: 'page',
    category: 'Convert',
    gradient: 'from-[#0EA5E9] to-[#22C55E]',
    keywords: ['text', 'txt', 'copy', 'extract', 'searchable', 'ocr'],
    route: '/tool/pdf-to-text',
  },
  {
    id: 'ocr',
    title: 'Make It Searchable',
    short: 'OCR',
    description: 'Read the words on a scan so search works',
    icon: 'search',
    category: 'Convert',
    gradient: 'from-[#F59E0B] to-[#EF4444]',
    keywords: ['ocr', 'scan', 'searchable', 'tesseract', 'text', 'urdu', 'arabic', 'photo'],
    route: '/tool/ocr',
  },
  {
    id: 'extract-images',
    title: 'Extract Images',
    short: 'Images',
    description: 'Originals stored inside the PDF, not renders',
    icon: 'images',
    category: 'Convert',
    gradient: 'from-[#F472B6] to-[#8B5CF6]',
    keywords: ['photos', 'embedded', 'jpeg', 'originals', 'extract'],
    route: '/tool/extract-images',
  },
  {
    id: 'repair',
    title: 'Repair PDF',
    short: 'Repair',
    description: 'Rebuild broken files so they open again',
    icon: 'shield',
    category: 'Optimize',
    gradient: 'from-[#10B981] to-[#059669]',
    keywords: ['fix', 'broken', 'corrupt', 'damaged', 'rebuild', 'recover'],
    route: '/tool/repair',
  },
  {
    id: 'metadata',
    title: 'Edit Metadata',
    short: 'Details',
    description: 'Title, author, subject and keywords',
    icon: 'info',
    category: 'Optimize',
    gradient: 'from-[#64748B] to-[#0EA5E9]',
    keywords: ['title', 'author', 'subject', 'keywords', 'properties', 'details'],
    route: '/tool/metadata',
  },
  {
    id: 'compare',
    title: 'Compare PDFs',
    short: 'Compare',
    description: 'Two files, page by page differences',
    icon: 'eye',
    category: 'Review',
    gradient: 'from-[#0EA5E9] to-[#6366F1]',
    keywords: ['diff', 'difference', 'versions', 'changes', 'review'],
    route: '/tool/compare',
  },
  {
    id: 'forms',
    title: 'Forms',
    short: 'Forms',
    description: 'Fill a PDF form, or add real fields to a flat one',
    icon: 'check-circle',
    category: 'Review',
    gradient: 'from-[#22C55E] to-[#0EA5E9]',
    keywords: ['form', 'fill', 'create', 'build', 'acroform', 'field', 'checkbox', 'dropdown', 'application'],
    route: '/tool/forms',
  },
  {
    id: 'reader',
    title: 'Reader & Inspector',
    short: 'Reader',
    description: 'Pinch to zoom, scrub pages, read metadata',
    icon: 'reader',
    category: 'Review',
    gradient: 'from-[#334155] to-[#0E7490]',
    keywords: ['read', 'view', 'inspect', 'metadata', 'zoom', 'pages'],
    route: '/reader',
  },
];

export const CATEGORIES: Array<ToolCategory | 'All'> = ['All', 'Arrange', 'Optimize', 'Convert', 'Secure', 'Review'];

export function toolById(id: string): ToolDefinition | undefined {
  return TOOLS.find((tool) => tool.id === id);
}

export function searchTools(query: string, category: ToolCategory | 'All'): ToolDefinition[] {
  const needle = query.trim().toLowerCase();
  return TOOLS.filter((tool) => {
    const matchesCategory = category === 'All' || tool.category === category;
    if (!matchesCategory) return false;
    if (needle.length === 0) return true;
    return (
      tool.title.toLowerCase().includes(needle) ||
      tool.description.toLowerCase().includes(needle) ||
      tool.category.toLowerCase().includes(needle) ||
      tool.keywords.some((keyword) => keyword.includes(needle))
    );
  });
}
