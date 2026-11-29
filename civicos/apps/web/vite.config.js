import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

// Public Supabase values (the publishable key is meant to be public); overridable from .env.local / Vercel.
const SUPABASE_URL = "https://lksqclrskieihjqbkerv.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_LmaicpyAbc40zbgJTFZX5Q_Kay3asTQ";

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  const supabaseUrl = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || SUPABASE_URL;
  const supabaseKey = env.VITE_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || SUPABASE_ANON_KEY;
  const apiUrl = env.VITE_API_URL || env.CIVICOS_API_URL || "";

  // Code shared with the Next.js build reads process.env.X; in the browser build each one is replaced by its value.
  // Only PUBLIC values belong here: everything in this list ends up in the JavaScript sent to every visitor.
  // Secrets (Gemini, weather, service-role keys) stay on the Render API.
  const publicEnv = {
    NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: supabaseKey,
    VITE_SUPABASE_URL: supabaseUrl,
    VITE_SUPABASE_ANON_KEY: supabaseKey,
    CIVICOS_API_URL: apiUrl,
    NEXT_PUBLIC_MAP_STYLE_URL: env.VITE_MAP_STYLE_URL || env.NEXT_PUBLIC_MAP_STYLE_URL || "",
    // the browser must never hold an LLM key: the assistant goes through the API instead
    LLM_API_KEY: "",
    LLM_MODEL: "",
    LLM_BASE_URL: "",
  };

  return {
    plugins: [tailwindcss(), react()],
    define: Object.fromEntries(
      Object.entries(publicEnv).map(([k, v]) => [`process.env.${k}`, JSON.stringify(v)]),
    ),
    envPrefix: "VITE_",
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./"),
        "next/link": path.resolve(__dirname, "./src/compat/link.jsx"),
        "next/navigation": path.resolve(__dirname, "./src/compat/navigation.js"),
        "next/cache": path.resolve(__dirname, "./src/compat/cache.js"),
        "next/headers": path.resolve(__dirname, "./src/compat/headers.js"),
        "next/server": path.resolve(__dirname, "./src/compat/server.js"),
        "server-only": path.resolve(__dirname, "./src/compat/server-only.js"),
      },
    },
    server: {
      port: 3000,
      proxy: {
        "/api": {
          target: apiUrl || "http://localhost:8000",
          changeOrigin: true,
        },
      },
    },
  };
});
