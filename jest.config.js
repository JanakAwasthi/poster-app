const preset = require("jest-expo/jest-preset");

module.exports = {
  ...preset,
  setupFiles: [...(preset.setupFiles ?? []), "<rootDir>/jest.setup.js"],
  clearMocks: true,
  testMatch: ["**/__tests__/**/*.test.ts", "**/__tests__/**/*.test.tsx"],
  moduleNameMapper: {
    ...(preset.moduleNameMapper ?? {}),
    // Shared code under ../poster/src resolves @babel/runtime against the
    // web app's node_modules (which does not install it); anchor it here.
    "^@babel/runtime/(.*)$": "<rootDir>/node_modules/@babel/runtime/$1",
  },
};
