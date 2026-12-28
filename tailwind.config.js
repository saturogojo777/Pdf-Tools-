/** @type {import('tailwindcss').Config} */
export default {
  // Touch devices must not keep a hover state after a tap.
  future: { hoverOnlyWhenSupported: true },
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Semantic tokens driven by CSS variables so both themes stay in one place.
        canvas: 'rgb(var(--pf-canvas) / <alpha-value>)',
        surface: 'rgb(var(--pf-surface) / <alpha-value>)',
        card: 'rgb(var(--pf-card) / <alpha-value>)',
        line: 'rgb(var(--pf-line) / <alpha-value>)',
        viewport: 'rgb(var(--pf-viewport) / <alpha-value>)',
        ink: 'rgb(var(--pf-text) / <alpha-value>)',
        muted: 'rgb(var(--pf-muted) / <alpha-value>)',
        accentink: 'rgb(var(--pf-accent-ink) / <alpha-value>)',
        accent: {
          DEFAULT: '#6366F1',
          soft: 'rgba(99, 102, 241, 0.14)',
          strong: '#4F46E5',
        },
        success: {
          DEFAULT: '#10B981',
          soft: 'rgba(16, 185, 129, 0.14)',
        },
        warn: {
          DEFAULT: '#F59E0B',
          soft: 'rgba(245, 158, 11, 0.14)',
        },
        danger: {
          DEFAULT: '#F43F5E',
          soft: 'rgba(244, 63, 94, 0.14)',
        },
      },
      fontFamily: {
        sans: [
          'Inter Variable',
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          'SF Pro Text',
          'Segoe UI',
          'Roboto',
          'sans-serif',
        ],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      fontSize: {
        display: ['34px', { lineHeight: '36px', letterSpacing: '-0.032em', fontWeight: '740' }],
        title: ['16px', { lineHeight: '21px', letterSpacing: '-0.011em', fontWeight: '600' }],
        body: ['14px', { lineHeight: '20px', letterSpacing: '-0.006em' }],
        meta: ['12px', { lineHeight: '16px', letterSpacing: '0.002em' }],
        micro: ['10px', { lineHeight: '13px', letterSpacing: '0.06em' }],
      },
      borderRadius: {
        xl: '16px',
        '2xl': '20px',
        '3xl': '26px',
      },
      boxShadow: {
        card: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 8px 24px -18px rgba(0,0,0,0.9)',
        lift: '0 18px 40px -16px rgba(0,0,0,0.55), 0 2px 8px -2px rgba(0,0,0,0.4)',
        sheet: '0 -24px 60px -20px rgba(0,0,0,0.65)',
        accent: '0 12px 30px -12px rgba(99,102,241,0.65)',
      },
      keyframes: {
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
        pulseSoft: {
          '0%, 100%': { opacity: '0.55' },
          '50%': { opacity: '1' },
        },
      },
      animation: {
        shimmer: 'shimmer 1.35s ease-in-out infinite',
        pulseSoft: 'pulseSoft 1.6s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
