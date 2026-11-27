import { useCallback, useState } from "react";
import { Text, View, Pressable } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSession } from "./session";
import { useResource } from "./hooks";
import { api, money, ApiError, type Balance, type Expense, type MemberStatementData, type Page, type Settlement, type Transfer } from "./api";
import { Button, Card, Empty, ErrorMessage, Screen, Select, Badge, styles } from "./ui";
import { RoomSwitch } from "./room-switch";

type LegacyBalances = { items: Balance[]; debts?: Transfer[] };
type LegacyPage<T> = Page<T>;

/**
 * The hosted API may lag the app release. Keep former-member statements usable
 * against its stable ledger endpoints while the dedicated statement endpoint
 * rolls out. All values still come from the server; this is only a read model.
 */
async function getMemberStatement(roomId: string, memberId: string, filter: string, page: number): Promise<MemberStatementData> {
  const query = `transaction_type=${encodeURIComponent(filter)}&page=${page}`;
  try {
    return await api<MemberStatementData>(`/rooms/${roomId}/balances/${memberId}?${query}`);
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) throw error;
  }

  const [snapshot, expensePage, settlementPage, suggestionPage] = await Promise.all([
    api<LegacyBalances>(`/rooms/${roomId}/balances`),
    api<LegacyPage<Expense>>(`/rooms/${roomId}/expenses?page=1&page_size=100`),
    api<LegacyPage<Settlement>>(`/rooms/${roomId}/settlements?page=1&page_size=100`),
    api<{ items: Transfer[] }>(`/rooms/${roomId}/settlements/suggestions`),
  ]);
  const balance = snapshot.items.find(item => item.user_id === memberId);
  if (!balance) throw new ApiError("This member has no balance record in this household.", 404);

  const memberExpenses = expensePage.items
    .filter(item => item.status === "posted" || item.status === "reversed")
    .filter(item => item.paid_by === memberId || item.splits?.some(split => split.user_id === memberId))
    .map(item => ({ ...item, kind: "expense" as const, member_share_paise: item.splits?.find(split => split.user_id === memberId)?.share_paise || 0 }));
  const memberSettlements = settlementPage.items.filter(item => item.from_user_id === memberId || item.to_user_id === memberId);
  const transactions = [
    ...memberExpenses.filter(item => filter === "all" || filter === "expenses" || (filter === "reversed" && item.status === "reversed")),
    ...memberSettlements.filter(item => filter === "all" || filter === "payments" || (filter === "pending" && item.status === "pending") || (filter === "settled" && item.status === "completed"))
      .map(item => ({ ...item, kind: "payment" as const })),
  ].sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
  const owes = suggestionPage.items.filter(item => item.from_user_id === memberId);
  const owedTo = suggestionPage.items.filter(item => item.to_user_id === memberId);
  const start = (page - 1) * 20;
  const expenses = memberExpenses.filter(item => filter === "all" || filter === "expenses" || (filter === "reversed" && item.status === "reversed"));
  const completed = memberSettlements.filter(item => item.status === "completed").reduce((sum, item) => sum + item.amount_paise, 0);
  const pending = memberSettlements.filter(item => item.status === "pending").reduce((sum, item) => sum + item.amount_paise, 0);
  return {
    balance,
    owes,
    owed_to: owedTo,
    expenses: { items: expenses, page: 1, page_size: expenses.length || 1, total: expenses.length },
    settlements: memberSettlements,
    summary: {
      payable_paise: Math.max(0, -balance.net_paise),
      receivable_paise: Math.max(0, balance.net_paise),
      completed_paise: completed,
      pending_paise: pending,
    },
    transactions: { items: transactions.slice(start, start + 20) as unknown as MemberStatementData["transactions"]["items"], page, page_size: 20, total: transactions.length },
    payment_requests: [],
  };
}

