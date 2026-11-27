import { useEffect, useRef, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Alert, Linking, Modal, ScrollView, Text, View } from "react-native";
import * as Crypto from "expo-crypto";
import { useSession } from "./session";
import { useResource } from "./hooks";
import {
  money,
  post,
  toPaise,
  type Page,
  type PaymentRequest,
  type Settlement,
  type Transfer,
  type Member,
  type PaymentAttempt,
} from "./api";
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorMessage,
  Input,
  Select,
  Screen,
  colors,
  styles,
} from "./ui";
import { RoomSwitch } from "./room-switch";
import { PaymentDetails } from "./payment-profile";

type BalanceData = { available_debts: Transfer[] };
type Draft = { kind: "request" | "payment"; transfer: Transfer; request?: PaymentRequest } | null;
type PaymentMethod = "upi" | "cash" | "bank" | "other";
const tabs = [
  ["to-pay", "To pay"],
  ["to-receive", "To receive"],
  ["received", "Received"],
  ["sent", "Sent"],
  ["history", "History"],
] as const;

export default function Payments() {
  const router = useRouter();
  const { initialTab } = useLocalSearchParams<{ initialTab: string }>();
  const { user, room } = useSession();
  const [tab, setTab] = useState<string>(initialTab || "to-pay");
  useEffect(() => { if (initialTab) setTab(initialTab); }, [initialTab]);
  const [draft, setDraft] = useState<Draft>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("upi");
  const [attempt, setAttempt] = useState<PaymentAttempt | null>(null), [utr, setUtr] = useState("");
  const draftKey = useRef(Crypto.randomUUID());
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const root = room ? `/rooms/${room.id}` : "";
  const balances = useResource<BalanceData>(root ? root + "/balances" : null);
  const requests = useResource<Page<PaymentRequest>>(
    root ? root + "/payment-requests?page_size=100" : null,
  );
  const settlements = useResource<Page<Settlement>>(
    root ? root + "/settlements?page_size=100" : null,
  );
  const members = useResource<{ items: Member[] }>(root ? root + "/members" : null);
  const attempts = useResource<Page<PaymentAttempt>>(root ? root + "/payment-attempts" : null);
  const person = (id: string) =>
    members.data?.items.find((item) => item.user_id === id)?.display_name ||
    (id === user?.id ? user.display_name : "Former member");
  const refresh = () => {
    balances.refresh();
    requests.refresh();
    settlements.refresh();
    members.refresh();
    attempts.refresh();
  };
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const startRequest = (transfer: Transfer) => {
    draftKey.current = Crypto.randomUUID(); setAttempt(null); setUtr(""); setNotice("");
    setAmount((transfer.amount_paise / 100).toFixed(2));
    setNote("");
    setError("");
    setDraft({ kind: "request", transfer });
  };
  const startPayment = (transfer: Transfer, request?: PaymentRequest) => {
    draftKey.current = Crypto.randomUUID(); setAttempt(null); setUtr(""); setNotice("");
    setAmount(((request?.remaining_paise ?? transfer.amount_paise) / 100).toFixed(2));
    setNote("");
    setPaymentMethod("upi");
    setError("");
    setDraft({ kind: "payment", transfer, request });
  };
  const submitDraft = async () => {
    if (!room || !draft || !user) return;
    setBusy(true);
    setError("");
    try {
      const amountPaise = toPaise(amount);
      if (draft.kind === "request") {
        await post(
          root + "/payment-requests",
          { payer_id: draft.transfer.from_user_id, amount_paise: amountPaise, message: note },
          draftKey.current,
        );
      } else {
        await post(
          root + "/settlements",
          {
            from_user_id: user.id,
            to_user_id: draft.transfer.to_user_id,
            amount_paise: amountPaise,
            payment_method: paymentMethod,
            note,
            ...(draft.request ? { payment_request_id: draft.request.id } : {}),
            ...(attempt ? { payment_attempt_id: attempt.id, utr } : {}),
          },
          draftKey.current,
        );
      }
      setDraft(null);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const transitionSettlement = (item: Settlement, action: string) => {
    Alert.alert(
      action === "confirm" ? "Confirm money received?" : `${action} this payment?`,
      `${money(item.amount_paise)} · ${person(item.from_user_id)} → ${person(item.to_user_id)}`,
      [
        { text: "Go back", style: "cancel" },
        { text: "Confirm", onPress: () => void run(() => post(root + `/settlements/${item.id}/${action}`, {})) },
      ],
    );
  };
  const available = balances.data?.available_debts || [];
  const toPay = available.filter((item) => item.from_user_id === user?.id);
  const toReceive = available.filter((item) => item.to_user_id === user?.id);
  const visibleRequests = (requests.data?.items || []).filter((item) =>
    tab === "received" ? item.payer_id === user?.id : item.requester_id === user?.id,
  );
  const activeRoom = room?.status === "active";
  const serverMissingPaymentWorkflow = [requests.error, attempts.error].some(message => /route not found|404/i.test(message));

  return (
    <Screen
      title="Payments"
      subtitle="Requests organize payments. The recipient confirms receipt before a balance changes."
      loading={balances.loading || requests.loading}
      refresh={refresh}
    >
      <RoomSwitch />
      <Card><Text style={styles.heading}>Request, pay and verify</Text><View style={styles.chips}>
        <Button title="Request money" secondary disabled={!room || serverMissingPaymentWorkflow} onPress={() => router.push({ pathname: "/request-money", params: { roomId: room!.id } })} />
        <Button title="Incoming requests" secondary disabled={!room || serverMissingPaymentWorkflow} onPress={() => router.push({ pathname: "/incoming-requests", params: { roomId: room!.id } })} />
        <Button title="Member-wise balance" secondary disabled={!room} onPress={() => router.push({ pathname: "/member-balances", params: { roomId: room!.id } })} />
        <Button title="Settlement history" secondary disabled={!room} onPress={() => router.push({ pathname: "/settlement-history", params: { roomId: room!.id } })} />
      </View></Card>
      {serverMissingPaymentWorkflow ? <Card><Text style={styles.heading}>Payment requests need a server update</Text><Text style={styles.subtitle}>This app is connected, but the live server has not enabled payment requests and UPI verification yet. You can still record and confirm a household settlement.</Text><Button title="Open settlement screen" onPress={() => router.push("/(tabs)/settle")} /></Card> : <PaymentDetails />}
      <ErrorMessage error={error || balances.error || (serverMissingPaymentWorkflow ? "" : requests.error) || settlements.error || members.error || (serverMissingPaymentWorkflow ? "" : attempts.error)} />
      {!room ? (
        <Empty message="Create or select a household to see payments." />
      ) : (
        <>
          {!!attempts.data?.items.length && <Card><Text style={styles.heading}>Incomplete UPI handoffs</Text>{attempts.data.items.map(item => <View key={item.id} style={styles.line}><Text style={styles.text}>{person(item.to_user_id)} · {money(item.amount_paise)}</Text><Text style={styles.statLabel}>{item.reference}</Text><Button title="Resume and submit UTR" secondary onPress={() => { startPayment(item, requests.data?.items.find(request => request.id === item.payment_request_id)); setAttempt(item); }} /><Button title="Cancel handoff" secondary disabled={busy} onPress={() => void run(() => post(root + `/payment-attempts/${item.id}/cancel`, {}))} /></View>)}</Card>}
          <Card>
            <Text style={styles.heading}>{room.name} payment centre</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
              {tabs.map(([id, label]) => (
                <Text
                  key={id}
                  onPress={() => setTab(id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: tab === id }}
                  style={[styles.chip, tab === id && styles.selected, { color: tab === id ? colors.tealDark : colors.muted, fontWeight: "700" }]}
                >
                  {label}
                </Text>
              ))}
            </ScrollView>
          </Card>

          {(tab === "to-pay" || tab === "to-receive") && (
            <Card>
              <Text style={styles.heading}>{tab === "to-pay" ? "Payments to make" : "Payments to receive"}</Text>
              {(tab === "to-pay" ? toPay : toReceive).length ? (
                (tab === "to-pay" ? toPay : toReceive).map((item) => (
                  <View key={`${item.from_user_id}:${item.to_user_id}`} style={styles.line}>
                    <Text style={styles.text}>
                      {tab === "to-pay" ? `Pay ${person(item.to_user_id)}` : `${person(item.from_user_id)} owes you`}
                    </Text>
                    <Text style={styles.amount}>{money(item.amount_paise)}</Text>
                    <Button
                      title={tab === "to-pay" ? "Record payment" : "Request payment"}
                      disabled={!activeRoom}
                      onPress={() => tab === "to-pay" ? startPayment(item) : startRequest(item)}
                    />
                  </View>
                ))
              ) : (
                <Empty message={tab === "to-pay" ? "No available payments to make." : "No roommate currently owes you."} />
              )}
            </Card>
          )}

          {(tab === "received" || tab === "sent") && (
            <Card>
              <Text style={styles.heading}>{tab === "received" ? "Requests received" : "Requests sent"}</Text>
              {visibleRequests.length ? visibleRequests.map((item) => {
                const isReceived = item.payer_id === user?.id;
                const active = ["requested", "accepted", "partially_paid"].includes(item.status);
                return (
                  <View key={item.id} style={styles.line}>
                    <Text style={styles.heading}>{isReceived ? `From ${person(item.requester_id)}` : `To ${person(item.payer_id)}`}</Text>
                    <Text style={styles.text}>{item.message || "Payment request"}</Text>
                    <View style={styles.row}>
                      <Text style={styles.amount}>{money(item.remaining_paise)} remaining</Text>
                      <Badge label={item.status.replaceAll("_", " ")} tone={item.status === "completed" ? "success" : active ? "warning" : "neutral"} />
                    </View>
                    {isReceived && item.status === "requested" && (
                      <>
                        <Button title="Accept request" disabled={busy || !activeRoom} onPress={() => void run(() => post(root + `/payment-requests/${item.id}/accept`, {}))} />
                        <Button title="Decline request" secondary disabled={busy || !activeRoom} onPress={() => void run(() => post(root + `/payment-requests/${item.id}/reject`, {}))} />
                      </>
                    )}
                    {isReceived && ["accepted", "partially_paid"].includes(item.status) && item.remaining_paise > 0 && (
                      <Button title="Record full or partial payment" disabled={busy || !activeRoom} onPress={() => startPayment({ from_user_id: user!.id, to_user_id: item.requester_id, amount_paise: item.remaining_paise }, item)} />
                    )}
                    {!isReceived && active && (
                      <Button title="Send reminder" secondary disabled={busy || !activeRoom} onPress={() => void run(() => post(root + `/payment-requests/${item.id}/remind`, {}))} />
                    )}
                    {!isReceived && active && (
                      <Button title="Cancel request" secondary disabled={busy || !activeRoom} onPress={() => void run(() => post(root + `/payment-requests/${item.id}/cancel`, {}))} />
                    )}
                  </View>
                );
              }) : <Empty message="Payment requests for this room will appear here." />}
            </Card>
          )}

          {tab === "history" && (
            <Card>
              <Text style={styles.heading}>Settlement history</Text>
              {settlements.data?.items.length ? settlements.data.items.map((item) => (
                <View key={item.id} style={styles.line}>
                  <Text style={styles.heading}>{person(item.from_user_id)} → {person(item.to_user_id)}</Text>
                  <View style={styles.row}>
                    <Text style={styles.amount}>{money(item.amount_paise)}</Text>
                    <Badge label={item.status} tone={item.status === "completed" ? "success" : item.status === "pending" ? "warning" : "neutral"} />
                  </View>
                  {item.note ? <Text style={styles.subtitle}>{item.note}</Text> : null}
                  {item.utr && <Text style={styles.statLabel}>Submitted UTR {item.utr} · Recipient-confirmed verification</Text>}
                  {item.status === "pending" && item.to_user_id === user?.id && (
                    <>
                      <Button title="Confirm receipt" disabled={busy || !activeRoom} onPress={() => transitionSettlement(item, "confirm")} />
                      <Button title="Reject payment" secondary disabled={busy || !activeRoom} onPress={() => transitionSettlement(item, "reject")} />
                    </>
                  )}
                  {item.status === "pending" && item.from_user_id === user?.id && (
                    <Button title="Cancel record" secondary disabled={busy || !activeRoom} onPress={() => transitionSettlement(item, "cancel")} />
                  )}
                </View>
              )) : <Empty message="No settlements recorded yet." />}
            </Card>
          )}
        </>
      )}

      <Modal visible={!!draft} animationType="slide" onRequestClose={() => { if (!busy) setDraft(null); }}>
        <Screen
          title={draft?.kind === "request" ? "Request a payment" : "Record a payment"}
          subtitle={draft?.kind === "request" ? "This request does not mark a transfer as received." : "A compatible UPI app sends money. The recipient must confirm receipt before balances change."}
        >
          <ErrorMessage error={error} />
          {!!notice && <Text accessibilityLiveRegion="polite" style={styles.subtitle}>{notice}</Text>}
          <Input label="Amount (₹)" value={amount} onChangeText={setAmount} editable={!attempt} keyboardType="decimal-pad" />
          <Input label={draft?.kind === "request" ? "Message (optional)" : "Note (optional)"} value={note} onChangeText={setNote} maxLength={500} />
          {draft?.kind === "payment" && (
            <Select
              label="Payment method"
              value={paymentMethod}
              onChange={(value) => { if (!attempt) setPaymentMethod(value as PaymentMethod); }}
              options={[
                { label: "UPI", value: "upi" },
                { label: "Bank transfer", value: "bank" },
                { label: "Cash", value: "cash" },
                { label: "Other", value: "other" },
              ]}
            />
          )}
          {draft?.kind === "payment" && paymentMethod === "upi" && <>
            <Button title={attempt ? "Reopen UPI app" : "Pay using a UPI app"} secondary disabled={busy} onPress={async () => {
              if (!draft || !user) return;
              setBusy(true); setError("");
              try {
                const handoff = attempt || await post<PaymentAttempt>(root + "/payment-attempts", { to_user_id: draft.transfer.to_user_id, amount_paise: toPaise(amount), ...(draft.request ? { payment_request_id: draft.request.id } : {}) }, draftKey.current + "-upi");
                setAttempt(handoff); attempts.refresh();
                await new Promise<void>(resolve => Alert.alert("Check the receiver in your UPI app", `${handoff.receiver_name}\n${handoff.receiver_upi_id}\n${money(handoff.amount_paise)}\nUPI ID is owner-confirmed, not bank-verified by RoomMate Ledger.`, [{ text: "Back", style: "cancel", onPress: resolve }, { text: "Open UPI app", onPress: () => { Linking.openURL(handoff.upi_uri).then(() => setNotice("After paying, return and submit the UTR. Opening the UPI app does not confirm payment.")).catch(() => setError("No compatible UPI app opened. You can pay using the receiver details in your banking app, then record the payment.")); resolve(); } }]));
              } catch (reason) { setError((reason as Error).message); } finally { setBusy(false); }
            }} />
            {attempt && <><Text style={styles.statLabel}>Reference {attempt.reference} · {attempt.receiver_upi_id}</Text><Input label="UTR from your UPI app" value={utr} onChangeText={setUtr} maxLength={40} autoCapitalize="characters" /><Text style={styles.subtitle}>The receiver checks the transfer and confirms receipt. No bank verification is connected.</Text></>}
          </>}
          <Button title={busy ? "Saving…" : draft?.kind === "request" ? "Send request" : "Record payment"} disabled={busy || !activeRoom} onPress={() => void submitDraft()} />
          <Button title="Cancel" secondary disabled={busy} onPress={() => setDraft(null)} />
        </Screen>
      </Modal>
    </Screen>
  );
}
