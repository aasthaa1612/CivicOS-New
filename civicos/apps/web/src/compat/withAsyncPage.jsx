import React, { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { isRedirect } from "./navigation";

/**
 * Higher-Order Component that adapts a Next.js async server component page
 * into a standard React client component for Vite/React-Router SPA.
 */
export function withAsyncPage(AsyncComponent) {
  return function WrappedPage(props) {
    const location = useLocation();
    const [element, setElement] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // Parse URL search params as a clean key-value object
    const searchParams = Object.fromEntries(new URLSearchParams(location.search).entries());

    useEffect(() => {
      let active = true;
      setLoading(true);
      setError(null);

      // Invoke the async component with standard props: searchParams and params
      Promise.resolve(AsyncComponent({ ...props, searchParams: Promise.resolve(searchParams), params: Promise.resolve(props.params || {}) }))
        .then((result) => {
          if (active) {
            setElement(result);
            setLoading(false);
          }
        })
        .catch((err) => {
          if (isRedirect(err)) return; // the browser is already navigating away: keep showing "Loading..."
          if (active) {
            console.error("Page render error:", err);
            setError(err);
            setLoading(false);
          }
        });

      return () => {
        active = false;
      };
    }, [location.pathname, location.search]);

    if (loading) {
      return (
        <div className="flex h-64 items-center justify-center text-muted">
          <div className="inline-block size-6 animate-spin rounded-full border-2 border-line border-t-accent mr-3"></div>
          Loading...
        </div>
      );
    }

    if (error) {
      return (
        <div className="mx-auto max-w-4xl p-6 rounded-lg border border-danger/30 bg-danger/5 text-danger">
          <h2 className="font-semibold text-lg">Error loading page</h2>
          <p className="mt-1 text-sm">{error.message || String(error)}</p>
        </div>
      );
    }

    return element;
  };
}
