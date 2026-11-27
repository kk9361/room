import { useCallback, useState, type ReactNode } from "react";
import { AppState, Text } from "react-native";
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter, type Href } from "expo-router";
import { api } from "./api";
import { useSession } from "./session";
import { Button, Empty, ErrorMessage, Screen } from "./ui";

export type FlowRoute = "/request-money" | "/incoming-requests" | "/request-details" | "/upi-handoff" | "/payment-verification" | "/settlement-success" | "/member-balances" | "/member-statement" | "/settlement-history";
export function useFlow() {
  const session = useSession(), router = useRouter();
  const params = useLocalSearchParams<{ roomId?: string; requestId?: string; attemptId?: string; settlementId?: string; memberId?: string; toUserId?: string }>();
  const roomId = params.roomId || session.room?.id;
  const room = session.rooms.find(r => r.id === roomId);
  const root = session.user && room && room.id === session.room?.id ? `/rooms/${room.id}` : null;
  function move(pathname: FlowRoute, extra: Record<string, string> = {}, replace = false) {
    const href = { pathname, params: { roomId: roomId || "", ...extra } } as Href;
    if (replace) router.replace(href); else router.push(href);
  }
  const person = (id: string) => {
    const member = room?.members.find(m => m.user_id === id);
    if (!member) return "Former member";
    const duplicate = room!.members.some(m => m.user_id !== id && m.display_name === member.display_name);
    return `${member.display_name || "Former member"}${duplicate && member.username ? ` (@${member.username})` : ""}`;
  };
  return { ...session, router, params, room, roomId, root, move, person };
}

export function FlowPage({ flow, title, subtitle, loading, refresh, children }: { flow: ReturnType<typeof useFlow>; title: string; subtitle?: string; loading?: boolean; refresh?: () => void; children: ReactNode }) {
  if (!flow.user) return <Redirect href="/sign-in" />;
  return <Screen title={title} subtitle={subtitle} loading={loading} refresh={refresh}>
    <Button title="Back" secondary onPress={() => flow.router.canGoBack() ? flow.router.back() : flow.router.replace("/payments")} />
    {!flow.room ? <Empty message="Choose a household from Home to use payments." /> : !flow.root ? <><Text>This payment belongs to {flow.room.name}.</Text><Button title="Switch to this household" onPress={() => flow.setRoomId(flow.room!.id)} /></> : children}
  </Screen>;
}

export function useAction() {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function run(action: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true); setError("");
    try { await action(); } catch (reason) { setError((reason as Error).message); } finally { setBusy(false); }
  }
  return { busy, error, setError, run };
}

export function usePaymentData<T>(path: string | null) {
  const [result, setResult] = useState<{ path: string; data: T } | null>(null), [loading, setLoading] = useState(false), [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(v => v + 1), []);
  useFocusEffect(useCallback(() => {
    if (!path) return;
    let live = true, pending = false;
    const load = async () => {
      if (pending || AppState.currentState !== "active") return;
      pending = true; setLoading(true);
      try { const data = await api<T>(path); if (live) { setResult({ path, data }); setError(""); } }
      catch (reason) { if (live) setError((reason as Error).message); }
      finally { pending = false; if (live) setLoading(false); }
    };
    void load(); const timer = setInterval(() => void load(), 5000);
    const subscription = AppState.addEventListener("change", state => { if (state === "active") void load(); });
    return () => { live = false; clearInterval(timer); subscription.remove(); };
  }, [path, version]));
  return { data: result?.path === path ? result.data : null, loading, error, refresh };
}

export function FlowError({ action, data }: { action: { error: string }; data?: { error: string } }) { return <ErrorMessage error={action.error || data?.error || ""} />; }
