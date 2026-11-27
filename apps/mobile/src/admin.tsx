import { useState } from "react";
import { Alert, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { patch, post, type Page, type Room, type User } from "./api";
import { useResource } from "./hooks";
import { useSession } from "./session";
import { Button, Card, ErrorMessage, Input, colors, styles } from "./ui";

type Account = User & { status: string };
type AuditEvent = {
  id: string;
  action: string;
  actor_user_id: string;
  resource_type: string;
  resource_id: string;
  created_at: string;
  request_id: string;
};

export function PlatformAdmin() {
  const session = useSession();
  const router = useRouter();
  const [tab, setTab] = useState<"accounts" | "rooms" | "audit-logs">("accounts");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const users = useResource<Page<Account>>(
    tab === "accounts" ? `/admin/users?page=${page}&page_size=20` : null,
  );
  const rooms = useResource<Page<Room>>(
    tab === "rooms" ? `/admin/rooms?page=${page}&page_size=20` : null,
  );
  const logs = useResource<Page<AuditEvent>>(
    tab === "audit-logs" ? `/admin/audit-logs?page=${page}&page_size=20` : null,
  );
  const active = tab === "accounts" ? users : tab === "rooms" ? rooms : logs;
  const pageData = tab === "accounts" ? users.data : tab === "rooms" ? rooms.data : logs.data;

  async function changeStatus(path: string, status: string, name: string) {
    Alert.alert(
      `Set ${name} to ${status}?`,
      "This change affects access. Ledger history is retained.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Confirm",
          onPress: () => {
            setBusy(true);
            setError("");
            patch(path, { status })
              .then(() => active.refresh())
              .catch((reason) => setError((reason as Error).message))
              .finally(() => setBusy(false));
          },
        },
      ],
    );
  }

  function clearEverything() {
    if (confirmation !== "CLEAR ALL DATA" || !password) return;
    Alert.alert(
      "Permanently erase all data?",
      "This deletes every user account, room, expense, settlement and audit record from the connected database. Restart the API afterward to recreate its bootstrap administrator.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Erase all data",
          style: "destructive",
          onPress: async () => {
            setBusy(true);
            setError("");
            try {
              const result = await post<{ total_deleted: number }>("/admin/clear-data", {
                confirmation: "CLEAR ALL DATA",
                current_password: password,
              });
              try {
                await session.logout();
              } catch {
                // The clear operation revokes this session as part of the wipe.
              }
              Alert.alert(
                "Application data erased",
                `Deleted ${result.total_deleted} records. Restart the API to recreate the configured administrator, then sign in again.`,
                [{ text: "OK", onPress: () => router.replace("/sign-in") }],
              );
            } catch (reason) {
              setError((reason as Error).message);
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  }

  return (
    <Card>
      <Text style={styles.heading}>Platform administration</Text>
      <Text style={styles.subtitle}>Support tools for accounts and rooms. Personal expense details stay private.</Text>
      <View style={styles.chips}>
        {([
          ["accounts", "Accounts"],
          ["rooms", "All rooms"],
          ["audit-logs", "Audit log"],
        ] as const).map(([value, label]) => (
          <Button
            key={value}
            secondary={tab !== value}
            title={label}
            disabled={busy}
            style={tab === value ? { alignSelf: "flex-start" } : undefined}
            onPress={() => {
              setTab(value);
              setPage(1);
              setError("");
            }}
          />
        ))}
      </View>
      <ErrorMessage error={error || active.error} />
      {active.loading && <Text style={styles.subtitle}>Loading records…</Text>}
      {tab === "accounts" && users.data?.items.map((account) => (
        <View style={styles.line} key={account.id}>
          <Text style={styles.heading}>{account.display_name}</Text>
          <Text style={styles.subtitle}>{account.email || `@${account.username}`} · {account.platform_role} · {account.status}</Text>
          {account.id !== session.user?.id && account.platform_role !== "super_admin" && (
            <Button
              secondary
              title={account.status === "active" ? "Disable account" : "Enable account"}
              disabled={busy}
              onPress={() => changeStatus(`/admin/users/${account.id}/status`, account.status === "active" ? "disabled" : "active", account.display_name)}
            />
          )}
        </View>
      ))}
      {tab === "rooms" && rooms.data?.items.map((room) => (
        <View style={styles.line} key={room.id}>
          <Text style={styles.heading}>{room.name}</Text>
          <Text style={styles.subtitle}>{room.members.filter((member) => member.status === "active").length} active members · {room.status}</Text>
          <Button
            secondary
            title={room.status === "active" ? "Archive room" : "Restore room"}
            disabled={busy}
            onPress={() => changeStatus(`/admin/rooms/${room.id}/status`, room.status === "active" ? "archived" : "active", room.name)}
          />
        </View>
      ))}
      {tab === "audit-logs" && logs.data?.items.map((event) => (
        <View style={styles.line} key={event.id}>
          <Text style={styles.heading}>{event.action}</Text>
          <Text style={styles.subtitle}>{new Date(event.created_at).toLocaleString()} · {event.resource_type} · {event.resource_id.slice(0, 8)}</Text>
          <Text style={styles.sectionMeta}>Request {event.request_id.slice(0, 12)}</Text>
        </View>
      ))}
      {pageData && (
        <View style={styles.actionRow}>
          <Button secondary title="Previous" disabled={busy || page <= 1} onPress={() => setPage((value) => Math.max(1, value - 1))} />
          <Text style={[styles.subtitle, { alignSelf: "center" }]}>Page {page} · {pageData.total} records</Text>
          <Button secondary title="Next" disabled={busy || page * 20 >= pageData.total} onPress={() => setPage((value) => value + 1)} />
        </View>
      )}
      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: 4 }} />
      <Text style={styles.heading}>Danger zone · Clear all application data</Text>
      <Text style={styles.subtitle}>This erases every record and account in the connected database, including your administrator. You must restart the API before its configured bootstrap administrator can sign in again.</Text>
      <Input label="Your administrator password" secureTextEntry value={password} onChangeText={setPassword} autoComplete="current-password" />
      <Input label="Type CLEAR ALL DATA to confirm" value={confirmation} onChangeText={setConfirmation} autoCapitalize="characters" />
      <Button title="Permanently clear all data" danger disabled={busy || !password || confirmation !== "CLEAR ALL DATA"} onPress={clearEverything} />
    </Card>
  );
}
