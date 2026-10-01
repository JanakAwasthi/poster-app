const { getDefaultConfig } = require("expo/metro-config");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// Shared web code is vendored under src/shared/ (synced from the sibling
// poster/ repo by scripts/sync-shared.mjs), so no sibling watchFolder is
// needed - which also lets EAS cloud builds bundle without the web checkout.

module.exports = config;
