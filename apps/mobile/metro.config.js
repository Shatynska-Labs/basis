// Expo's default Metro configuration, which resolves the pnpm workspace's
// isolated install (read-health-connect-on-the-device design decision 2).
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
