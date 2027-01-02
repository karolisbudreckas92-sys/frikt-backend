// The localized permission texts (locales/en.json, locales/es.json) are also written into Android's
// values-b+en / values-b+es folders, but not into the default values folder. Android lint then stops
// the release build with "ExtraTranslation". Those iOS-only keys are harmless on Android, so that one
// check is turned off.
const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = function withAndroidLint(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (!cfg.modResults.contents.includes("disable 'ExtraTranslation'")) {
      cfg.modResults.contents += "\nandroid {\n    lint {\n        disable 'ExtraTranslation'\n    }\n}\n";
    }
    return cfg;
  });
};
