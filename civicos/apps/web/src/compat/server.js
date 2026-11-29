// Client-side shim for next/server in Vite SPA
export class NextResponse {
  static json(data, init) {
    return new Response(JSON.stringify(data), {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    });
  }

  static redirect(url, status = 307) {
    if (typeof window !== "undefined") {
      window.location.href = url;
    }
    return new Response(null, { status, headers: { Location: url } });
  }
}
