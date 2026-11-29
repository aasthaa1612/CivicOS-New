// Client-side shim for next/headers in Vite SPA
export function headers() {
  return new Headers();
}

export function cookies() {
  return {
    get: () => undefined,
    getAll: () => [],
    set: () => {},
    delete: () => {},
  };
}
