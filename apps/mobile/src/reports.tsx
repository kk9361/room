import { useState } from "react";
import { Text, View, Share } from "react-native";
import { useSession } from "./session";
import { useResource } from "./hooks";
import { api, money, today, type AnalyticsReport, type Category, type Page, type Member, type Report } from "./api";
import { Screen, Card, Input, Select, Button, ErrorMessage, Empty, styles } from "./ui";
import { RoomSwitch } from "./room-switch";
import { AnalyticsCharts } from "./charts";
import { useRouter } from "expo-router";

export default function Reports() {
  const { room } = useSession();
  const router = useRouter();
  const [scope, setScope] = useState("room"), [period, setPeriod] = useState("monthly");
  const [anchor, setAnchor] = useState(today(room?.timezone));
  const [from, setFrom] = useState(today(room?.timezone).slice(0, 7) + "-01"), [to, setTo] = useState(today(room?.timezone));
  const [category, setCategory] = useState(""), [member, setMember] = useState("");
  const [error, setError] = useState("");
  const categories = useResource<Page<Category>>(scope === "personal" ? "/personal/categories" : room ? `/rooms/${room.id}/categories` : null);
  const members = useResource<{ items: Member[] }>(room ? `/rooms/${room.id}/members` : null);
  const query = new URLSearchParams({ scope, period, anchor, ...(period === "custom" ? { from, to } : {}), ...(category ? { category_id: category } : {}), ...(member ? { member_id: member } : {}) });
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(anchor);
  const root = scope === "personal" ? "/personal" : room ? `/rooms/${room.id}` : null;
  const result = useResource<AnalyticsReport>(valid && root && (scope !== "member" || member) ? `${root}/reports/analytics?${query}` : null);
  const canFallback = !!root && valid && period === "monthly" && (scope === "room" || scope === "personal") && /404|not found/i.test(result.error);
  const [fallbackYear, fallbackMonth] = anchor.split("-");
  const legacy = useResource<Report>(canFallback ? `${root}/reports/monthly?year=${fallbackYear}&month=${Number(fallbackMonth)}` : null);
  const data = result.data;
  const shownError = canFallback ? legacy.error : result.error;
  return <Screen title="Reports" subtitle="Real spending, clear patterns, and reconciled payments." loading={result.loading || legacy.loading} refresh={() => { result.refresh(); legacy.refresh(); }}>
    <RoomSwitch />
    <View style={styles.chips}>
      <Button title="Room analytics" secondary={scope !== "room"} onPress={() => { setScope("room"); setCategory(""); }} />
      <Button title="Personal analytics" secondary={scope !== "personal"} onPress={() => { setScope("personal"); setCategory(""); }} />
    </View>
    {(scope === "room" || scope === "personal") && <Button title="Open separate category page" secondary onPress={() => router.push({ pathname: "/report-categories", params: { scope, anchor } })} />}
    <Card>
      <Select label="Report scope" value={scope} onChange={value => { setScope(value); setCategory(""); }} options={[
        { value: "room", label: "Shared room expenses" }, { value: "personal", label: "My private personal expenses" },
        { value: "all_my", label: "All my expenses (my share + personal)" }, { value: "member", label: "Member expense shares" }, { value: "settlements", label: "Settlement reports" },
      ]} />
      <Select label="Report period" value={period} onChange={setPeriod} options={["daily", "weekly", "monthly", "quarterly", "yearly", "custom"].map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }))} />
      <Input label="Reference date (YYYY-MM-DD)" value={anchor} onChangeText={setAnchor} maxLength={10} />
      {period === "custom" && <><Input label="From date (YYYY-MM-DD)" value={from} onChangeText={setFrom} maxLength={10} /><Input label="To date (YYYY-MM-DD)" value={to} onChangeText={setTo} maxLength={10} /></>}
      {scope === "member" && <Select label="Member" value={member} onChange={setMember} options={[{ value: "", label: "Choose a member" }, ...(members.data?.items || []).map(item => ({ value: item.user_id, label: item.display_name || "Former member" }))]} />}
      {scope !== "settlements" && <Select label="Category filter" value={category} onChange={setCategory} options={[{ value: "", label: "All categories" }, ...(categories.data?.items || []).map(item => ({ value: item.id, label: item.name }))]} />}
    </Card>
    <ErrorMessage error={error || shownError || categories.error || (!valid ? "Enter a date as YYYY-MM-DD." : "")} />
    {!!result.error && !canFallback && <Button title="Retry report" secondary onPress={result.refresh} />}
    {canFallback && legacy.data && !data && <>
      <Card style={styles.balanceCard}>
        <Text style={styles.balanceLabel}>MONTHLY OVERVIEW</Text>
        <Text style={styles.balanceAmount}>{money(legacy.data.total_paise)}</Text>
        <Text style={styles.balanceMeta}>{legacy.data.count} {legacy.data.count === 1 ? "expense" : "expenses"} · {fallbackYear}-{fallbackMonth}</Text>
        <View style={styles.balanceDivider} />
        <Text style={styles.balanceMeta}>Monthly totals and category spending are available in this summary.</Text>
      </Card>
      <Card>
        <Text style={styles.heading}>Spending by category</Text>
        {legacy.data.by_category.length ? [...legacy.data.by_category].sort((a, b) => b.amount_paise - a.amount_paise).map((item) => {
          const name = categories.data?.items.find((categoryItem) => categoryItem.id === item.category_id)?.name || (item.category_id === "uncategorized" ? "Uncategorized" : item.category_id);
          const percentage = legacy.data!.total_paise ? item.amount_paise / legacy.data!.total_paise * 100 : 0;
          return <View key={item.category_id} style={{ gap: 6 }}>
            <View style={styles.row}><Text style={[styles.text, { flex: 1 }]}>{name}</Text><Text style={styles.heading}>{money(item.amount_paise)}</Text></View>
            <View style={styles.categoryTrack}><View style={[styles.categoryFill, { width: `${Math.min(100, percentage)}%` }]} /></View>
          </View>;
        }) : <Empty message="No expenses in this month." />}
      </Card>
      {!!legacy.data.member_totals?.length && <Card>
        <Text style={styles.heading}>Member activity</Text>
        {legacy.data.member_totals.map((item) => <View key={item.user_id} style={styles.activityRow}>
          <View style={styles.activityCopy}>
            <Text style={styles.text}>{members.data?.items.find((person) => person.user_id === item.user_id)?.display_name || "Former member"}</Text>
            <Text style={styles.activityMeta}>Paid {money(item.paid_paise)} · share {money(item.share_paise)}</Text>
            <Text style={styles.activityMeta}>{item.net_paise > 0 ? "Room owes member" : item.net_paise < 0 ? "Member owes room" : "Even this month"}</Text>
          </View>
          <Text style={styles.activityAmount}>{money(Math.abs(item.net_paise))}</Text>
        </View>)}
        <Text style={styles.activityMeta}>Monthly contribution activity only. See Balances for direct settlement amounts.</Text>
      </Card>}</>}
    {!root && <Empty message="Choose or create a household, or switch to your private personal report." />}
    {data && <>
      <Card style={styles.balanceCard}><Text style={styles.balanceLabel}>{scope === "personal" ? "PRIVATE PERSONAL SPENDING" : scope === "all_my" ? "MY SHARE + MY PERSONAL" : scope === "settlements" ? "CONFIRMED PAYMENT VOLUME" : "SELECTED SPENDING"}</Text><Text style={styles.balanceAmount}>{money(data.total_paise)}</Text><Text style={styles.balanceMeta}>{data.from} to {data.to} · {data.count} entries</Text><View style={styles.balanceDivider} /><Text style={styles.balanceMeta}>Previous period {money(data.previous_total_paise)}</Text></Card>
      <AnalyticsCharts report={data} members={members.data?.items || []} />
    {root && <Button title="Share CSV report" secondary onPress={async () => { try { const fromDate = data?.from || `${fallbackYear}-${fallbackMonth}-01`; const toDate = data?.to || anchor; const csv = await api<string>(`${root}/reports/export?${new URLSearchParams({ from: fromDate, to: toDate, scope, ...(category ? { category_id: category } : {}), ...(member ? { member_id: member } : {}) })}`); await Share.share({ title: `RoomMate Ledger ${fromDate}.csv`, message: csv }); } catch (reason) { setError((reason as Error).message); } }} />}
    </>}
  </Screen>;
}
