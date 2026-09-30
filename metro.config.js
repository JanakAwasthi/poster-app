const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const posterRoot = path.resolve(__dirname, "..", "poster");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// The mobile app imports shared source from the web repo (read-only).
// Path aliases themselves live in tsconfig.json (Metro reads them from there);
// watchFolders only tells Metro to watch the sibling checkout.
config.watchFolders = [posterRoot];

module.exports = config;
