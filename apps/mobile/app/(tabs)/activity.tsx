import { Text, View, Pressable } from "react-native";
import { useState } from "react";
import { useRouter } from "expo-router";
import { useSession } from "../../src/session";
import { useResource } from "../../src/hooks";
import { type ActivityEvent, type Page, type AppNotification, post } from "../../src/api";
import { Button, Card, Empty, ErrorMessage, Screen, styles } from "../../src/ui";
import { RoomSwitch } from "../../src/room-switch";
export default function Activity() {
  const { room, setRoomId } = useSession(); const router = useRouter(); const [page, setPage] = useState(1), [error, setError] = useState("");
  const events = useResource<Page<ActivityEvent>>(room ? `/rooms/${room.id}/activity?page=${page}` : null);
  const notifications = useResource<Page<AppNotification>>(room ? `/notifications?room_id=${room.id}` : null);
  return <Screen title="Activity centre" subtitle="Household events and your private activity." loading={events.loading} refresh={() => { events.refresh(); notifications.refresh(); }}>
    <Button title="Back" secondary onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)")} /><RoomSwitch /><ErrorMessage error={error || events.error || notifications.error} />
    <Card><Text style={styles.heading}>Payment notifications</Text>{notifications.data?.items.length ? notifications.data.items.map(item => <Pressable accessibilityRole="button" key={item.id} style={styles.line} onPress={async () => { try { await post(`/notifications/${item.id}/read`, {}); notifications.refresh();
      setRoomId(item.room_id);
      if (item.resource_type === "chat_message") router.push("/chat");
      else if (item.resource_type === "announcement") router.push("/activity");
      else if (item.resource_type === "payment_request") router.push({ pathname: "/request-details", params: { roomId: item.room_id, requestId: item.resource_id } });
      else if (item.resource_type === "payment_attempt") router.push({ pathname: "/payment-verification", params: { roomId: item.room_id, attemptId: item.resource_id } });
      else router.push({ pathname: "/payment-verification", params: { roomId: item.room_id, settlementId: item.resource_id } }); } catch (reason) { setError((reason as Error).message); } }}><Text style={styles.text}>{item.read ? "" : "● "}{item.message}</Text><Text style={styles.statLabel}>{new Date(item.created_at).toLocaleString("en-IN")}</Text></Pressable>) : <Empty message="No payment notifications yet." />}</Card>
    <Card><Text style={styles.heading}>Recent events</Text>{events.data?.items.map(item => <Pressable accessibilityRole="button" key={item.id} style={styles.line} onPress={() => {
      if (item.target === "expense") router.push({ pathname: "/expense-detail", params: { expenseId: item.resource_id, roomId: room!.id } });
      else if (item.target === "personal") router.push({ pathname: "/personal-detail", params: { expenseId: item.resource_id } });
      else if (item.target === "payments") router.push("/payments");
      else router.push("/(tabs)/profile");
    }}><Text style={styles.heading}>{item.action.replaceAll(".", " ").replaceAll("_", " ")}</Text><Text style={styles.statLabel}>{new Date(item.created_at).toLocaleString("en-IN")} ›</Text></Pressable>)}{!events.data?.items.length && <Empty message="Household activity will appear here." />}</Card>
    <View style={styles.row}><Button title="Previous" secondary disabled={page === 1} onPress={() => setPage(page - 1)} /><Text style={styles.statLabel}>Page {page}</Text><Button title="Next" secondary disabled={page * 20 >= (events.data?.total || 0)} onPress={() => setPage(page + 1)} /></View>
  </Screen>;
}
