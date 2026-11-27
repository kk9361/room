import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { type Balance, type Member, type Transfer, money } from "./api";
import { allocateMemberBalances } from "./balance-allocation";
import { Avatar, Button, Card, Empty, styles, colors } from "./ui";

export type BalanceSnapshot = { items?: Balance[]; debts?: Transfer[]; available_debts?: Transfer[] };
export function Outstanding({ data, members, userId, mode: _mode = "both", showViewAll = true }: { data: BalanceSnapshot; members: Member[]; userId: string; mode?: string; showViewAll?: boolean }) {
  const router = useRouter();
  const openAll = () => router.push({ pathname: "/roommate-balances", params: { mode: "both" } });
  const debts = Array.isArray(data?.debts) ? data.debts : allocateMemberBalances(data?.items || []);
  const self = members.find(member => member.user_id === userId);
  const selfBalance = data.items?.find(item => item.user_id === userId)?.net_paise || 0;
  const known = new Map(members.map(member => [member.user_id, member]));
  // Include historical/inactive members present in the ledger response as well
  // as current room members, so no balance disappears from this overview.
  for (const balance of data.items || []) {
    if (!known.has(balance.user_id)) known.set(balance.user_id, { user_id: balance.user_id, role: "room_member", status: "removed", display_name: "Former member" });
  }
  const roster = [...known.values()].sort((a, b) => a.user_id === userId ? -1 : b.user_id === userId ? 1 : (a.display_name || a.username || "").localeCompare(b.display_name || b.username || ""));
  const payable = debts.filter(item => item.from_user_id === userId).reduce((sum, item) => sum + item.amount_paise, 0);
  const receivable = debts.filter(item => item.to_user_id === userId).reduce((sum, item) => sum + item.amount_paise, 0);

  return <Card>
    {showViewAll ? <Pressable accessibilityRole="button" accessibilityLabel="Open roommate balances" onPress={openAll} style={styles.sectionHeadingRow}><View style={{ flex: 1 }}><Text style={styles.heading}>Roommate balances</Text><Text style={styles.sectionMeta}>Every member · what you owe and what they owe you</Text></View><Text style={[styles.text, { color: colors.tealDark, fontWeight: "700" }]}>View all</Text></Pressable> : <Text style={styles.heading}>Member-wise settlement</Text>}
    <View style={{ gap: 4 }}><View style={styles.row}><Text style={[styles.heading, { flex: 1 }]}>You need to pay</Text><Text style={[styles.amount, { color: colors.warning }]}>{money(payable)}</Text></View><Text style={styles.statLabel}>Orange amounts are payable by you.</Text></View>
    <View style={{ gap: 4 }}><View style={styles.row}><Text style={[styles.heading, { flex: 1 }]}>Others owe you</Text><Text style={[styles.amount, { color: colors.danger }]}>{money(receivable)}</Text></View><Text style={styles.statLabel}>Red amounts are receivable by you.</Text></View>
    {roster.map(member => {
      const name = member.display_name || member.username || "Former member";
      const isSelf = member.user_id === userId;
      const toMember = debts.filter(item => item.from_user_id === userId && item.to_user_id === member.user_id).reduce((sum, item) => sum + item.amount_paise, 0);
      const fromMember = debts.filter(item => item.from_user_id === member.user_id && item.to_user_id === userId).reduce((sum, item) => sum + item.amount_paise, 0);
      const memberBalance = data.items?.find(item => item.user_id === member.user_id)?.net_paise;
      return <Pressable key={member.user_id} accessibilityRole="button" accessibilityLabel={isSelf ? "Your household balance" : `View ${name} settlement details`} onPress={() => !isSelf && router.push({ pathname: "/member-statement", params: { memberId: member.user_id } })} style={[styles.line, { paddingVertical: 12 }]}>
        <View style={{ gap: 8 }}>
          <View style={styles.row}><Avatar name={isSelf ? `${name} (you)` : name} source={member.avatar_data} size={38} /><Text style={[styles.heading, { flex: 1 }]}>{isSelf ? `${name} (you)` : name}</Text>{member.status !== "active" && <Text style={styles.statLabel}>Former</Text>}</View>
          {isSelf ? <Text style={styles.statLabel}>Your net room position: <Text style={{ fontWeight: "700", color: memberBalance && memberBalance < 0 ? colors.warning : memberBalance && memberBalance > 0 ? colors.danger : colors.muted }}>{memberBalance === undefined || memberBalance === 0 ? "Settled · ₹0.00" : `${memberBalance < 0 ? "Payable " : "Receivable "}${money(Math.abs(memberBalance))}`}</Text></Text> : <View style={{ gap: 4, paddingLeft: 48 }}>
            <Text style={[styles.activityMeta, { color: colors.warning }]}>You owe this member: <Text style={{ fontWeight: "800" }}>{money(toMember)}</Text></Text>
            <Text style={[styles.activityMeta, { color: colors.danger }]}>This member owes you: <Text style={{ fontWeight: "800" }}>{money(fromMember)}</Text></Text>
            {toMember === 0 && fromMember === 0 && <Text style={styles.statLabel}>Settled · no amount due</Text>}
          </View>}
        </View>
      </Pressable>;
    })}
    {roster.length === 0 && <Empty message="Member balances are unavailable until household data loads." />}
    <Text style={styles.statLabel}>Only confirmed, member-matched settlements reduce these amounts. Pending payments do not.</Text>
    <Button title="Open Payment Center" secondary onPress={() => router.push({ pathname: "/payments", params: { initialTab: "to-pay" } })} />
  </Card>;
}