export default function MemberStatement() {
  const { memberId } = useLocalSearchParams<{ memberId: string }>();
  const { room, user } = useSession(); const router = useRouter();
  const [filter, setFilter] = useState("all"), [page, setPage] = useState(1);
  const path = room && memberId ? `/rooms/${room.id}/balances/${memberId}?transaction_type=${filter}&page=${page}` : null;
  const loadStatement = useCallback(() => getMemberStatement(room!.id, memberId!, filter, page), [room?.id, memberId, filter, page]);
  const result = useResource<MemberStatementData>(path, path ? loadStatement : undefined);
  const person = (id: string) => room?.members.find(member => member.user_id === id)?.display_name || "Former member";
  const data = result.data;
  return <Screen title={`${person(memberId || "")}’s statement`} subtitle="Original expenses and confirmed household payments." loading={result.loading} refresh={result.refresh}>
    <Button title="Back" secondary onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)")} />
    <RoomSwitch /><ErrorMessage error={result.error} />
    {data && <>
      <Card style={styles.balanceCard}><Text style={styles.balanceLabel}>CURRENT NET POSITION</Text><Text style={styles.balanceAmount}>{data.balance.net_paise < 0 ? "Owes " : data.balance.net_paise > 0 ? "Gets back " : "Settled "}{money(Math.abs(data.balance.net_paise))}</Text><Text style={styles.balanceMeta}>Expenses paid {money(data.balance.paid_paise)} ? Member share {money(data.balance.share_paise)}</Text></Card>
      <Card><Text style={styles.heading}>{person(memberId || "Member")} ? totals</Text>{[["Expenses this member paid", data.balance.paid_paise], ["This member's share", data.balance.share_paise], ["Net payable", data.summary.payable_paise], ["Net receivable", data.summary.receivable_paise], ["Confirmed payments sent or received", data.summary.completed_paise], ["Payments awaiting confirmation", data.summary.pending_paise]].map(([label, value]) => <View key={String(label)} style={styles.row}><Text style={[styles.text, { flex: 1 }]}>{label}</Text><Text style={styles.heading}>{money(Number(value))}</Text></View>)}</Card>
      <Card><Text style={styles.heading}>Needs to pay</Text>{data.owes.length ? data.owes.map(item => <View style={styles.row} key={item.to_user_id}><Text style={styles.text}>{person(item.to_user_id)}</Text><Text style={styles.heading}>{money(item.amount_paise)}</Text></View>) : <Empty message="No payment due." />}<Text style={styles.heading}>Needs to receive</Text>{data.owed_to.length ? data.owed_to.map(item => <View style={styles.row} key={item.from_user_id}><Text style={styles.text}>{person(item.from_user_id)}</Text><Text style={styles.heading}>{money(item.amount_paise)}</Text></View>) : <Empty message="Nothing outstanding." />}<Text style={styles.statLabel}>These are net household settlement suggestions, after offsetting shared debts.</Text></Card>
      <Card><Text style={styles.heading}>Complete transaction history</Text><Select label="Transaction filter" value={filter} onChange={value => { setFilter(value); setPage(1); }} options={["all", "expenses", "payments", "pending", "settled", "reversed"].map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }))} />
        {data.transactions.items.map(item => <Pressable accessibilityRole="button" key={item.id} onPress={() => item.kind === "expense" ? router.push({ pathname: "/expense-detail", params: { expenseId: item.id, roomId: room!.id } }) : router.push({ pathname: "/payments", params: { initialTab: "history" } })} style={styles.line}>
          <View style={styles.row}><Text style={[styles.heading, { flex: 1 }]}>{item.kind === "expense" ? `${person(item.paid_by)} paid ? ${item.description}` : `${person(item.from_user_id)} sent to ${person(item.to_user_id)}`}</Text><Badge label={item.status} /></View>
          <Text style={styles.text}>{money(item.kind === "expense" ? item.total_paise : item.amount_paise)}</Text>
          {item.kind === "expense" && <Text style={styles.subtitle}>This member's share {money(item.member_share_paise || 0)} ? split with {item.splits.length} people</Text>}
          {item.kind === "payment" && <Text style={styles.subtitle}>{item.payment_method || "Payment"}{item.utr ? ` ? UTR ${item.utr}` : ""}{item.note ? ` ? ${item.note}` : ""}</Text>}
          <Text style={styles.statLabel}>{item.expense_date || new Date(item.created_at || "").toLocaleDateString("en-IN")}</Text>
        </Pressable>)}
        {!data.transactions.items.length && <Empty message="No transactions match this filter." />}
        <View style={styles.row}><Button title="Previous" secondary disabled={page === 1} onPress={() => setPage(page - 1)} /><Text style={styles.statLabel}>Page {page}</Text><Button title="Next" secondary disabled={page * 20 >= data.transactions.total} onPress={() => setPage(page + 1)} /></View>
      </Card>
      <Card><Text style={styles.heading}>Payment requests with {person(memberId || "this member")}</Text>{data.payment_requests.map(item => <View style={styles.line} key={item.id}><Text style={styles.text}>{item.requester_id === user?.id ? `You requested from ${person(item.payer_id)}` : `${person(item.requester_id)} requested from you`}</Text><Text style={styles.heading}>{money(item.amount_paise)} total ? {money(item.remaining_paise)} remaining</Text><View style={styles.row}><Text style={styles.subtitle}>{item.message || "Payment request"}</Text><Badge label={item.status.replaceAll("_", " ")} /></View><Text style={styles.statLabel}>{money(item.paid_paise)} recorded ? due {new Date(item.expires_at).toLocaleDateString("en-IN")}</Text></View>)}{!data.payment_requests.length && <Empty message="No payment requests between you and this member." />}<Button title={`Request payment from ${person(memberId || "member")}`} onPress={() => router.push({ pathname: "/request-money", params: { roomId: room!.id, memberId } })} /></Card>
      <Button title="Open Payment Center" onPress={() => router.push({ pathname: "/payments", params: { initialTab: "history" } })} />
    </>}
  </Screen>;
}
