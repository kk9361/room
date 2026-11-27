import { Text, View } from "react-native";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useSession } from "../src/session";
import { useResource } from "../src/hooks";
import { money, type Expense } from "../src/api";
import { Screen, Card, Button, Badge, ErrorMessage, Empty, styles } from "../src/ui";

export default function ExpenseDetails() {
  const { expenseId, roomId } = useLocalSearchParams<{ expenseId: string; roomId: string }>();
  const { room, user } = useSession();
  const router = useRouter();
  const matches = room && (!roomId || room.id === roomId);
  const result = useResource<Expense>(matches && expenseId ? `/rooms/${room.id}/expenses/${expenseId}` : null);
  if (!user) return <Redirect href="/sign-in" />;
  const expense = result.data;
  const admin = room?.members.some(member => member.user_id === user.id && member.role === "room_admin");
  return <Screen title="Expense details" subtitle={room?.name} loading={result.loading} refresh={result.refresh}>
    <Button title="Back" secondary onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)/expenses")} />
    <ErrorMessage error={result.error} />
    {!matches && <Empty message="Choose the household this expense belongs to before opening it." />}
    {expense && <>
      <Card style={styles.balanceCard}><Text style={styles.balanceLabel}>{expense.description}</Text><Text style={styles.balanceAmount}>{money(expense.total_paise)}</Text><Text style={styles.balanceMeta}>{expense.expense_date} · {expense.category_name}</Text><Text style={styles.balanceMeta}>Paid by {expense.paid_by_name}</Text></Card>
      <Card><View style={styles.row}><Text style={styles.heading}>Individual shares</Text><Badge label={expense.status} tone={expense.status === "posted" ? "success" : "danger"} /></View><Text style={styles.subtitle}>{expense.split_type} split · {expense.splits.length} participants</Text>
        {(expense.member_shares || []).map(share => <View key={share.user_id} style={styles.line}><Text style={styles.text}>{share.display_name}{share.user_id === expense.paid_by ? " · paid for this expense" : ""}</Text><Text style={styles.amount}>{money(share.share_paise)}</Text></View>)}
      </Card>
      <Card><Text style={styles.heading}>Payments and audit</Text><Text style={styles.subtitle}>Payments settle the household net balance. This expense has no per-expense payment allocation; its original shares remain intact.</Text><Button title="View settlement history" secondary onPress={() => router.push("/payments")} />
        {expense.audit_history?.map(event => <View key={event.id} style={styles.line}><Text style={styles.text}>{event.action.replaceAll(".", " ")}</Text><Text style={styles.subtitle}>{new Date(event.created_at).toLocaleString("en-IN")}</Text></View>)}
        {!!expense.reversal_reason && <Text style={styles.error}>Reversed: {expense.reversal_reason}</Text>}
      </Card>
      {expense.status === "posted" && room?.status === "active" && (admin || expense.created_by === user.id) && <Button title="Reverse expense" secondary onPress={() => router.push({ pathname: "/expense", params: { reverse: expense.id } })} />}
    </>}
  </Screen>;
}
