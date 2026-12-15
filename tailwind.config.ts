import type { Config } from 'tailwindcss'

export default {
  content: ['./src/renderer/index.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#17211D',
        surface: '#F6F3EC',
        line: '#E6DFCE',
        accent: '#0F766E',
        pine: '#0C2422',
        pineLight: '#134E4A',
        paper: '#F6F3EC'
      },
      boxShadow: {
        card: '0 1px 2px rgb(23 33 29 / 0.05), 0 10px 28px rgb(23 33 29 / 0.06)',
        lift: '0 4px 8px rgb(23 33 29 / 0.06), 0 16px 36px rgb(23 33 29 / 0.12)'
      },
      fontFamily: {
        sans: ['"Segoe UI Variable"', 'Segoe UI', 'system-ui', 'sans-serif']
      }
    }
  },
  plugins: []
} satisfies Config
