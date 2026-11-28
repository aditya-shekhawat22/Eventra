import type { Config } from "tailwindcss";

// Design contract (BRD §6): navy sidebar, light canvas, white cards, teal + blue accents.
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: "#101D30", 800: "#16263D", 700: "#1E3150", 600: "#2A3F60" },
        canvas: "#F4F7FA",
        ink: { DEFAULT: "#17283B", soft: "#334155" },
        teal: { DEFAULT: "#087F8C", 50: "#E6F4F5", 100: "#C7E8EB", 600: "#076F7A", 700: "#065E67" },
        brand: { DEFAULT: "#2563EB", 50: "#EFF4FF", 600: "#1D4ED8" },
        muted: "#64748B",
        line: "#DCE4EC",
        danger: { DEFAULT: "#B42318", 50: "#FEF3F2" },
        warn: { DEFAULT: "#B54708", 50: "#FFFAEB" },
        ok: { DEFAULT: "#067647", 50: "#ECFDF3" },
      },
      fontFamily: {
        sans: ["Inter", "ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      fontSize: { label: ["12px", "16px"], body: ["14px", "20px"], section: ["20px", "28px"], title: ["28px", "36px"] },
      borderRadius: { card: "10px" },
      boxShadow: { card: "0 1px 2px rgba(16,29,48,.06), 0 1px 3px rgba(16,29,48,.05)", pop: "0 8px 24px rgba(16,29,48,.14)" },
      spacing: { sidebar: "240px", header: "64px" },
    },
  },
  plugins: [],
};
export default config;
