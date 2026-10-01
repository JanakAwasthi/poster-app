const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    // src/shared is vendored from the web repo (scripts/sync-shared.mjs) and
    // linted there; rules are enforced by the web repo's config instead.
    ignores: ["dist/*", "src/shared/**"],
  },
  {
    files: ["**/__tests__/**/*.ts", "src/test-utils/**/*.ts"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
]);
