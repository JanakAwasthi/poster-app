/**
 * Android 11+ hides other installed packages from PackageManager queries
 * unless they are explicitly declared. `IntentLauncher.openApplication()`
 * resolves its target through `getLaunchIntentForPackage()`, which is subject
 * to that filtering, so the mail apps we may launch by package name must be
 * listed in the manifest's `<queries>` element.
 */
const { withAndroidManifest } = require("@expo/config-plugins");

const MAIL_PACKAGES = [
  "com.google.android.gm", // Gmail
  "com.microsoft.office.outlook", // Outlook
  "com.samsung.android.email", // Samsung Email
  "com.sec.android.email", // Samsung Email (older)
  "com.yahoo.mobile.client.mail", // Yahoo Mail
];

module.exports = function withMailAppQueries(config) {
  return withAndroidManifest(config, ({ modResults, ...rest }) => {
    const manifest = modResults.manifest;
    if (!Array.isArray(manifest.queries) || manifest.queries.length === 0) {
      manifest.queries = [{}];
    }
    const queries = manifest.queries[0];
    if (!Array.isArray(queries.package)) {
      queries.package = [];
    }
    for (const name of MAIL_PACKAGES) {
      if (!queries.package.some((entry) => entry.$?.["android:name"] === name)) {
        queries.package.push({ $: { "android:name": name } });
      }
    }
    return { modResults, ...rest };
  });
};
