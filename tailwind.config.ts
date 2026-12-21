import type { Config } from "tailwindcss";
import colors from "tailwindcss/colors";

// Panel teması (src/components/layout/lean-theme.css): bu paletler CSS değişkenine bağlanır.
// Değişken yalnız `.lean-dash` içinde tanımlıdır; dışarıda (pazarlama, admin, giriş) fallback
// olarak Tailwind'in özgün değeri kullanılır, yani oralarda hiçbir şey değişmez.
const THEMED_FAMILIES = [
  "slate", "stone", "violet", "blue", "sky", "emerald", "amber", "red", "orange", "cyan",
  "fuchsia", "purple", "indigo", "green", "yellow", "pink", "rose", "teal", "lime",
] as const;

function hexToChannels(hex: string): string {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(" ");
}

const themedColors = Object.fromEntries(
  THEMED_FAMILIES.map((family) => [
    family,
    Object.fromEntries(
      Object.entries(colors[family] as Record<string, string>).map(([shade, hex]) => [
        shade,
        `rgb(var(--${family}-${shade}, ${hexToChannels(hex)}) / <alpha-value>)`,
      ])
    ),
  ])
);

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "var(--font-inter)", "system-ui", "sans-serif"],
      },
      colors: {
        ...themedColors,
        brand: {
          50:  "#f5f3ff",
          500: "#7c3aed",
          600: "#6d28d9",
          950: "#1a0533",
        },
      },
      animation: {
        float: "float 4s ease-in-out infinite",
        shimmer: "shimmer 1.5s infinite",
        "pulse-glow": "pulse-glow 2s ease-in-out infinite",
      },
      keyframes: {
        float: {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-10px)" },
        },
        shimmer: {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        "pulse-glow": {
          "0%, 100%": { boxShadow: "0 0 20px rgba(124,58,237,0.2)" },
          "50%": { boxShadow: "0 0 40px rgba(124,58,237,0.5)" },
        },
      },
    },
  },
  plugins: [],
};

export default config;
