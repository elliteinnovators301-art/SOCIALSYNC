import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/features/**/*.{ts,tsx}",
    "./src/providers/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Canonical SOCIALSYNC Module 1 Design Tokens
        forest: {
          50: "#F2F7F4",
          100: "#E1EFE8",
          200: "#C2DFD1",
          500: "#1F8A64",
          600: "#176B4D",
          700: "#12563E",
          800: "#0E4431",
          900: "#0A3224",
        },
        tealbrand: {
          50: "#EAF6F5",
          100: "#CDECE9",
          500: "#1BA49A",
          600: "#168C83",
          700: "#117069",
        },
        coral: {
          50: "#FDF1EE",
          100: "#FBE0D9",
          400: "#EE8F79",
          500: "#E87961",
          600: "#D6654D",
        },
        ink: {
          950: "#141C18",
          900: "#202B26",
          700: "#404E48",
          500: "#69766F",
          400: "#8B9790",
        },
        surface: {
          DEFAULT: "#FFFFFF",
          soft: "#F5F8F5",
          line: "#E4EAE5",
        },
        status: {
          success: "#25865A",
          warning: "#D69A35",
          error: "#D9534F",
        },
        // Backward-compatible aliases mapped to canonical Forest/Charcoal tokens
        navy: {
          950: "#202B26",
          900: "#2A3731",
          800: "#374640",
          700: "#4F5E57",
        },
        brand: {
          50: "#F2F7F4",
          100: "#E1EFE8",
          200: "#C2DFD1",
          400: "#2CA379",
          500: "#1F8A64",
          600: "#176B4D",
          700: "#12563E",
        },
      },
      fontFamily: {
        sans: [
          "Inter",
          "Manrope",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "Segoe UI",
          "Roboto",
          "sans-serif",
        ],
      },
      boxShadow: {
        card: "0 2px 10px -2px rgba(32, 43, 38, 0.06), 0 1px 3px 0 rgba(32, 43, 38, 0.04)",
        elevated:
          "0 18px 42px -16px rgba(32, 43, 38, 0.14), 0 4px 12px -4px rgba(32, 43, 38, 0.06)",
      },
    },
  },
  plugins: [],
};

export default config;
