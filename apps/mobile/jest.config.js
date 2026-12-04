module.exports = {
  preset: "jest-expo",
  setupFiles: ["<rootDir>/src/__tests__/setup.ts"],
  testMatch: ["<rootDir>/src/**/__tests__/**/*.test.ts?(x)"],
  // These packages ship ESM or untranspiled source and must go through Babel under Jest.
  transformIgnorePatterns: [
    "node_modules/(?!((jest-)?react-native|fractional-indexing|@react-native(-community)?|@react-native/.*|expo(nent)?|@expo(nent)?/.*|expo-.*|@expo-google-fonts/.*|@react-navigation/.*|@sentry/react-native|@gorhom/bottom-sheet|@shopify/flash-list|react-native-.*|@testing-library/react-native)/)",
  ],
  collectCoverageFrom: ["src/lib/**/*.ts", "src/components/**/*.tsx"],
};
