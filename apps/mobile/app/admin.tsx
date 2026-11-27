import { Redirect, useRouter } from "expo-router";
import { ActivityIndicator } from "react-native";
import { useSession } from "../src/session";
import { PlatformAdmin } from "../src/admin";
import { Button, Screen } from "../src/ui";

export default function AdminScreen() {
  const { user, loading } = useSession();
  const router = useRouter();
  if (loading) {
    return <Screen title="Platform administration"><ActivityIndicator /></Screen>;
  }
  if (!user || user.platform_role !== "super_admin") {
    return <Redirect href="/(tabs)/profile" />;
  }
  return (
    <Screen title="Platform administration" subtitle="Manage accounts, rooms and audit history.">
      <Button secondary title="Back to profile" onPress={() => router.back()} />
      <PlatformAdmin />
    </Screen>
  );
}
