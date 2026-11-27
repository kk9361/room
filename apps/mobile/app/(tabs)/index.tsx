import { useRef, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { ArrowLeftRight, Bell, ChevronRight, Plus, ReceiptText } from "lucide-react-native";
import { useSession } from "../../src/session";
import { useResource } from "../../src/hooks";
import {
  type Report,
  type Balance,
  type Announcement,
  type Category,
  type Expense,
  type Page,
  money,
  today,
  post,
  type Room,
  type PaymentRequest,
} from "../../src/api";
import {
  Screen,
  Card,
  Button,
  Input,
  ErrorMessage,
  Empty,
  colors,
  styles,
} from "../../src/ui";
import { RoomSwitch } from "../../src/room-switch";
import { Outstanding, type BalanceSnapshot } from "../../src/outstanding";

export default function Home() {
  const session = useSession();
  const { user, room } = session;
  const router = useRouter();
  const [roomName, setRoomName] = useState("");
  const [invitationToken, setInvitationToken] = useState("");
  const [setupError, setSetupError] = useState("");
  const [setupBusy, setSetupBusy] = useState(false);
  const dashboardTapAt = useRef(0);
  const handleDashboardDoubleTap = () => {
    const now = Date.now();
    if (now - dashboardTapAt.current < 450) {
      dashboardTapAt.current = 0;
      router.push("/expense");
    } else {
      dashboardTapAt.current = now;
    }
  };
  const [year, month] = today(room?.timezone).split("-");
  const report = useResource<Report>(
    room
      ? `/rooms/${room.id}/reports/monthly?year=${year}&month=${month}`
      : null,
  );
  const balances = useResource<BalanceSnapshot>(
    room ? `/rooms/${room.id}/balances` : null,
  );
  const announcements = useResource<Page<Announcement>>(
    room ? `/rooms/${room.id}/announcements` : null,
  );
  const categories = useResource<Page<Category>>(
    room ? `/rooms/${room.id}/categories` : null,
  );
  const recentExpenses = useResource<Page<Expense>>(
    room ? `/rooms/${room.id}/expenses?page_size=5` : null,
  );
  const my = balances.data?.items?.find((item) => item.user_id === user?.id);
  const privateReport = useResource<Report>(`/personal/reports/monthly?year=${year}&month=${month}`);
  const privateCategories = useResource<Page<Category>>("/personal/categories");
  const requests = useResource<Page<PaymentRequest>>(room ? `/rooms/${room.id}/payment-requests?page_size=100` : null);
  const incomingRequests = requests.data?.items.filter(item => item.payer_id === user?.id && ["requested", "accepted", "partially_paid"].includes(item.status)) || [];
  const net = my?.net_paise || 0;
  const balanceLabel =
    net > 0 ? "You are owed" : net < 0 ? "You owe" : "You are settled up";

  return (
    <Screen
      title={`Hi, ${user?.display_name?.split(" ")[0] || "there"}`}
      subtitle="Your household, at a glance."
      loading={report.loading}
      refresh={() => {
        report.refresh();
        balances.refresh();
        announcements.refresh();
        categories.refresh();
        recentExpenses.refresh();
        privateReport.refresh();
        privateCategories.refresh();
        requests.refresh();
      }}
    >
      <RoomSwitch />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Open activity and payment notifications"
        onPress={() => router.push("/activity")}
        style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, alignSelf: "flex-start", minHeight: 44, paddingHorizontal: 13, borderRadius: 14, backgroundColor: colors.tealSoft, opacity: pressed ? 0.82 : 1 }]}
      >
        <Bell size={17} color={colors.tealDark} />
        <Text style={[styles.text, { color: colors.tealDark, fontWeight: "700" }]}>Activity & notifications</Text>
        {!!session.unreadAnnouncementCount && <Text style={[styles.sectionMeta, { color: colors.danger }]}>{session.unreadAnnouncementCount} new</Text>}
        <ChevronRight size={16} color={colors.tealDark} />
      </Pressable>
      {!!room && <Button title="Room chat" secondary icon={<Text>💬</Text>} onPress={() => router.push("/chat")} />}
      <ErrorMessage
        error={report.error || balances.error || announcements.error || categories.error || recentExpenses.error}
      />
      {room ? (
        <>
          <View style={styles.balanceCard}>
            <Pressable accessibilityRole="button" accessibilityLabel="Double tap to add an expense" accessibilityHint="Tap twice quickly to open the shared expense form." onPress={handleDashboardDoubleTap}>
              <Text style={styles.balanceLabel}>SHARED THIS MONTH · DOUBLE-TAP TO ADD</Text>
              <Text adjustsFontSizeToFit numberOfLines={1} style={styles.balanceAmount}>
                {money(report.data?.total_paise || 0)}
              </Text>
            </Pressable>
            <View style={styles.balanceDivider} />
            <Pressable accessibilityRole="button" accessibilityLabel="View my member-wise outstanding" onPress={() => router.push({ pathname: "/roommate-balances", params: { mode: net < 0 ? "payable" : "receivable" } })} style={styles.balanceRow}>
              <Text style={styles.balanceLabel}>{balanceLabel}</Text>
              <Text
                adjustsFontSizeToFit
                numberOfLines={1}
                style={[
                  styles.balanceMetaStrong,
                  net < 0 && { color: colors.warningOnDark },
                ]}
              >
                {money(Math.abs(net))}
              </Text>
            </Pressable>
          </View>

          {balances.data && user && <Outstanding data={balances.data} members={room.members} userId={user.id} />}
          <Card>
            <Text style={styles.heading}>My private spending this month</Text>
            <Text style={styles.amount}>{money(privateReport.data?.total_paise || 0)}</Text>
            <Text style={styles.statLabel}>Private expenses stay separate from household settlements.</Text>
            {privateReport.data?.by_category.map(item => <View key={item.category_id} style={styles.row}><Text style={styles.text}>{privateCategories.data?.items.find(category => category.id === item.category_id)?.name || "Uncategorized"}</Text><Text style={styles.heading}>{money(item.amount_paise)}</Text></View>)}
            <Button title="My personal expenses" secondary onPress={() => router.push("/personal")} />
          </Card>
          {!!incomingRequests.length && <Card><Text style={styles.heading}>Payment requests · {incomingRequests.length}</Text>{incomingRequests.slice(0, 3).map(item => <View key={item.id} style={styles.line}><Text style={styles.text}>{room.members.find(member => member.user_id === item.requester_id)?.display_name || "Roommate"} requested {money(item.remaining_paise)}</Text><Text style={styles.subtitle}>{item.message}</Text></View>)}<Button title="Review payment requests" onPress={() => router.push({ pathname: "/incoming-requests", params: { roomId: room.id } })} /></Card>}

          <View style={styles.grid}>
            {[
              ["You paid", my?.paid_paise || 0],
              ["Your share", my?.share_paise || 0],
            ].map(([label, value]) => (
              <View key={label as string} style={styles.stat}>
                <Text style={styles.statLabel}>{label as string}</Text>
                <Text
                  adjustsFontSizeToFit
                  numberOfLines={1}
                  style={styles.statAmount}
                >
                  {money(value as number)}
                </Text>
                <Text style={styles.statLabel}>All time</Text>
              </View>
            ))}
          </View>

          <View style={styles.actionRow}>
            <Button
              fullWidth
              style={styles.actionButton}
              icon={<Plus size={18} color={colors.surface} strokeWidth={2.5} />}
              title="Add expense"
              disabled={room.status === "archived"}
              onPress={() => router.push("/expense")}
            />
            <Button
              fullWidth
              secondary
              style={styles.actionButton}
              icon={<ArrowLeftRight size={17} color={colors.tealDark} />}
              title="Settle up"
              onPress={() => router.push("/(tabs)/settle")}
            />
          </View>

          <Card>
            <View style={styles.sectionHeadingRow}>
              <View>
                <Text style={styles.heading}>Monthly categories</Text>
                <Text style={styles.sectionMeta}>A breakdown of shared spending</Text>
              </View>
              <Text style={styles.sectionMeta}>{report.data?.count || 0} expenses</Text>
            </View>
            {report.data?.by_category.length ? (
              <View style={styles.categoryGrid}>
                {[...report.data.by_category]
                  .sort((a, b) => b.amount_paise - a.amount_paise)
                  .slice(0, 4)
                  .map((item, index) => {
                    const name = categories.data?.items.find((category) => category.id === item.category_id)?.name || "Uncategorized";
                    const maximum = Math.max(...report.data!.by_category.map((category) => category.amount_paise), 1);
                    return (
                      <View key={item.category_id || "uncategorized"} style={styles.categoryCard}>
                        <Text numberOfLines={1} style={styles.statLabel}>{name}</Text>
                        <Text adjustsFontSizeToFit numberOfLines={1} style={styles.categoryAmount}>{money(item.amount_paise)}</Text>
                        <View style={styles.categoryTrack}>
                          <View style={[styles.categoryFill, index === 1 && styles.categoryFillAlt, { width: `${Math.max(6, Math.round((item.amount_paise / maximum) * 100))}%` }]} />
                        </View>
                      </View>
                    );
                  })}
              </View>
            ) : (
              <Empty message="Your category breakdown will appear after shared expenses are recorded." />
            )}
          </Card>

          <Card>
            <View style={styles.sectionHeadingRow}>
              <View>
                <Text style={styles.heading}>Recent activity</Text>
                <Text style={styles.sectionMeta}>The latest shared expenses</Text>
              </View>
              <Button
                title="All expenses"
                secondary
                icon={<ReceiptText size={15} color={colors.tealDark} />}
                onPress={() => router.push("/(tabs)/expenses")}
              />
            </View>
            {recentExpenses.data?.items.length ? (
              recentExpenses.data.items.slice(0, 5).map((expense) => {
                const payer = room.members.find((member) => member.user_id === expense.paid_by)?.display_name || "Roommate";
                const category = categories.data?.items.find((item) => item.id === expense.category_id)?.name || "Uncategorized";
                return (
                  <Pressable accessibilityRole="button" accessibilityLabel={`View ${expense.description}`} key={expense.id} onPress={() => router.push({ pathname: "/expense-detail", params: { expenseId: expense.id, roomId: room.id } })} style={styles.activityRow}>
                    <View style={styles.activityIcon}>
                      <ReceiptText size={17} color={colors.tealDark} />
                    </View>
                    <View style={styles.activityCopy}>
                      <Text numberOfLines={1} style={styles.heading}>{expense.description}</Text>
                      <Text numberOfLines={1} style={styles.activityMeta}>{payer} · {category} · {new Date(`${expense.expense_date}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</Text>
                    </View>
                    <Text adjustsFontSizeToFit numberOfLines={1} style={styles.activityAmount}>{money(expense.total_paise)}</Text>
                  </Pressable>
                );
              })
            ) : (
              <Empty message="Shared expenses will appear here once your household adds one." />
            )}
          </Card>

          <Card>
            <View style={styles.sectionHeadingRow}>
              <Text style={styles.heading}>Room updates</Text>
              {!!announcements.data?.total && (
                <Text style={styles.sectionMeta}>
                  {announcements.data.total} total
                </Text>
              )}
            </View>
            {announcements.data?.items.length ? (
              announcements.data.items.slice(0, 4).map((announcement) => (
                <View key={announcement.id} style={styles.line}>
                  <Text style={styles.heading}>{announcement.title}</Text>
                  <Text numberOfLines={3} style={styles.subtitle}>
                    {announcement.body}
                  </Text>
                </View>
              ))
            ) : (
              <Empty message="New announcements from your roommates will appear here." />
            )}
          </Card>
        </>
      ) : (
        <Card>
          <Text style={styles.heading}>Start your household</Text>
          <Text style={styles.subtitle}>Create a room for your home, or join your roommates with the invitation token they shared with you.</Text>
          <ErrorMessage error={setupError} />
          <Input label="Household name" value={roomName} onChangeText={setRoomName} autoCapitalize="words" returnKeyType="done" />
          <Button
            title={setupBusy ? "Creating…" : "Create household"}
            disabled={setupBusy || !roomName.trim()}
            onPress={async () => {
              setSetupBusy(true);
              setSetupError("");
              try {
                const created = await post<Room>("/rooms", { name: roomName.trim() });
                await session.refresh();
                session.setRoomId(created.id);
                setRoomName("");
              } catch (e) {
                setSetupError((e as Error).message);
              } finally {
                setSetupBusy(false);
              }
            }}
          />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 2 }}>
            <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
            <Text style={styles.sectionMeta}>OR JOIN AN EXISTING ROOM</Text>
            <View style={{ flex: 1, height: 1, backgroundColor: colors.border }} />
          </View>
          <Input label="Invitation token" value={invitationToken} onChangeText={setInvitationToken} autoCapitalize="none" autoCorrect={false} />
          <Button
            secondary
            title="Join household"
            disabled={setupBusy || !invitationToken.trim()}
            onPress={async () => {
              setSetupBusy(true);
              setSetupError("");
              try {
                const joined = await post<Room>("/invitations/accept", { token: invitationToken.trim() });
                await session.refresh();
                session.setRoomId(joined.id);
                setInvitationToken("");
              } catch (e) {
                setSetupError((e as Error).message);
              } finally {
                setSetupBusy(false);
              }
            }}
          />
        </Card>
      )}
    </Screen>
  );
}
