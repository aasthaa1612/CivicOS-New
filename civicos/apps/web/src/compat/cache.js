// Client-side shim for next/cache in Vite SPA
export function revalidatePath(path) {
  // In a client-side SPA, cache revalidation is a no-op or handled by state refresh
  return;
}

export function revalidateTag(tag) {
  return;
}

export const unstable_cache = (fn) => fn;
