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

export function redirect(path) {
  if (typeof window !== "undefined") {
    window.location.href = path;
  }
}

export function notFound() {
  if (typeof window !== "undefined") {
    window.location.href = "/404";
  }
}
