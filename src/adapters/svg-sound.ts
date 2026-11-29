// react-native-svg includes this native-only dependency in a web touch mixin.
// RN Web's Platform.OS is always 'web', so Android's native touch sound is never
// invoked. Keep the unreachable import browser-safe without changing the icons.
export default { playTouchSound() {} };
