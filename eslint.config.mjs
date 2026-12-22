import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["src/server/genie/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/server/services",
                "@/server/services/*",
                "**/services",
                "**/services/*",
                "@/server/db",
                "@/server/db/*",
                "**/db",
                "**/db/*",
              ],
              message:
                "Genie agent must reach food data only via /mcp and user/history data via the Commerce API.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/server/domain/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/server/services",
                "@/server/services/*",
                "@/server/db",
                "@/server/db/*",
                "pg",
                "drizzle-orm",
              ],
              message: "Domain layer must remain pure without DB/service imports.",
            },
          ],
        },
      ],
    },
  },
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "drizzle/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
