"use client";
import { useState } from "react";
import { Check, Eye, EyeOff, X } from "lucide-react";
import { PASSWORD_RULES } from "@/lib/validation";

/** Password input with a show/hide toggle, a live checklist of the rules and a strength bar. */
export function PasswordField({ label = "Password", name = "password", autoComplete = "new-password", placeholder, compact = false }) {
  const [value, setValue] = useState("");
  const [show, setShow] = useState(false);
  const passed = PASSWORD_RULES.filter((r) => r.test(value)).length;
  const tone = passed <= 2 ? "var(--color-status-critical)" : passed <= 4 ? "var(--color-status-warning)" : "var(--color-status-good)";
  const strength = passed <= 2 ? "Weak" : passed <= 4 ? "Almost there" : "Strong";

  return (
    <div className="block">
      {label ? <span className="mb-1.5 block text-sm font-medium text-ink">{label}</span> : null}
      <div className="relative">
        <input
          name={name}
          type={show ? "text" : "password"}
          required
          minLength={8}
          maxLength={72}
          autoComplete={autoComplete}
          placeholder={placeholder}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-full rounded-lg border border-line bg-panel px-3 py-2.5 pr-10 text-sm text-ink transition placeholder:text-faint focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/15"
        />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"}
          className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted hover:text-ink">
          {show ? <EyeOff className="size-4" aria-hidden="true"/> : <Eye className="size-4" aria-hidden="true"/>}
        </button>
      </div>
      {value ? (
        <div className="mt-2 space-y-2" aria-live="polite">
          <div className="flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-raised">
              <div className="h-full rounded-full transition-all" style={{ width: `${(passed / PASSWORD_RULES.length) * 100}%`, background: tone }}/>
            </div>
            <span className="text-[11px] font-medium" style={{ color: tone }}>{strength}</span>
          </div>
          <ul className={`grid gap-1 text-xs ${compact ? "" : "sm:grid-cols-2"}`}>
            {PASSWORD_RULES.map((r) => {
              const ok = r.test(value);
              return (
                <li key={r.id} className={`flex items-center gap-1.5 ${ok ? "text-[var(--color-status-good)]" : "text-muted"}`}>
                  {ok ? <Check className="size-3.5" aria-hidden="true"/> : <X className="size-3.5" aria-hidden="true"/>}{r.label}
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <span className="mt-1 block text-xs text-muted">8+ characters with uppercase, lowercase, a number and a special character.</span>
      )}
    </div>
  );
}
