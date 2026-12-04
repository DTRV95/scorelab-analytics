import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      // As duas letras da casa estavam escritas à mão em três utilitários de
      // CSS e em mais lado nenhum, o que queria dizer que `font-sans` do
      // Tailwind não era a fonte desta aplicação — era a do sistema. Agora é.
      fontFamily: {
        sans: ["'Schibsted Grotesk Variable'", "system-ui", "sans-serif"],
        display: [
          "'Archivo Variable'",
          "'Schibsted Grotesk Variable'",
          "system-ui",
          "sans-serif",
        ],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
          glow: "hsl(var(--primary-glow))",
          // Laranja a servir de texto sobre superfície clara. O enchimento
          // não passa o contraste e este passa; sem um nome, cada página
          // escrevia o seu próprio hsl() à mão.
          ink: "hsl(var(--primary-ink))",
        },
        // A cor da probabilidade, da previsão, do que o modelo diz. Tinha de
        // ter um nome em Tailwind, senão continuava a escrever-se
        // text-[hsl(var(--sl-intel))] em cada sítio.
        intel: "hsl(var(--sl-intel))",
        // Resultado já acontecido e positivo. Não é "probabilidade alta".
        success: "hsl(var(--sl-green))",
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      // A curva de movimento da casa: parte depressa, assenta devagar. Estava
      // escrita como ease-[cubic-bezier(0.2,0.8,0.2,1)] nos sítios onde se
      // usa, e o Tailwind avisava em cada build que essa forma é ambígua —
      // "matches multiple utilities" — porque não sabe que tipo de valor lhe
      // está a ser dado. Com nome, sabe, o aviso desaparece, e a curva passa
      // a poder mudar num sítio só.
      transitionTimingFunction: {
        snap: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        // Sete saíram daqui: fade-in, fade-in-up, slide-in-right, scale-in,
        // pulse-glow, shimmer e glow-pulse. Nenhuma era usada por componente
        // nenhum — contei `animate-*` em todo o src e deu zero para as sete.
        // A pulse-glow pintava um halo num verde (142 71% 45%) que não é
        // token desta aplicação: era o verde do tema escuro que já não
        // existe. O movimento que a aplicação usa é framer-motion e as
        // transições do próprio CSS; as do accordion ficam porque o
        // componente do shadcn depende delas.
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;
