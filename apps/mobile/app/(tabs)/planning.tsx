import { useEffect, useState } from "react";
import { Alert, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { api, money, toPaise, today, type Category, type Page } from "../../src/api";
import { useSession } from "../../src/session";
import { useResource } from "../../src/hooks";
import { Button, Card, Empty, ErrorMessage, Input, Screen, Select, styles, colors } from "../../src/ui";
import { RoomSwitch } from "../../src/room-switch";
import { rupees, type Budget, type SavingsGoal } from "../../../../packages/api-contract/planning";

export default function Planning() {
  const { room, user } = useSession(), router = useRouter();
  const [scope, setScope] = useState("personal"), [month, setMonth] = useState(today(room?.timezone).slice(0, 7));
  const base = scope === "personal" ? "/personal" : room ? `/rooms/${room.id}` : null;
  const monthValid = /^20\d{2}-(0[1-9]|1[0-2])$/.test(month);
  const budget = useResource<Budget>(base && monthValid ? `${base}/budgets/${month}` : null);
  const categories = useResource<Page<Category>>(base ? `${base}/categories` : null);
  const goals = useResource<Page<SavingsGoal>>(user ? "/personal/savings-goals" : null);
  const [limit, setLimit] = useState(""), [limits, setLimits] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [goal, setGoal] = useState<SavingsGoal | null>(null), [goalOpen, setGoalOpen] = useState(false);
  const [name, setName] = useState(""), [target, setTarget] = useState(""), [saved, setSaved] = useState("0");
  const canEdit = scope === "personal" || !!room?.members.some(m => m.user_id === user?.id && m.role === "room_admin" && m.status === "active") && room.status === "active";
  useEffect(() => { setEditing(false); setMessage(""); setError(""); }, [base, month]);
  function editBudget() {
    if (!budget.data) return;
    setLimit(budget.data.limit_paise ? rupees(budget.data.limit_paise) : "");
    setLimits(Object.fromEntries(budget.data.category_limits.map(x => [x.category_id, rupees(x.limit_paise)])));
    setEditing(true);
  }
  async function act(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try { await action(); setMessage(success); budget.refresh(); goals.refresh(); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }
  return <Screen title="Budgets & savings" subtitle="Plan household spending and your private goals." loading={budget.loading} refresh={() => { budget.refresh(); goals.refresh(); }}>
    <Button title="Back" secondary onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)")} /><RoomSwitch />
    <Select label="Budget scope" value={scope} onChange={setScope} options={[{ label: "My private budget", value: "personal" }, { label: "Household budget", value: "room" }]} />
    <Input label="Budget month (YYYY-MM)" value={month} onChangeText={setMonth} maxLength={7} />
    <ErrorMessage error={error || budget.error || categories.error || goals.error || (!monthValid ? "Enter a month as YYYY-MM." : "")} />
    {!!message && <Text accessibilityLiveRegion="polite" style={[styles.subtitle, { color: colors.success }]}>{message}</Text>}
    {!base && <Empty message="Choose a household to see its budget." />}
    {budget.data && <Card><Text style={styles.heading}>{scope === "personal" ? "My private" : "Household"} monthly budget</Text>
      <Text style={styles.amount}>{money(budget.data.spent_paise)} spent</Text>
      <Text style={styles.subtitle}>{budget.data.limit_paise ? `${money(budget.data.limit_paise)} limit · ${money(Math.abs(budget.data.remaining_paise))} ${budget.data.over_budget ? "over budget" : "remaining"}` : "No limit set for this month."}</Text>
      {budget.data.over_budget && <Text accessibilityRole="alert" style={{ color: colors.danger }}>Monthly spending is above your budget.</Text>}
      {budget.data.category_limits.map(item => <Text key={item.category_id} style={[styles.text, item.spent_paise > item.limit_paise && { color: colors.danger }]}>{categories.data?.items.find(c => c.id === item.category_id)?.name || "Category"}: {money(item.spent_paise)} / {money(item.limit_paise)}</Text>)}
      {canEdit && !editing && <Button title="Edit budget" secondary onPress={editBudget} />}
      {!canEdit && <Text style={styles.subtitle}>Household administrators can change this budget.</Text>}
      {editing && <><Input label="Monthly limit (₹)" value={limit} onChangeText={setLimit} keyboardType="decimal-pad" />
        <Text style={styles.subtitle}>Optional category limits. Leave blank to omit a limit.</Text>
        {categories.data?.items.filter(c => c.is_active || limits[c.id]).map(c => <Input key={c.id} label={`${c.name} limit (₹)`} value={limits[c.id] || ""} onChangeText={value => setLimits({ ...limits, [c.id]: value })} keyboardType="decimal-pad" />)}
        <Button title="Save budget" disabled={busy} onPress={() => act(async () => { await api(`${base}/budgets/${month}`, { method: "PUT", body: JSON.stringify({ limit_paise: toPaise(limit), category_limits: Object.entries(limits).filter(([, value]) => value.trim()).map(([category_id, value]) => ({ category_id, limit_paise: toPaise(value) })) }) }); setEditing(false); }, "Budget saved.")} />
        <Button title="Cancel budget edit" secondary disabled={busy} onPress={() => setEditing(false)} /></>}
    </Card>}
    <Card><Text style={styles.heading}>My private savings goals</Text><Text style={styles.subtitle}>Progress is entered by you. Saving a goal does not move money or change room balances.</Text>
      {!goals.loading && !goals.data?.items.length && <Empty message="Create a goal for something you are saving towards." />}
      {goals.data?.items.map(item => <View key={item.id} style={styles.line}><Text style={styles.heading}>{item.name}</Text><Text style={styles.text}>{money(item.saved_paise)} of {money(item.target_paise)}</Text>
        <View style={styles.row}><Button title="Update goal" secondary onPress={() => { setGoal(item); setName(item.name); setTarget(rupees(item.target_paise)); setSaved(rupees(item.saved_paise)); setGoalOpen(true); }} />
          <Button title="Archive" secondary disabled={busy} onPress={() => Alert.alert("Archive savings goal?", item.name, [{ text: "Keep", style: "cancel" }, { text: "Archive", onPress: () => act(() => api(`/personal/savings-goals/${item.id}`, { method: "DELETE" }), "Goal archived.") }])} /></View></View>)}
      {!goalOpen && <Button title="New savings goal" secondary onPress={() => { setGoal(null); setName(""); setTarget(""); setSaved("0"); setGoalOpen(true); }} />}
      {goalOpen && <><Input label="Goal name" value={name} onChangeText={setName} maxLength={200} /><Input label="Target amount (₹)" value={target} onChangeText={setTarget} keyboardType="decimal-pad" /><Input label="Progress saved (₹)" value={saved} onChangeText={setSaved} keyboardType="decimal-pad" />
        <Button title="Save goal" disabled={busy} onPress={() => act(async () => { await api(goal ? `/personal/savings-goals/${goal.id}/${goal.version}` : "/personal/savings-goals", { method: goal ? "PUT" : "POST", body: JSON.stringify({ name, target_paise: toPaise(target), saved_paise: /^0(?:\.0{1,2})?$/.test(saved.trim()) ? 0 : toPaise(saved) }) }); setGoalOpen(false); }, "Savings goal saved.")} />
        <Button title="Cancel goal edit" secondary disabled={busy} onPress={() => setGoalOpen(false)} /></>}
    </Card>
  </Screen>;
}
