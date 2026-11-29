import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./context/AuthContext";
import { isRedirect } from "./compat/navigation";
import "@/app/globals.css";

// redirect() throws to stop the code after it (as in Next.js); the browser is already navigating, so it is not an error
window.addEventListener("unhandledrejection", (e) => {
  if (isRedirect(e.reason)) e.preventDefault();
});

/** A redirect thrown from a form action reaches here: show a spinner while the browser navigates. */
class RedirectBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (isRedirect(error)) {
      return (
        <div className="flex h-64 items-center justify-center text-muted">
          <div className="mr-3 inline-block size-6 animate-spin rounded-full border-2 border-line border-t-accent"></div>
          Loading...
        </div>
      );
    }
    return (
      <div className="mx-auto mt-10 max-w-xl rounded-lg border border-danger/30 bg-danger/5 p-6 text-danger">
        <h2 className="text-lg font-semibold">Something went wrong</h2>
        <p className="mt-1 text-sm">{error.message || String(error)}</p>
        <button className="mt-4 text-sm underline" onClick={() => window.location.reload()}>Reload the page</button>
      </div>
    );
  }
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <RedirectBoundary>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </RedirectBoundary>
  </React.StrictMode>
);
