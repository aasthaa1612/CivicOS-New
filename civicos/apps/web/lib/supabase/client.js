import { createClient as createSupabaseClient } from "@supabase/supabase-js";

// Check import.meta.env (Vite) as well as process.env / window fallbacks
const env = typeof import.meta !== "undefined" && import.meta.env ? import.meta.env : {};
const proc = typeof process !== "undefined" && process.env ? process.env : {};

const url =
  env.VITE_SUPABASE_URL ||
  proc.NEXT_PUBLIC_SUPABASE_URL ||
  "https://lksqclrskieihjqbkerv.supabase.co";

const anonKey =
  env.VITE_SUPABASE_ANON_KEY ||
  proc.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "sb_publishable_LmaicpyAbc40zbgJTFZX5Q_Kay3asTQ";

if (!url || !anonKey) {
  console.error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY in your .env file.");
}

/** Single Supabase browser client instance for the whole app. */
export const supabase = createSupabaseClient(url, anonKey);

/** Export createClient as alias so existing imports work seamlessly */
export function createClient() {
  return supabase;
}

export function createBrowserSupabase() {
  return supabase;
}
