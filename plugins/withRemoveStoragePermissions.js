const { withAndroidManifest } = require("@expo/config-plugins");

const STORAGE_PERMISSIONS = [
  "android.permission.READ_EXTERNAL_STORAGE",
  "android.permission.WRITE_EXTERNAL_STORAGE",
];

/**
 * Expo config plugin to strip READ_EXTERNAL_STORAGE and WRITE_EXTERNAL_STORAGE
 * from the merged AndroidManifest.xml (e.g. merged from expo-file-system) using
 * tools:node="remove".
 */
function withRemoveStoragePermissions(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults.manifest;
    manifest.$ = manifest.$ || {};
    if (!manifest.$["xmlns:tools"]) {
      manifest.$["xmlns:tools"] = "http://schemas.android.com/tools";
    }

    const permissions = manifest["uses-permission"] || [];
    const filtered = permissions.filter(
      (entry) => !STORAGE_PERMISSIONS.includes(entry?.$?.["android:name"]),
    );

    for (const permissionName of STORAGE_PERMISSIONS) {
      filtered.push({
        $: {
          "android:name": permissionName,
          "tools:node": "remove",
        },
      });
    }

    manifest["uses-permission"] = filtered;
    return modConfig;
  });
}

module.exports = withRemoveStoragePermissions;
