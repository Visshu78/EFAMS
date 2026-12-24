/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Exact UI_UX.txt Regimental Color System
        canvas: '#F4F2EC',         // Main Page Background (Light Khaki Mist)
        chrome: '#EAE6DA',         // Header / Navbar / Footer (Pale Sand)
        surface: '#FAF9F5',        // Card / Container Surface (Warm Cream)
        subtle: '#EFECE2',         // Subtle Box / Highlight Surface (Soft Stone)
        khakiborder: '#D8D2C3',    // Borders & Dividers (Muted Khaki Border)
        ink: '#1B2118',            // Primary Heading & Body Text (Rifle Green-Black)
        muted: '#52594E',          // Secondary / Muted Text (Muted Olive Grey)
        olive: {
          DEFAULT: '#3F4A36',      // Primary Button / Brand Accent (Deep Olive Drab)
          hover: '#2E3627',        // Primary Button Hover State (Dark Olive)
        },
        crimson: '#B91C1C',        // Secondary / Regimental Accent (Crimson Red)
        gold: {
          DEFAULT: '#D4AF37',      // Ceremonial Gold Accent
          vivid: '#EAB308',
        },
        sage: {
          bg: '#E4E8DF',           // Badge Background (Sage Tint)
          text: '#2E3627',         // Badge Text (Dark Olive)
        },
      },
      fontFamily: {
        sans: ['"Segoe UI"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['Consolas', '"Courier New"', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 3px 0 rgba(27, 33, 24, 0.06), 0 1px 2px -1px rgba(27, 33, 24, 0.04)',
        elevated: '0 10px 25px -5px rgba(27, 33, 24, 0.10), 0 4px 10px -4px rgba(27, 33, 24, 0.05)',
      },
    },
  },
  plugins: [],
};
