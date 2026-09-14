import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

const webFiles = ["apps/web/**/*.{js,jsx,ts,tsx}"];
const webConfig = nextVitals.map((config) => ({
  ...config,
  files: webFiles,
}));

export default defineConfig([
  ...webConfig,
  ...nextTypeScript,
  globalIgnores([
    "**/coverage/**",
    "**/dist/**",
    "**/generated/**",
    "**/.next/**",
    "**/node_modules/**",
    "apps/web/next-env.d.ts",
  ]),
]);
