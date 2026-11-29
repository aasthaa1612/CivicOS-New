// In the Vite SPA, auth is handled via the React AuthContext (src/context/AuthContext.jsx).
// This shim exists so pages that import requireSession don't crash on import.
// In practice, authenticated pages should use the useAuth() hook instead.

export async function requireSession() {
  // In the SPA, session checking is done via AuthContext + React Router guards.
  // This function should not be called directly in client components.
  console.warn("requireSession() is a server-side function. Use the useAuth() hook in client components instead.");
  return {
    userId: "",
    email: "",
    fullName: "",
    role: "citizen",
    orgId: "",
    departmentId: null,
  };
}
