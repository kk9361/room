import { useCallback, useEffect, useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View, type ScrollViewInstance } from "react-native";
import { useRouter } from "expo-router";
import { ApiError, api, post } from "../src/api";
import { useSession } from "../src/session";
import { Screen, Card, Button, ErrorMessage, Avatar, colors, styles } from "../src/ui";
import { RoomSwitch } from "../src/room-switch";

export { RouteError as ErrorBoundary } from "../src/route-error";

type ChatMessage = { id: string; sender_user_id: string; sender_name: string; text: string; created_at: string };
type ChatPage = { items: ChatMessage[]; total: number };

export default function RoomChat() {
  const { user, room } = useSession();
  const router = useRouter();
  const [items, setItems] = useState<ChatMessage[]>([]);
  const messageList = useRef<ScrollViewInstance | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [serverMissing, setServerMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    if (!room || serverMissing) return;
    try {
      const data = await api<ChatPage>(`/rooms/${room.id}/chat?page_size=100`);
      setItems(data.items);
      setError("");
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 404) {
        setServerMissing(true);
        setError("");
      } else setError((reason as Error).message);
    }
  }, [room?.id, serverMissing]);
  useEffect(() => {
    if (serverMissing) return;
    void load();
    const timer = setInterval(() => void load(), 5000);
    return () => clearInterval(timer);
  }, [load, serverMissing]);
  useEffect(() => {
    const timer = setTimeout(() => messageList.current?.scrollToEnd({ animated: true }), 50);
    return () => clearTimeout(timer);
  }, [items.length]);
  async function send() {
    const message = text.trim();
    if (!room || !message || busy) return;
    setBusy(true); setError("");
    try {
      await post(`/rooms/${room.id}/chat`, { text: message });
      setText("");
      await load();
    } catch (reason) {
      if (reason instanceof ApiError && reason.status === 404) setServerMissing(true);
      else setError((reason as Error).message);
    }
    finally { setBusy(false); }
  }
  return <Screen title="Room chat" subtitle={room ? `A shared conversation for ${room.name}.` : "Choose a household to start chatting."} refresh={() => void load()}>
    <Button title="Back" secondary onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)")} />
    <RoomSwitch />
    <ErrorMessage error={error} />
    {!room ? <Card><Text style={styles.subtitle}>Create or join a household before starting a room chat.</Text></Card> : serverMissing ? <Card>
      <Text style={styles.heading}>Room chat needs a server update</Text>
      <Text style={styles.subtitle}>This app’s backend does not expose the room chat service yet. Messages will be enabled after the FastAPI update is deployed; nothing typed here is sent or saved.</Text>
      <Button title="Retry chat" secondary onPress={() => { setError(""); setServerMissing(false); }} />
    </Card> : <>
      <Card>
        {items.length ? <ScrollView ref={messageList} nestedScrollEnabled style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10, paddingVertical: 4 }}>
          {items.map((item) => {
          const own = item.sender_user_id === user?.id;
          return <View key={item.id} style={[styles.activityRow, { alignItems: "flex-start", borderBottomWidth: 0, gap: 10 }]}>
            {!own && <Avatar name={item.sender_name} source={room.members.find(member => member.user_id === item.sender_user_id)?.avatar_data} size={34} />}
            <View style={{ flex: 1, gap: 4, alignItems: own ? "flex-end" : "flex-start" }}>
              <Text style={styles.statLabel}>{own ? "You" : item.sender_name} · {new Date(item.created_at).toLocaleString("en-IN", { dateStyle: "short", timeStyle: "short" })}</Text>
              <View style={{ maxWidth: "88%", backgroundColor: own ? "#dcf8c6" : "#ffffff", paddingHorizontal: 13, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: colors.border }}>
                <Text selectable style={styles.text}>{item.text}</Text>
              </View>
            </View>
            {own && <Avatar name={user?.display_name || "You"} source={user?.avatar_data || room.members.find(member => member.user_id === user?.id)?.avatar_data} size={34} />}
          </View>;
          })}
        </ScrollView> : <Text style={styles.subtitle}>No messages yet. Start the conversation with your roommates.</Text>}
      </Card>
      <Card>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <TextInput accessibilityLabel="Write a room message" placeholder="Message your roommates…" placeholderTextColor={colors.muted} value={text} onChangeText={setText} multiline maxLength={2000} style={[styles.input, { minHeight: 88, textAlignVertical: "top" }]} />
          <Text style={styles.statLabel}>{text.length}/2000</Text>
          <Button title={busy ? "Sending…" : "Send message"} disabled={!text.trim() || busy} onPress={() => void send()} />
        </KeyboardAvoidingView>
      </Card>
      <Text style={styles.statLabel}>Messages refresh automatically. Roommates with notifications enabled receive new message alerts.</Text>
    </>}
  </Screen>;
}
