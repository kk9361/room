import { Alert, Text } from "react-native";
import { useState } from "react";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useSession } from "../src/session";
import { useResource } from "../src/hooks";
import { api, money, type Expense } from "../src/api";
import { Screen, Card, Button, ErrorMessage, styles } from "../src/ui";
export default function PersonalDetail() {
  const { user } = useSession(), router = useRouter();
  const { expenseId } = useLocalSearchParams<{ expenseId: string }>();
  const result = useResource<Expense>(user && expenseId ? `/personal/expenses/${expenseId}` : null);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  if (!user) return <Redirect href="/sign-in" />;
  const item = result.data;
  return <Screen title="Personal expense" subtitle="Private to you. Excluded from household settlements." loading={result.loading} refresh={result.refresh}>
    <Button title="Back" secondary onPress={() => router.canGoBack() ? router.back() : router.replace("/personal")} />
    <ErrorMessage error={error || result.error} />
    {item && <Card><Text style={styles.heading}>{item.description}</Text><Text style={styles.amount}>{money(item.amount_paise!)}</Text><Text style={styles.subtitle}>{item.expense_date} · {(item.payment_method || "other").replaceAll("_", " ")}</Text>{!!item.notes && <Text style={styles.text}>{item.notes}</Text>}
      <Button title="Edit expense" secondary onPress={() => router.push({ pathname: "/expense", params: { personal: "1", edit: item.id } })} />
      <Button title="Delete expense" secondary disabled={busy} onPress={() => Alert.alert("Delete personal expense?", item.description, [{ text: "Keep", style: "cancel" }, { text: "Delete", style: "destructive", onPress: async () => { setBusy(true); try { await api(`/personal/expenses/${item.id}`, { method: "DELETE" }); router.replace("/personal"); } catch (reason) { setError((reason as Error).message); } finally { setBusy(false); } } }])} />
    </Card>}
  </Screen>;
}
