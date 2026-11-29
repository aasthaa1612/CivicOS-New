// Vite-compatible environment helper
// In Vite, env vars must be prefixed with VITE_ and accessed via import.meta.env
export function supabaseEnv() {
  const url = import.meta.env.VITE_SUPABASE_URL || "";
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
  if (!url || !anonKey) {
    throw new Error(
      "Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY. Copy .env.example to .env.local."
    );
  }
  return { url, anonKey };
}
