/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        brand: ['"Cal Sans"', '"Plus Jakarta Sans"', '"Inter"', '"Arial"', "sans-serif"],
        display: [
          '"Plus Jakarta Sans"',
          '"Inter"',
          '"Aptos Display"',
          '"Aptos"',
          '"Helvetica Neue"',
          '"Arial"',
          "sans-serif",
        ],
        sans: [
          '"Inter"',
          '"Plus Jakarta Sans"',
          '"Aptos"',
          '"Helvetica Neue"',
          '"Arial"',
          "sans-serif",
        ],
      },
      colors: {
        bg: "hsl(var(--bg))",
        surface: "hsl(var(--surface))",
        "surface-2": "hsl(var(--surface-2))",
        border: "hsl(var(--border))",
        fg: "hsl(var(--fg))",
        muted: "hsl(var(--muted))",
        accent: "hsl(var(--accent))",
        "accent-fg": "hsl(var(--accent-fg))",
        danger: "hsl(var(--danger))",
        success: "hsl(var(--success))",
        warn: "hsl(var(--warn))",
      },
    },
  },
  plugins: [],
};
