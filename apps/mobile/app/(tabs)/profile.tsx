import { useEffect, useState } from "react";
import { Text, View, Alert, Share, AppState, Platform } from "react-native";
import * as SecureStore from "expo-secure-store";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { useRouter } from "expo-router";
import { useSession } from "../../src/session";
import { useResource } from "../../src/hooks";
import {
  post,
  patch,
  api,
  changePassword,
  type Room,
  type User,
  type Member,
  type Category,
  type Announcement,
  type Page,
} from "../../src/api";
import {
  Screen,
  Card,
  Input,
  Button,
  ErrorMessage,
  colors,
  styles,
  Avatar,
} from "../../src/ui";
import { RoomSwitch } from "../../src/room-switch";
import { floatingQuickAdd, hasFloatingQuickAdd } from "../../src/quick-add";
export default function Profile() {
  const session = useSession(),
    { user, room } = session,
    router = useRouter();
  const [display, setDisplay] = useState(user?.display_name || ""),
    [roomName, setRoomName] = useState(""),
    [invite, setInvite] = useState(""),
    [token, setToken] = useState(""),
    [invitation, setInvitation] = useState("");
  const [category, setCategory] = useState(""),
    [personalCategory, setPersonalCategory] = useState(""),
    [title, setTitle] = useState(""),
    [body, setBody] = useState("");
  const [current, setCurrent] = useState(""),
    [next, setNext] = useState(""),
    [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [photoBusy, setPhotoBusy] = useState(false);
  const [overlayGranted, setOverlayGranted] = useState(false),
    [quickAddEnabled, setQuickAddEnabled] = useState(false),
    [quickAddBusy, setQuickAddBusy] = useState(false);
  const members = useResource<{ items: Member[] }>(
    room ? `/rooms/${room.id}/members` : null,
  );
  const announcements = useResource<Page<Announcement>>(
    room ? `/rooms/${room.id}/announcements` : null,
  );
  const admin =
    room?.members.find((m) => m.user_id === user?.id)?.role === "room_admin";
  useEffect(() => {
    if (!hasFloatingQuickAdd || !user) return;
    let live = true;
    const sync = async () => {
      try {
        const granted = await floatingQuickAdd.canDrawOverlays();
        const desired = await SecureStore.getItemAsync("roommate-quick-add-enabled");
        if (!live) return;
        setOverlayGranted(granted);
        if (granted && desired === "1") setQuickAddEnabled(await floatingQuickAdd.start());
        else setQuickAddEnabled(false);
      } catch {
        if (live) setQuickAddEnabled(false);
      }
    };
    void sync();
    const subscription = AppState.addEventListener("change", state => { if (state === "active") void sync(); });
    return () => { live = false; subscription.remove(); };
  }, [user?.id]);
  async function act(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      await session.refresh();
      members.refresh();
      announcements.refresh();
      setMessage(success);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen
      title="Your space"
      subtitle={`${user?.email || `@${user?.username}`} · ${user?.platform_role === "super_admin" ? "Platform administrator" : "RoomMate member"}`}
      refresh={() => {
        session.refresh().catch((e) => setError(e.message));
        members.refresh();
        announcements.refresh();
      }}
    >
      <ErrorMessage error={error || session.error || members.error || announcements.error} />
      {!!message && (
        <Text
          accessibilityRole="alert"
          style={[styles.subtitle, { color: colors.success }]}
        >
          {message}
        </Text>
      )}
      <View style={styles.grid}>
        <Button title="Payments centre" secondary fullWidth style={{ width: "48%", alignSelf: "stretch" }} onPress={() => router.push("/payments")} />
        <Button title="Personal expenses" secondary fullWidth style={{ width: "48%", alignSelf: "stretch" }} onPress={() => router.push("/personal")} />
        <Button title="Budgets & savings" secondary fullWidth style={{ width: "48%", alignSelf: "stretch" }} onPress={() => router.push("/planning")} />
        <Button title="Activity centre" secondary fullWidth style={{ width: "48%", alignSelf: "stretch" }} onPress={() => router.push("/activity")} />
        {!!room && <Button title="Room chat" secondary fullWidth style={{ width: "48%", alignSelf: "stretch" }} onPress={() => router.push("/chat")} />}
      </View>
      {user?.platform_role === "super_admin" && (
        <Button title="Platform administration" secondary onPress={() => router.push("/admin")} />
      )}
      <RoomSwitch />
      {Platform.OS === "android" && <Card>
        <Text style={styles.heading}>Floating Quick Add</Text>
        <Text style={styles.subtitle}>An optional + bubble opens the compact expense form over other apps. It receives touches only on the bubble; it does not read other apps or capture the screen. Android requires you to allow “Display over other apps” in Settings.</Text>
        {!hasFloatingQuickAdd ? <Text style={styles.statLabel}>This build does not include the Android shortcut module.</Text> : <>
          <Text style={[styles.statLabel, { color: overlayGranted ? colors.success : colors.warning }]}>{overlayGranted ? "Overlay permission allowed" : "Overlay permission not yet allowed"} · {quickAddEnabled ? "Shortcut on" : "Shortcut off"}</Text>
          <Button title={quickAddBusy ? "Working…" : quickAddEnabled ? "Disable floating shortcut" : overlayGranted ? "Enable floating shortcut" : "Allow overlay and enable shortcut"} secondary={quickAddEnabled || overlayGranted} disabled={quickAddBusy} onPress={async () => {
            setQuickAddBusy(true); setError(""); setMessage("");
            try {
              if (quickAddEnabled) {
                await SecureStore.setItemAsync("roommate-quick-add-enabled", "0");
                await floatingQuickAdd.stop(); setQuickAddEnabled(false); setMessage("Floating shortcut disabled.");
              } else {
                await SecureStore.setItemAsync("roommate-quick-add-enabled", "1");
                const allowed = await floatingQuickAdd.canDrawOverlays();
                if (!allowed) {
                  await floatingQuickAdd.openOverlaySettings();
                  setMessage("Allow RoomMate Ledger to display over other apps, then return here. The shortcut will turn on automatically.");
                  return;
                }
                const started = await floatingQuickAdd.start();
                if (!started) throw new Error("Android did not start the floating shortcut. Check overlay permission and notification settings.");
                setOverlayGranted(true); setQuickAddEnabled(true); setMessage("Floating shortcut enabled. Double-tap the + bubble to open Quick Add.");
              }
            } catch (reason) { setError((reason as Error).message); }
            finally { setQuickAddBusy(false); }
          }} />
          <Text style={styles.statLabel}>Android may hide the bubble if it stops the background service or if overlay permission is revoked. Disable it here or from its ongoing notification.</Text>
        </>}
      </Card>}
      <Card>
        <Text style={styles.heading}>Your profile</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Avatar name={user?.display_name || "RoomMate"} source={user?.avatar_data} size={68} />
          <View style={{ flex: 1, gap: 8 }}>
            <Text style={styles.subtitle}>Your photo appears next to your name for your roommates.</Text>
            <Button secondary title={photoBusy ? "Preparing photo…" : "Choose profile photo"} disabled={photoBusy} onPress={async () => {
              setPhotoBusy(true); setError("");
              try {
                const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: [1, 1], quality: 0.8 });
                if (picked.canceled || !picked.assets[0]) return;
                let avatar: string | null = null;
                for (const compress of [0.65, 0.45, 0.3, 0.2]) {
                  const resized = await manipulateAsync(picked.assets[0].uri, [{ resize: { width: 256, height: 256 } }], { compress, format: SaveFormat.JPEG, base64: true });
                  if (resized.base64 && resized.base64.length < 46_000) { avatar = `data:image/jpeg;base64,${resized.base64}`; break; }
                }
                if (!avatar) throw new Error("Choose a smaller photo and try again.");
                session.setUser(await api<User>("/users/me/avatar", { method: "PUT", body: JSON.stringify({ avatar_data: avatar }) }));
                members.refresh(); setMessage("Profile photo updated.");
              } catch (reason) { setError((reason as Error).message); }
              finally { setPhotoBusy(false); }
            }} />
            {!!user?.avatar_data && <Button secondary title="Remove photo" disabled={photoBusy} onPress={async () => {
              setPhotoBusy(true); try { session.setUser(await api<User>("/users/me/avatar", { method: "PUT", body: JSON.stringify({ avatar_data: null }) })); members.refresh(); setMessage("Profile photo removed."); } catch (reason) { setError((reason as Error).message); } finally { setPhotoBusy(false); }
            }} />}
          </View>
        </View>
        <Input label="Display name" value={display} onChangeText={setDisplay} />
        <Button
          title="Save profile"
          disabled={busy}
          onPress={() =>
            act(
              async () =>
                session.setUser(
                  await patch<User>("/users/me", { display_name: display }),
                ),
              "Profile saved.",
            )
          }
        />
      </Card>
      <Card>
        <Text style={styles.heading}>Create a household</Text>
        <Input label="Room name" value={roomName} onChangeText={setRoomName} />
        <Button
          title="Create room"
          disabled={busy}
          onPress={() =>
            act(async () => {
              const r = await post<Room>("/rooms", { name: roomName });
              session.setRoomId(r.id);
              setRoomName("");
            }, "Room created.")
          }
        />
        <Input
          label="One-time invitation token"
          value={token}
          onChangeText={setToken}
          autoCapitalize="none"
        />
        <Button
          secondary
          title="Join invited room"
          disabled={busy}
          onPress={() =>
            act(async () => {
              const r = await post<Room>("/invitations/accept", {
                token: token.trim(),
              });
              session.setRoomId(r.id);
              setToken("");
            }, "Room joined.")
          }
        />
      </Card>
      {room && (
        <Card>
          <Text style={styles.heading}>People in {room.name}</Text>
          {members.data?.items.map((m) => (
            <View key={m.user_id} style={styles.line}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Avatar name={m.display_name || "RoomMate"} source={m.avatar_data} size={40} />
                <Text style={styles.heading}>{m.display_name}{m.user_id === user?.id ? " (you)" : ""}</Text>
              </View>
              <Text style={styles.subtitle}>
                {m.role === "room_admin" ? "Administrator" : "Member"} ·{" "}
                {m.status}
              </Text>
              {admin && room.status === "active" && (
                <View style={styles.actionRow}>
                  <Button
                    fullWidth
                    style={styles.actionButton}
                    secondary
                    title={
                      m.role === "room_admin"
                        ? "Make member"
                        : "Make administrator"
                    }
                    disabled={busy}
                    onPress={() =>
                      Alert.alert("Change room role?", m.display_name, [
                        { text: "Cancel", style: "cancel" },
                        {
                          text: "Confirm",
                          onPress: () =>
                            act(
                              () =>
                                patch(
                                  `/rooms/${room.id}/members/${m.user_id}`,
                                  {
                                    role:
                                      m.role === "room_admin"
                                        ? "room_member"
                                        : "room_admin",
                                  },
                                ),
                              "Role updated.",
                            ),
                        },
                      ])
                    }
                  />
                  <Button
                    fullWidth
                    style={styles.actionButton}
                    secondary
                    title={
                      m.status === "active"
                        ? "Remove member"
                        : "Reactivate member"
                    }
                    disabled={busy}
                    onPress={() =>
                      Alert.alert(
                        "Change membership?",
                        "Financial history remains in the ledger.",
                        [
                          { text: "Cancel", style: "cancel" },
                          {
                            text: "Confirm",
                            onPress: () =>
                              act(
                                () =>
                                  patch(
                                    `/rooms/${room.id}/members/${m.user_id}`,
                                    {
                                      status:
                                        m.status === "active"
                                          ? "removed"
                                          : "active",
                                    },
                                  ),
                                "Membership updated.",
                              ),
                          },
                        ],
                      )
                    }
                  />
                </View>
              )}
            </View>
          ))}
        </Card>
      )}
      {room && admin && (
        <>
          <Card>
            <Text style={styles.heading}>Invite a roommate</Text>
            <Input
              label="Roommate email address or username"
              value={invite}
              onChangeText={setInvite}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              autoCorrect={false}
            />
            <Button
              title="Create invitation"
              disabled={busy || room.status !== "active"}
              onPress={() =>
                act(async () => {
                  const result = await post<{ token: string }>(
                    `/rooms/${room.id}/invitations`,
                    { email_or_username: invite },
                  );
                  setInvitation(result.token);
                }, "Invitation created. Share it privately.")
              }
            />
            {!!invitation && (
              <>
                <Text selectable style={styles.subtitle}>
                  {invitation}
                </Text>
                <Button
                  secondary
                  title="Share invitation privately"
                  onPress={() => {
                    Share.share({
                      message: `Join ${room.name} in RoomMate Ledger. Create an account with the invited username/email and use this token: ${invitation}`,
                    });
                  }}
                />
              </>
            )}
          </Card>
          <Card>
            <Text style={styles.heading}>Room settings</Text>
            <Input
              label="New room name"
              value={roomName}
              onChangeText={setRoomName}
            />
            <Button
              title="Rename room"
              disabled={busy}
              onPress={() =>
                act(
                  () => patch(`/rooms/${room.id}`, { name: roomName }),
                  "Room updated.",
                )
              }
            />
            <Button
              secondary
              title={
                room.settings.allow_member_expenses
                  ? "Restrict expense entry to admins"
                  : "Allow member expense entry"
              }
              disabled={busy}
              onPress={() =>
                act(
                  () =>
                    patch(`/rooms/${room.id}`, {
                      allow_member_expenses:
                        !room.settings.allow_member_expenses,
                    }),
                  "Preference saved.",
                )
              }
            />
            <Input
              label="New shared category"
              value={category}
              onChangeText={setCategory}
            />
            <Button
              secondary
              title="Add shared category"
              disabled={busy || room.status !== "active"}
              onPress={() =>
                act(async () => {
                  await post(`/rooms/${room.id}/categories`, {
                    name: category,
                  });
                  setCategory("");
                }, "Category created.")
              }
            />
            <Button
              secondary
              title={room.status === "active" ? "Archive room" : "Restore room"}
              disabled={busy}
              onPress={() =>
                Alert.alert(
                  "Change room status?",
                  "Archived rooms retain history and block new financial activity.",
                  [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Confirm",
                      onPress: () =>
                        act(
                          () =>
                            patch(`/rooms/${room.id}`, {
                              status:
                                room.status === "active"
                                  ? "archived"
                                  : "active",
                            }),
                          "Room status updated.",
                        ),
                    },
                  ],
                )
              }
            />
          </Card>
        </>
      )}
      {room && (
        <Card>
          <Text style={styles.heading}>Noticeboard</Text>
          <Input
            label="Announcement title"
            value={title}
            onChangeText={setTitle}
          />
          <Input
            label="Announcement message"
            value={body}
            onChangeText={setBody}
            multiline
          />
          <Button
            title="Publish announcement"
            disabled={busy || room.status !== "active"}
            onPress={() =>
              act(async () => {
                await post(`/rooms/${room.id}/announcements`, {
                  title,
                  body,
                });
                setTitle("");
                setBody("");
              }, "Announcement published.")
            }
          />
          {announcements.data?.items.map((a) => (
            <View style={styles.line} key={a.id}>
              <Text style={styles.heading}>{a.title}</Text>
              <Text style={styles.subtitle}>{a.body}</Text>
              {session.unreadAnnouncementIds.includes(a.id) && (
                <Button
                  secondary
                  title="Mark as read"
                  disabled={busy}
                  onPress={() =>
                    act(() => session.markAnnouncementRead(a.id), "Announcement marked as read.")
                  }
                />
              )}
              {admin && (
                <Button
                  secondary
                  title="Archive announcement"
                  disabled={busy || room.status !== "active"}
                  onPress={() =>
                    act(
                      () =>
                        patch(`/rooms/${room.id}/announcements/${a.id}`, {
                          status: "archived",
                        }),
                      "Announcement archived.",
                    )
                  }
                />
              )}
            </View>
          ))}
        </Card>
      )}
      <Card>
        <Text style={styles.heading}>Personal categories</Text>
        <Input
          label="New personal category"
          value={personalCategory}
          onChangeText={setPersonalCategory}
        />
        <Button
          secondary
          title="Add personal category"
          disabled={busy}
          onPress={() =>
            act(async () => {
              await post("/personal/categories", { name: personalCategory });
              setPersonalCategory("");
            }, "Personal category created.")
          }
        />
      </Card>
      <Card>
        <Text style={styles.heading}>Change password</Text>
        <Input
          label="Current password"
          secureTextEntry
          value={current}
          onChangeText={setCurrent}
        />
        <Input
          label="New password (at least 6 characters)"
          secureTextEntry
          value={next}
          onChangeText={setNext}
        />
        <Input
          label="Confirm new password"
          secureTextEntry
          value={confirmation}
          onChangeText={setConfirmation}
        />
        <Button
          title="Change password"
          disabled={busy}
          onPress={() =>
            act(async () => {
              if (next.length < 6) throw new Error("Use at least 6 characters for your new password.");
              if (next !== confirmation)
                throw new Error("New passwords do not match.");
              session.setUser(await changePassword(current, next));
              setCurrent("");
              setNext("");
              setConfirmation("");
            }, "Password changed. Other sessions have been signed out.")
          }
        />
      </Card>
      <Button
        secondary
        title="Sign out"
        disabled={busy}
        onPress={async () => {
          setBusy(true);
          try { await session.logout(); }
          catch (error) { setError((error as Error).message); }
          finally { setBusy(false); }
        }}
      />
    </Screen>
  );
}
