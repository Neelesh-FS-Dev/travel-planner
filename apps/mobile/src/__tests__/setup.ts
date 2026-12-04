// Native modules are replaced in tests; the JS logic around them is what we test.
jest.mock("expo-secure-store", () => {
  const store = new Map<string, string>();
  return {
    getItemAsync: async (k: string) => store.get(k) ?? null,
    setItemAsync: async (k: string, v: string) => void store.set(k, v),
    deleteItemAsync: async (k: string) => void store.delete(k),
  };
});

jest.mock("expo-crypto", () => ({
  randomUUID: () => {
    const h = "0123456789abcdef";
    let s = "";
    for (let i = 0; i < 36; i++) s += i === 8 || i === 13 || i === 18 || i === 23 ? "-" : i === 14 ? "4" : h[Math.floor(Math.random() * 16)];
    return s;
  },
  digestStringAsync: async (_alg: string, input: string) => `sha256:${input}`,
}));

jest.mock("react-native-maps", () => {
  const React = require("react");
  const View = require("react-native").View;
  const Mock = (props: object) => React.createElement(View, props);
  return { __esModule: true, default: Mock, Marker: Mock, Polyline: Mock };
});

// Reanimated 4 needs the native worklets runtime, which Jest does not have. Only the APIs the components use are stubbed.
jest.mock("react-native-reanimated", () => {
  const React = require("react");
  const { View } = require("react-native");
  const identity = (v: unknown) => v;
  return {
    __esModule: true,
    default: { View },
    Animated: { View },
    useSharedValue: (v: unknown) => ({ value: v }),
    useAnimatedStyle: (fn: () => object) => fn(),
    withRepeat: identity,
    withTiming: identity,
    withSpring: identity,
    runOnJS: (fn: (...a: unknown[]) => unknown) => fn,
    _React: React,
  };
});

jest.mock("react-native-gesture-handler", () => {
  const { View } = require("react-native");
  const React = require("react");
  const chain = (): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const m of ["activeOffsetY", "onUpdate", "onEnd"]) c[m] = () => c;
    return c;
  };
  return {
    Gesture: { Pan: chain },
    GestureDetector: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
    GestureHandlerRootView: View,
  };
});
