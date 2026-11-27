import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { Alert } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as Notifications from "expo-notifications";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { floatingQuickAdd } from "./quick-add";
import {
  api,
  post,
  restore,
  signIn,
  signOut,
  onUnauthorized,
  type User,
  type Room,
  type Member,
  type Page,
  type Announcement,
  type AppNotification,
} from "./api";
type Session = {
  user: User | null;
  setUser: (u: User | null) => void;
  rooms: Room[];
  room?: Room;
  setRoomId: (id: string) => void;
  loading: boolean;
  error: string;
  unreadAnnouncementCount: number;
  unreadAnnouncementIds: string[];
  markAnnouncementRead: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
  login: (id: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
};
const Context = createContext<Session | null>(null);
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});
export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null),
    [rooms, setRooms] = useState<Room[]>([]),
    [roomId, setRoomId] = useState("");
  const [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [unreadAnnouncementCount, setUnreadAnnouncementCount] = useState(0);
  const [unreadAnnouncementIds, setUnreadAnnouncementIds] = useState<string[]>([]);
  const seenAnnouncementIds = useRef(new Map<string, Set<string>>()),
    showingAnnouncement = useRef(false);
  const seenPaymentNotifications = useRef(new Set<string>());
  const pushToken = useRef<string | null>(null);
  const identity = useRef<string | null>(null);
  identity.current = user?.id || null;
  const activeRoom = rooms.find((room) => room.id === roomId);
  const markAnnouncementRead = useCallback(async (id: string) => {
    if (!activeRoom) return;
    const result = await post<{ marked_read: number }>(
      `/rooms/${activeRoom.id}/announcements/read`,
      { announcement_ids: [id] },
    );
    setUnreadAnnouncementIds((ids) => ids.filter((item) => item !== id));
    setUnreadAnnouncementCount((count) => Math.max(0, count - result.marked_read));
  }, [user?.id, activeRoom?.id]);
  const refresh = useCallback(async () => {
    if (!user || user.must_change_password) return;
    setError("");
    const data = await api<Page<Room>>("/rooms?page_size=100");
    if (identity.current !== user.id) return;
    // Older hosted API builds return room membership IDs without display
    // names. Load the authoritative member records so balances and selectors
    // show actual names instead of incorrectly labelling everyone "Former member".
    const enriched = await Promise.all(data.items.map(async room => {
      try {
        const roster = await api<{ items: Member[] }>(`/rooms/${room.id}/members`);
        const names = new Map(roster.items.map(member => [member.user_id, member]));
        return { ...room, members: room.members.map(member => ({ ...member, ...names.get(member.user_id) })) };
      } catch {
        return room;
      }
    }));
    if (identity.current !== user.id) return;
    setRooms(enriched);
    setRoomId((id) =>
      enriched.some((r) => r.id === id) ? id : enriched[0]?.id || "",
    );
  }, [user]);
  useEffect(() => {
    onUnauthorized(() => {
      setUser(null);
      setRooms([]);
      setRoomId("");
    });
    (async () => {
      try {
        if (await restore()) setUser(await api<User>("/auth/me"));
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);
  useEffect(() => {
    if (!user || user.must_change_password) return;
    let live = true;
    const register = async () => {
      try {
        await Notifications.setNotificationChannelAsync("room-updates", {
          name: "Room updates",
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250, 150, 250],
          lightColor: "#7542b5",
        });
        let permission = await Notifications.getPermissionsAsync();
        if (permission.status !== "granted" && permission.canAskAgain) {
          permission = await Notifications.requestPermissionsAsync();
        }
        if (!live || permission.status !== "granted") return;
        const projectId = Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId;
        const result = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
        if (!live) return;
        pushToken.current = result.data;
        await post("/notifications/push-token", { expo_push_token: result.data });
      } catch {
        // Permission or push provider trouble must never prevent access to the ledger.
      }
    };
    void register();
    return () => { live = false; };
  }, [user?.id, user?.must_change_password]);
  useEffect(() => {
    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as { roomId?: string; resourceType?: string; resourceId?: string };
      if (data.roomId) setRoomId(data.roomId);
      if (data.resourceType === "chat_message") router.push("/chat");
      else if (data.resourceType === "announcement") router.push("/activity");
      else if (data.resourceType === "payment_request") router.push(data.roomId ? { pathname: "/request-details", params: { roomId: data.roomId, requestId: data.resourceId } } : "/incoming-requests");
      else if (data.resourceType === "payment_attempt") router.push({ pathname: "/payment-verification", params: { roomId: data.roomId, attemptId: data.resourceId } });
      else if (data.roomId) router.push("/activity");
    });
    return () => subscription.remove();
  }, [router]);
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, [refresh]);
  useEffect(() => {
    if (!user || user.must_change_password || !activeRoom) return;
    let live = true, pending = false;
    const poll = async () => {
      if (pending) return;
      pending = true;
      try {
        const data = await api<Page<AppNotification>>(`/notifications?room_id=${activeRoom.id}&unread=true`);
        if (!live || showingAnnouncement.current) return;
        const next = data.items.find(item => !seenPaymentNotifications.current.has(item.id));
        if (next) {
          seenPaymentNotifications.current.add(next.id); showingAnnouncement.current = true;
          Alert.alert("Payment update", next.message, [
            { text: "Later", style: "cancel", onPress: () => { showingAnnouncement.current = false; } },
            { text: next.resource_type === "payment_request" ? "View request" : next.resource_type === "chat_message" ? "Open chat" : next.resource_type === "announcement" ? "View activity" : "View payment", onPress: () => {
              showingAnnouncement.current = false;
              if (!live) return;
              void post(`/notifications/${next.id}/read`, {}).catch(error => setError(error.message));
              if (next.resource_type === "payment_request") router.push({ pathname: "/request-details", params: { roomId: next.room_id, requestId: next.resource_id } });
              else if (next.resource_type === "chat_message") router.push("/chat");
              else if (next.resource_type === "announcement") router.push("/activity");
              else if (next.resource_type === "payment_attempt") router.push({ pathname: "/payment-verification", params: { roomId: next.room_id, attemptId: next.resource_id } });
              else if (next.resource_type === "settlement") router.push({ pathname: "/payment-verification", params: { roomId: next.room_id, settlementId: next.resource_id } });
              else router.push("/incoming-requests");
            } },
          ], { cancelable: true, onDismiss: () => { showingAnnouncement.current = false; } });
        }
      } catch { /* Retry on the next poll; never block the ledger. */ }
      finally { pending = false; }
    };
    void poll(); const timer = setInterval(() => void poll(), 10000);
    return () => { live = false; clearInterval(timer); };
  }, [user?.id, user?.must_change_password, activeRoom?.id]);
  useEffect(() => {
    setUnreadAnnouncementCount(0);
    setUnreadAnnouncementIds([]);
    if (!user || user.must_change_password || !activeRoom) {
      return;
    }
    let live = true;
    let pending = false;
    const room = activeRoom;
    const notificationKey = `${user.id}:${room.id}`;
    const poll = async () => {
      if (pending) return;
      pending = true;
      try {
        const data = await api<{ items: Announcement[]; total: number }>(
          `/rooms/${room.id}/announcements/unread`,
        );
        if (!live) return;
        setUnreadAnnouncementCount(data.total);
        setUnreadAnnouncementIds(data.items.map((item) => item.id));
        const seen = seenAnnouncementIds.current.get(notificationKey) || new Set<string>();
        seenAnnouncementIds.current.set(notificationKey, seen);
        const next = data.items.find((item) => !seen.has(item.id));
        if (next && !showingAnnouncement.current) {
          seen.add(next.id);
          showingAnnouncement.current = true;
          Alert.alert(
            next.title,
            next.body,
            [
              {
                text: "Later",
                style: "cancel",
                onPress: () => {
                  showingAnnouncement.current = false;
                },
              },
              {
                text: "Mark read",
                onPress: () => {
                  markAnnouncementRead(next.id)
                    .catch((e) => setError((e as Error).message))
                    .finally(() => {
                      showingAnnouncement.current = false;
                    });
                },
              },
            ],
            {
              cancelable: true,
              onDismiss: () => {
                showingAnnouncement.current = false;
              },
            },
          );
        }
      } catch {
        // Retry when the next foreground poll runs.
      } finally {
        pending = false;
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 10000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [user?.id, user?.must_change_password, activeRoom?.id, markAnnouncementRead]);
  return (
    <Context.Provider
      value={{
        user,
        setUser,
        rooms,
        room: activeRoom,
        unreadAnnouncementCount,
        unreadAnnouncementIds,
        markAnnouncementRead,
        setRoomId,
        loading,
        error,
        refresh,
        login: async (id, password) => {
          setError("");
          setUser(await signIn(id, password));
        },
        logout: async () => {
          try {
            await floatingQuickAdd.stop().catch(() => false);
            await SecureStore.deleteItemAsync("roommate-quick-add-enabled").catch(() => undefined);
            if (pushToken.current) {
              await api("/notifications/push-token", {
                method: "DELETE",
                body: JSON.stringify({ expo_push_token: pushToken.current }),
              }).catch(() => undefined);
              pushToken.current = null;
            }
            await signOut();
          } finally {
            setUser(null);
            setRooms([]);
            setRoomId("");
          }
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useSession() {
  const value = useContext(Context);
  if (!value) throw new Error("SessionProvider is missing");
  return value;
}
