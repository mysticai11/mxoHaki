module.exports = function (api) {
  api.cache(true);
  return {
    // Reanimated v4.7.1 + react-native-worklets v0.13.2:
    // babel-preset-expo (SDK 58) injects `react-native-worklets/plugin` automatically when
    // `worklets: true`, preventing duplicate plugin registration errors in Metro.
    presets: [['babel-preset-expo', { worklets: true }]],
  };
};
