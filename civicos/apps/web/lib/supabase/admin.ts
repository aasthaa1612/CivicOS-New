// Admin client is not available in a Vite SPA (no server-side service role key).
// Operations that need the service role key should go through the FastAPI backend.
// This module exists so imports don't break; it throws at runtime if called.

export function createAdminClient() {
  throw new Error(
    "createAdminClient() requires SUPABASE_SERVICE_ROLE_KEY which cannot be exposed in a browser app. " +
    "Use the FastAPI backend (/api) for admin operations, or use supabase.auth.signUp() for registration."
  );
}
