import { useState } from "react";
import { Text, View } from "react-native";
import { useRouter, useLocalSearchParams } from "expo-router";
import { useSession } from "../src/session";
import { useResource } from "../src/hooks";
import { money, today, type Category, type Page, type Report } from "../src/api";
import { Button, Card, Empty, ErrorMessage, Input, Screen, styles, colors } from "../src/ui";
import { RoomSwitch } from "../src/room-switch";

export default function CategoryReports() {
  const { room } = useSession();
  const router = useRouter();
  const params = useLocalSearchParams<{ scope?: string; anchor?: string }>();
  const [scope, setScope] = useState(params.scope === "personal" ? "personal" : "room");
  const [anchor, setAnchor] = useState(params.anchor || today(room?.timezone));
  const [year, month] = anchor.split("-");
  const root = scope === "personal" ? "/personal" : room ? `/rooms/${room.id}` : null;
  const report = useResource<Report>(root && /^\d{4}-\d{2}-\d{2}$/.test(anchor) ? `${root}/reports/monthly?year=${year}&month=${Number(month)}` : null);
  const categories = useResource<Page<Category>>(scope === "personal" ? "/personal/categories" : room ? `/rooms/${room.id}/categories` : null);
  const rows = [...(report.data?.by_category || [])].sort((a, b) => b.amount_paise - a.amount_paise);
  const maximum = Math.max(...rows.map(item => item.amount_paise), 1);
  return <Screen title="Category breakdown" subtitle={scope === "personal" ? "Your private spending by category." : "Shared household spending by category."} loading={report.loading} refresh={() => { report.refresh(); categories.refresh(); }}>
    <Button title="Back to reports" secondary onPress={() => router.back()} />
    <RoomSwitch />
    <View style={styles.chips}>
      <Button title="Room categories" secondary={scope !== "room"} onPress={() => setScope("room")} />
      <Button title="Personal categories" secondary={scope !== "personal"} onPress={() => setScope("personal")} />
    </View>
    <Input label="Month reference date (YYYY-MM-DD)" value={anchor} onChangeText={setAnchor} maxLength={10} />
    <ErrorMessage error={report.error || categories.error || (!/^\d{4}-\d{2}-\d{2}$/.test(anchor) ? "Enter a date as YYYY-MM-DD." : "")} />
    {!!report.data && <Card style={styles.balanceCard}>
      <Text style={styles.balanceLabel}>{scope === "personal" ? "PERSONAL SPENDING" : "ROOM SPENDING"} · {year}-{month}</Text>
      <Text style={styles.balanceAmount}>{money(report.data.total_paise)}</Text>
      <Text style={styles.balanceMeta}>{report.data.count} {report.data.count === 1 ? "expense" : "expenses"} in this month</Text>
    </Card>}
    <Card>
      <Text style={styles.heading}>Category totals</Text>
      {rows.length ? rows.map(item => {
        const name = categories.data?.items.find(category => category.id === item.category_id)?.name || (item.category_id === "uncategorized" ? "Uncategorized" : item.category_id);
        return <View key={item.category_id} style={{ gap: 6 }}>
          <View style={styles.row}><Text style={[styles.text, { flex: 1 }]}>{name}</Text><Text style={styles.heading}>{money(item.amount_paise)}</Text></View>
          <View style={styles.categoryTrack}><View style={[styles.categoryFill, { width: `${Math.min(100, item.amount_paise / maximum * 100)}%`, backgroundColor: colors.teal }]} /></View>
        </View>;
      }) : <Empty message="No category spending for this month." />}
    </Card>
  </Screen>;
}
