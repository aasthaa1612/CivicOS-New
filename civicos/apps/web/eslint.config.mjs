import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  // Animation components copied from Reactbits (and the landing page that uses them) read refs during render by
  // design; keep these React Compiler checks visible as warnings there rather than failing CI.
  {
    files: ["src/Reactbits/**", "app/page.jsx"],
    rules: { "react-hooks/refs": "warn", "react-hooks/set-state-in-effect": "warn" },
  },
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Vite build output
    "dist/**",
  ]),
]);

export default eslintConfig;
