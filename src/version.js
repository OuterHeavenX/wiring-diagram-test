// App version, filled in by scripts/build.mjs. Change the number in package.json.
/* global __APP_VERSION__, __BUILD_DATE__, __BUILD_COMMIT__ */
export const VERSION = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev";
export const BUILD_DATE = typeof __BUILD_DATE__ !== "undefined" ? __BUILD_DATE__ : "";
export const BUILD_COMMIT = typeof __BUILD_COMMIT__ !== "undefined" ? __BUILD_COMMIT__ : "";
