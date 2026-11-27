import { Text } from "react-native";
import { useRouter, type ErrorBoundaryProps } from "expo-router";
import { Button, ErrorMessage, Screen, styles } from "./ui";

/** Keep an unexpected payment/chat screen error inside the app and offer recovery. */
export function RouteError({ error, retry }: ErrorBoundaryProps) {
  const router = useRouter();
  return <Screen title="We hit a problem" subtitle="Your account and saved ledger data are unchanged.">
    <ErrorMessage error={error.message || "This screen could not be opened."} />
    <Text style={styles.subtitle}>Try again, or return to your household dashboard.</Text>
    <Button title="Try again" onPress={retry} />
    <Button title="Back to home" secondary onPress={() => router.replace("/(tabs)")} />
  </Screen>;
}
