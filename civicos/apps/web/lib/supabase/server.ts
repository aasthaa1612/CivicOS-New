// In the Vite SPA, the "server" client is the same as the browser client.
// This shim exists so imports from pages that referenced createClient from server.ts don't break.
import { supabase } from "./client";

export async function createClient() {
  return supabase;
}
