import { useNavigate, useLocation, useParams, useSearchParams } from "react-router-dom";

export function useRouter() {
  const navigate = useNavigate();
  return {
    push: (path) => navigate(path),
    replace: (path) => navigate(path, { replace: true }),
    back: () => navigate(-1),
    forward: () => navigate(1),
    refresh: () => window.location.reload(),
  };
}

export function usePathname() {
  const location = useLocation();
  return location.pathname;
}

export { useParams, useSearchParams };

/** Thrown by redirect(): like Next.js, nothing after a redirect runs. Pages and the app treat it as "navigating". */
export class RedirectSignal extends Error {
  constructor(path) {
    super(`Redirecting to ${path}`);
    this.name = "RedirectSignal";
    this.path = path;
  }
}

export function isRedirect(err) {
  return Boolean(err && (err instanceof RedirectSignal || err.name === "RedirectSignal"));
}

export function redirect(path) {
  if (typeof window !== "undefined") {
    window.location.assign(path);
  }
  throw new RedirectSignal(path);
}

export function notFound() {
  redirect("/404");
}
