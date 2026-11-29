// Account rules shared by every sign-up and password form. The API (apps/api/app/accounts.py) enforces the same rules,
// so a request that skips these forms is refused too.

/** Email providers accepted for accounts, plus official government domains for municipal staff. */
export const ALLOWED_EMAIL_DOMAINS = ["gmail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com"];
export const ALLOWED_EMAIL_SUFFIXES = [".gov.in", ".nic.in"];

export function emailProblem(raw: string): string | null {
  const email = raw.trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return "Enter a valid email address.";
  const domain = email.split("@")[1];
  if (ALLOWED_EMAIL_DOMAINS.includes(domain) || ALLOWED_EMAIL_SUFFIXES.some((s) => domain.endsWith(s))) return null;
  return `Use a Gmail, Outlook, Hotmail, Live, Yahoo or iCloud address (or an official .gov.in / .nic.in address).`;
}

export const PASSWORD_RULES: { id: string; label: string; test: (p: string) => boolean }[] = [
  { id: "length", label: "At least 8 characters", test: (p) => p.length >= 8 },
  { id: "upper", label: "An uppercase letter (A–Z)", test: (p) => /[A-Z]/.test(p) },
  { id: "lower", label: "A lowercase letter (a–z)", test: (p) => /[a-z]/.test(p) },
  { id: "digit", label: "A number (0–9)", test: (p) => /\d/.test(p) },
  { id: "special", label: "A special character (e.g. ! @ # $ %)", test: (p) => /[^A-Za-z0-9\s]/.test(p) },
];

export function passwordProblem(p: string): string | null {
  if (p.length > 72) return "Use at most 72 characters.";
  if (/\s/.test(p)) return "The password cannot contain spaces.";
  const missing = PASSWORD_RULES.filter((r) => !r.test(p)).map((r) => r.label.toLowerCase());
  return missing.length ? `The password needs: ${missing.join(", ")}.` : null;
}
