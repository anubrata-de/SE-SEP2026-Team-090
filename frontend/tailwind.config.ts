import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

// Theme follows the "Mentor Connect — Neumorphic UI" canvas (Claude Design). Colors
// live as shadcn/ui CSS variables in src/index.css; this file maps them and defines
// the soft-UI shadows.
const dark = 'hsl(var(--neu-dark))';
const light = 'hsl(var(--neu-light))';

/** A surface raised off the page: dark shadow below-right, light above-left. */
const raised = (offset: number, blur: number) => `${offset}px ${offset}px ${blur}px ${dark}, -${offset}px -${offset}px ${blur}px ${light}`;
/** A surface pressed into the page: the same pair, inside. */
const pressed = (offset: number, blur: number) =>
  `inset ${offset}px ${offset}px ${blur}px ${dark}, inset -${offset}px -${offset}px ${blur}px ${light}`;

const config: Config = {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    container: {
      center: true,
      padding: '1.5rem',
      screens: { '2xl': '1200px' },
    },
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', 'sans-serif'],
      },
      colors: {
        border: 'hsl(var(--border))',
        ai: 'hsl(var(--ai) / <alpha-value>)',
        input: 'hsl(var(--input))',
        'button-edge': 'hsl(var(--button-edge))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        subtle: 'hsl(var(--subtle))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          hover: 'hsl(var(--primary-hover))',
          foreground: 'hsl(var(--primary-foreground))',
          soft: 'hsl(var(--primary-soft))',
          border: 'hsl(var(--primary-border))',
          tint: 'hsl(var(--primary-tint))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
          soft: 'hsl(var(--destructive-soft))',
          text: 'hsl(var(--destructive-text))',
        },
        success: {
          DEFAULT: 'hsl(var(--success))',
          soft: 'hsl(var(--success-soft))',
          mark: 'hsl(var(--success-mark))',
        },
        warning: {
          DEFAULT: 'hsl(var(--warning))',
          soft: 'hsl(var(--warning-soft))',
          mark: 'hsl(var(--warning-mark))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        avatar: {
          DEFAULT: 'hsl(var(--avatar))',
          foreground: 'hsl(var(--avatar-foreground))',
        },
        ink: {
          DEFAULT: 'hsl(var(--ink))',
          muted: 'hsl(var(--ink-muted))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        neu: {
          dark: 'hsl(var(--neu-dark))',
        },
      },
      ringOffsetColor: {
        DEFAULT: 'hsl(var(--background))',
      },
      boxShadow: {
        // Raised, smallest to largest: status pills, chips and small buttons, buttons,
        // the header bar, cards, hero cards.
        'neu-xs': raised(3, 7),
        'neu-sm': raised(4, 10),
        neu: raised(6, 14),
        'neu-md': raised(8, 20),
        'neu-lg': raised(12, 28),
        'neu-xl': raised(14, 32),
        // Pressed in: tag chips and progress tracks, fields and wells, the search box.
        'neu-inset-xs': pressed(3, 6),
        'neu-inset-sm': pressed(4, 9),
        'neu-inset': pressed(5, 10),
        // Dialogs, over the dimmed backdrop.
        'neu-modal': '18px 18px 40px hsl(var(--neu-modal-dark)), -10px -10px 30px hsl(var(--neu-modal-light))',
      },
      borderRadius: {
        '3xl': 'calc(var(--radius) + 12px)',
        '2xl': 'calc(var(--radius) + 6px)',
        xl: 'calc(var(--radius) + 4px)',
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
      },
    },
  },
  plugins: [animate],
};

export default config;
