import { NativeModules, Platform } from "react-native";

type QuickAddNative = {
  canDrawOverlays(): Promise<boolean>;
  openOverlaySettings(): Promise<boolean>;
  startBubble(): Promise<boolean>;
  stopBubble(): Promise<boolean>;
  moveTaskToBack(): Promise<boolean>;
};

const native = NativeModules.RoomMateQuickAdd as QuickAddNative | undefined;
export const hasFloatingQuickAdd = Platform.OS === "android" && !!native;

export const floatingQuickAdd = {
  canDrawOverlays: () => native?.canDrawOverlays() ?? Promise.resolve(false),
  openOverlaySettings: () => native?.openOverlaySettings() ?? Promise.resolve(false),
  start: () => native?.startBubble() ?? Promise.resolve(false),
  stop: () => native?.stopBubble() ?? Promise.resolve(false),
  returnToPreviousApp: () => native?.moveTaskToBack() ?? Promise.resolve(false),
};
