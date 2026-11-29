import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

export default defineConfig({
  plugins: [tailwindcss(), react()],
  define: {
    "process.env.NEXT_PUBLIC_SUPABASE_URL": JSON.stringify("https://lksqclrskieihjqbkerv.supabase.co"),
    "process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY": JSON.stringify("sb_publishable_LmaicpyAbc40zbgJTFZX5Q_Kay3asTQ"),
    "process.env.VITE_SUPABASE_URL": JSON.stringify("https://lksqclrskieihjqbkerv.supabase.co"),
    "process.env.VITE_SUPABASE_ANON_KEY": JSON.stringify("sb_publishable_LmaicpyAbc40zbgJTFZX5Q_Kay3asTQ"),
  },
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
        target: process.env.VITE_API_URL || "http://localhost:8000",
        changeOrigin: true,
      },
    },
  },
});
