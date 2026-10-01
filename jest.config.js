const preset = require("jest-expo/jest-preset");

module.exports = {
  ...preset,
  setupFiles: [...(preset.setupFiles ?? []), "<rootDir>/jest.setup.js"],
  clearMocks: true,
  testMatch: ["**/__tests__/**/*.test.ts", "**/__tests__/**/*.test.tsx"],
  moduleNameMapper: {
    ...(preset.moduleNameMapper ?? {}),
    // Anchor @babel/runtime to this package's node_modules so vendored
    // shared code (src/shared) resolves it from here, not a parent folder.
    "^@babel/runtime/(.*)$": "<rootDir>/node_modules/@babel/runtime/$1",
  },
};
