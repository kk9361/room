import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { SessionProvider, useSession } from "../src/session";
export const unstable_settings = { initialRouteName: "index" };
function Navigation() {
  const { user } = useSession();
  return <Stack key={`${user?.id || "signed-out"}:${!!user?.must_change_password}`} screenOptions={{ headerShown: false }}>
    <Stack.Screen name="index" />
    <Stack.Screen name="sign-in" />
    <Stack.Protected guard={!!user && !user.must_change_password} redirectTo="/sign-in">
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="expense" options={{ presentation: "modal" }} />
      <Stack.Screen name="expense-detail" />
      <Stack.Screen name="personal" />
      <Stack.Screen name="personal-detail" />
      <Stack.Screen name="payments" />
      <Stack.Protected guard={user?.platform_role === "super_admin"}>
        <Stack.Screen name="admin" />
      </Stack.Protected>
      <Stack.Screen name="request-money" />
      <Stack.Screen name="incoming-requests" />
      <Stack.Screen name="request-details" />
      <Stack.Screen name="upi-handoff" />
      <Stack.Screen name="payment-verification" />
      <Stack.Screen name="settlement-success" />
      <Stack.Screen name="member-balances" />
      <Stack.Screen name="roommate-balances" />
      <Stack.Screen name="member-statement" />
      <Stack.Screen name="settlement-history" />
      <Stack.Screen name="chat" />
      <Stack.Screen name="report-categories" />
    </Stack.Protected>
  </Stack>;
}
export default function Layout() {
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <Navigation />
      </SessionProvider>
    </SafeAreaProvider>
  );
}
