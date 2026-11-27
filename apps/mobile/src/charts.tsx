import { Text, View } from "react-native";
import Svg, { Circle, Line, Polyline } from "react-native-svg";
import { chartColors, linePoints, percentage } from "../../../packages/api-contract/charts";
import { money, type AnalyticsReport, type Member } from "./api";
import { Card, Empty, styles, colors } from "./ui";

function Bars({ rows }: { rows: { label: string; value: number; color?: string }[] }) {
  const maximum = Math.max(...rows.map(row => row.value), 1);
  return <View style={{ gap: 12 }}>{rows.map((row, index) => <View key={`${row.label}:${index}`} accessibilityLabel={`${row.label}: ${money(row.value)}`} style={{ gap: 5 }}>
    <View style={styles.row}><Text style={[styles.statLabel, { flex: 1 }]}>{row.label}</Text><Text style={styles.text}>{money(row.value)}</Text></View>
    <View style={[styles.categoryTrack, { height: 9 }]}><View style={{ width: `${Math.max(0, row.value) / maximum * 100}%`, height: 9, borderRadius: 8, backgroundColor: row.color || chartColors[index % chartColors.length] }} /></View>
  </View>)}</View>;
}

export function AnalyticsCharts({ report, members }: { report: AnalyticsReport; members: Member[] }) {
  const categories = report.by_category.filter(item => item.amount_paise > 0);
  const total = categories.reduce((sum, item) => sum + item.amount_paise, 0);
  const circumference = 2 * Math.PI * 64;
  let used = 0;
  const points = report.timeline.map(item => item.amount_paise);
  const person = (id: string) => members.find(member => member.user_id === id)?.display_name || "Former member";
  return <>
    <Card><Text style={styles.heading}>Spending by category</Text>
      {total ? <>
        <View style={{ alignItems: "center" }}><Svg width={190} height={190} viewBox="0 0 190 190" accessible accessibilityLabel={`Category spending chart, total ${money(total)}`}>
          <Circle cx="95" cy="95" r="64" stroke={colors.border} strokeWidth="26" fill="none" />
          {categories.map((item, index) => { const length = item.amount_paise / total * circumference; const offset = used; used += length; return <Circle key={item.category_id} cx="95" cy="95" r="64" fill="none" stroke={chartColors[index % chartColors.length]} strokeWidth="26" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} rotation={-90} origin="95,95" />; })}
        </Svg><Text style={[styles.amount, { marginTop: -111, marginBottom: 80, fontSize: 18 }]}>{money(total)}</Text></View>
        {categories.map((item, index) => <View key={item.category_id} style={styles.row}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: chartColors[index % chartColors.length] }} /><Text style={[styles.text, { flex: 1 }]}>{item.name} · {percentage(item.amount_paise, total)}</Text><Text style={styles.heading}>{money(item.amount_paise)}</Text></View>)}
      </> : <Empty message="No spending in the selected period or category." />}
    </Card>
    <Card><Text style={styles.heading}>Spending trend</Text><Text style={styles.subtitle}>Peak {money(Math.max(...points, 0))} · {report.from} to {report.to}</Text>
      {report.total_paise ? <Svg width="100%" height={155} viewBox="0 0 300 155" accessible accessibilityLabel="Spending trend; exact values listed below">
        {[25, 80, 140].map(y => <Line key={y} x1="12" x2="288" y1={y} y2={y} stroke={colors.border} strokeDasharray="4 4" />)}
        <Polyline points={linePoints(points)} fill="none" stroke={colors.teal} strokeWidth="3" strokeLinejoin="round" />
      </Svg> : <Empty message="The spending timeline is empty." />}
      <View style={styles.row}><Text style={styles.statLabel}>{report.timeline[0]?.date}</Text><Text style={styles.statLabel}>{report.timeline.at(-1)?.date}</Text></View>
      {report.timeline.filter(item => item.amount_paise > 0).map(item => <View key={item.date} style={styles.row}><Text style={styles.statLabel}>{item.date}</Text><Text style={styles.text}>{money(item.amount_paise)}</Text></View>)}
    </Card>
    {report.member_totals.length > 0 && <Card><Text style={styles.heading}>Member contributions</Text><Text style={styles.subtitle}>Activity within the selected period</Text>
      <Bars rows={report.member_totals.flatMap(member => [
        { label: `${person(member.user_id)} · paid`, value: member.paid_paise, color: chartColors[0] },
        { label: `${person(member.user_id)} · share`, value: member.share_paise, color: chartColors[1] },
        { label: `${person(member.user_id)} · received`, value: member.settlements_received_paise, color: chartColors[2] },
      ])} />
    </Card>}
    <Card><Text style={styles.heading}>Spending and payment activity</Text><Text style={styles.subtitle}>Composition of expense and payment activity, not a spending total. Payments use the selected period and are not category allocated.</Text>
      <View style={{ flexDirection: "row", height: 18, borderRadius: 9, overflow: "hidden", backgroundColor: colors.border }}>
        {[report.shared_paise, report.personal_paise, report.settlements.completed_paise, report.settlements.pending_paise].map((amount, index) => <View key={index} style={{ flex: amount, backgroundColor: chartColors[index] }} />)}
      </View>
      <Bars rows={[
        { label: report.scope === "all_my" || report.scope === "member" ? "Assigned shared expense shares" : "Room expense total", value: report.shared_paise },
        { label: "My personal spending", value: report.personal_paise },
        { label: "Confirmed payments in period", value: report.settlements.completed_paise },
        { label: "Pending payment records in period", value: report.settlements.pending_paise },
      ]} />
    </Card>
    {report.scope !== "personal" && <Card><Text style={styles.heading}>Settlement overview</Text><Text style={styles.subtitle}>Current payable / receivable is all time. Payments below use the selected period.</Text>
      <Bars rows={[
        { label: "My current payable", value: report.current_position.payable_paise },
        { label: "My current receivable", value: report.current_position.receivable_paise },
        { label: "Confirmed in period", value: report.settlements.completed_paise },
        { label: "Pending in period", value: report.settlements.pending_paise },
      ]} />
    </Card>}
    <Card><Text style={styles.heading}>Category comparison</Text><Text style={styles.subtitle}>Previous period: {report.previous_from} to {report.previous_to}</Text>
      <Bars rows={report.by_category.flatMap(item => [
        { label: `${item.name} · selected`, value: item.amount_paise, color: chartColors[0] },
        { label: `${item.name} · previous`, value: item.previous_paise, color: chartColors[3] },
      ])} />
    </Card>
  </>;
}
