import type { ExpoConfig, ConfigContext } from "expo/config";
import { normalizeMobileApiUrl } from "./config/api-url";
export default ({ config }: ConfigContext): ExpoConfig => {
  const production = process.env.EAS_BUILD_PROFILE === "production";
  const configuredEas = config.extra?.eas && typeof config.extra.eas === "object" ? config.extra.eas : {};
  const easProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID || configuredEas.projectId;
  const apiUrl = normalizeMobileApiUrl(process.env.EXPO_PUBLIC_API_URL, {
    allowHttp: !production,
  });
  return {
    ...config,
    name: "RoomMate Ledger",
    slug: "roommate-ledger",
    version: "1.2.1",
    scheme: "roommate-ledger",
    orientation: "portrait",
    userInterfaceStyle: "light",
    android: {
      package: "com.roommate.ledger",
      versionCode: 15,
      allowBackup: false,
    },
    plugins: [
      "expo-router",
      "expo-secure-store",
      "expo-status-bar",
      "expo-system-ui",
      ["expo-image-picker", { photosPermission: "Choose a profile photo to share with your roommates." }],
      ["expo-notifications", { defaultChannel: "room-updates", color: "#7542b5" }],
      [
        "./plugins/with-local-network",
        { allowHttp: !production && apiUrl.startsWith("http://") },
      ],
    ],
    extra: {
      ...config.extra,
      ...(easProjectId ? { eas: { ...configuredEas, projectId: easProjectId } } : {}),
      apiUrl,
      allowDevelopmentHttp: !production && apiUrl.startsWith("http://"),
    },
  };
};
