import React, { forwardRef, useMemo } from "react";
import { Pressable, View } from "react-native";
import BottomSheet, { BottomSheetBackdrop, BottomSheetScrollView } from "@gorhom/bottom-sheet";
import { useTheme } from "../theme";
import { Text } from "./Text";

interface SheetProps {
  title: string;
  onClose: () => void;
  snapPoints?: (string | number)[];
  children: React.ReactNode;
}

/**
 * Bottom sheet for filters and pickers. Close is a labelled button (not only a swipe), so it works with
 * VoiceOver and TalkBack. The sheet is rendered in a portal by the provider in the root layout.
 */
export const Sheet = forwardRef<React.ComponentRef<typeof BottomSheet>, SheetProps>(function Sheet({ title, onClose, snapPoints = ["60%", "90%"], children }, ref) {
  const t = useTheme();
  const points = useMemo(() => snapPoints, [snapPoints]);
  return (
    <BottomSheet
      ref={ref}
      index={-1}
      snapPoints={points}
      enablePanDownToClose
      onClose={onClose}
      backgroundStyle={{ backgroundColor: t.color["bg.surface"] }}
      handleIndicatorStyle={{ backgroundColor: t.color["border.default"] }}
      backdropComponent={(p) => <BottomSheetBackdrop {...p} appearsOnIndex={0} disappearsOnIndex={-1} />}
    >
      <View accessibilityViewIsModal style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: t.space["4"], paddingBottom: t.space["2"] }}>
        <Text variant="title2" accessibilityRole="header">
          {title}
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ minHeight: t.touchTargetMin, minWidth: t.touchTargetMin, alignItems: "center", justifyContent: "center" }}>
          <Text variant="headline" tone="accent">
            Done
          </Text>
        </Pressable>
      </View>
      <BottomSheetScrollView contentContainerStyle={{ padding: t.space["4"], gap: t.space["3"] }}>{children}</BottomSheetScrollView>
    </BottomSheet>
  );
});
