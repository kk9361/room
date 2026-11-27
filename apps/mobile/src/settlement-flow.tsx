import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import type { Href } from "expo-router";
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Clock3, ShieldCheck } from "lucide-react-native";
import * as Crypto from "expo-crypto";
import { api, post, money, toPaise, type Balance, type Page, type PaymentRequest, type Transfer } from "./api";
import { allocateMemberBalances } from "./balance-allocation";
import { Badge, Button, Card, Empty, ErrorMessage, Input, Select, styles, colors } from "./ui";
import { useAction, useFlow, usePaymentData, FlowPage, FlowError } from "./workflow-hooks";
import { paymentStatus, type PaymentAudit, type WorkflowAttemptCreated, type WorkflowAttempt, type WorkflowRequest, type WorkflowSettlement, type SettlementDetail, type PaymentHistory } from "../../../packages/api-contract/workflow";

type Snapshot = { items: Balance[]; debts: Transfer[]; available_debts: Transfer[] };
const dateTime = (value?: string) => value ? new Date(value).toLocaleString("en-IN") : "";
function Status({ status }: { status: string }) { return <Badge label={paymentStatus(status)} tone={status === "completed" ? "success" : ["failed", "rejected", "reversed", "cancelled"].includes(status) ? "danger" : "warning"} />; }
function Info({ label, value }: { label: string; value: string }) { return <View style={styles.line}><Text style={styles.statLabel}>{label}</Text><Text selectable style={styles.text}>{value}</Text></View>; }
function Audit({ items }: { items?: PaymentAudit[] }) { return <Card><Text style={styles.heading}>Audit history</Text>{items?.length ? items.map(item => <View key={item.id} style={styles.line}><Text style={styles.text}>{item.action.replaceAll(".", " ").replaceAll("_", " ")}</Text><Text style={styles.statLabel}>{dateTime(item.created_at)}</Text></View>) : <Empty message="No audit events available." />}</Card>; }

export function RequestMoney() {
  const f = useFlow(), action = useAction();
  const snapshot = usePaymentData<Snapshot>(f.root ? f.root + "/balances" : null);
  const [payer, setPayer] = useState(f.params.memberId || ""), [amount, setAmount] = useState(""), [reason, setReason] = useState("");
  const key = useRef(Crypto.randomUUID());
  // Only server-provided, member-matched debts are safe for creating requests.
  // Aggregate room positions can point at the wrong roommate.
  const requestable = snapshot.data?.available_debts || snapshot.data?.debts || [];
  const options = requestable.filter(item => item.to_user_id === f.user?.id && item.from_user_id !== f.user?.id);
  const yourPayables = requestable.filter(item => item.from_user_id === f.user?.id && item.to_user_id !== f.user?.id);
  const supportsMatchedRequests = Array.isArray(snapshot.data?.available_debts) || Array.isArray(snapshot.data?.debts);
  const selection = options.find(item => item.from_user_id === payer);
  useEffect(() => { if (selection && !amount) setAmount((selection.amount_paise / 100).toFixed(2)); }, [selection?.from_user_id]);
  return <FlowPage flow={f} title="Request money" subtitle="Ask a roommate to settle a recorded shared balance." loading={snapshot.loading} refresh={snapshot.refresh}>
    <FlowError action={action} data={snapshot} />
    <Select label="Household" value={f.room?.id || ""} onChange={value => {
      f.setRoomId(value); setPayer(""); setAmount("");
      f.router.replace({ pathname: "/request-money", params: { roomId: value } } as Href);
    }} options={f.rooms.filter(room => room.status === "active").map(room => ({ value: room.id, label: room.name }))} />
    {!supportsMatchedRequests && !snapshot.loading && <Card><Text style={styles.heading}>Payment requests need a backend update</Text><Text style={styles.subtitle}>This household’s server does not return member-matched payment balances yet. Requests stay disabled until that update is deployed, so a request can never be matched to the wrong roommate.</Text><Button title="View member-wise balances" secondary onPress={() => f.move("/member-balances")} /></Card>}
    {supportsMatchedRequests && options.length > 0 && <Card><Text style={styles.heading}>Request from</Text><Select label="Roommate who owes you" value={payer} onChange={value => { setPayer(value); const transfer = options.find(x => x.from_user_id === value); setAmount(transfer ? (transfer.amount_paise / 100).toFixed(2) : ""); }} options={[{ value: "", label: "Choose a roommate" }, ...options.map(item => ({ value: item.from_user_id, label: `${f.person(item.from_user_id)} · ${money(item.amount_paise)}` }))]} />
      {selection && <Text style={styles.subtitle}>Available to request: {money(selection.amount_paise)}. Active requests and pending payments reserve their amounts.</Text>}
      <Input label="Request amount (₹)" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      <Input label="Reason or note (optional)" value={reason} onChangeText={setReason} maxLength={500} multiline />
      <Button title={action.busy ? "Sending…" : "Send request"} disabled={action.busy || !selection || f.room?.status !== "active"} onPress={() => action.run(async () => { const result = await post<PaymentRequest>(f.root + "/payment-requests", { payer_id: payer, amount_paise: toPaise(amount), message: reason }, key.current); f.move("/request-details", { requestId: result.id }, true); })} />
    </Card>}
    {supportsMatchedRequests && !snapshot.loading && !options.length && <Card><Text style={styles.heading}>No roommate currently owes you</Text><Text style={styles.subtitle}>A request can only be sent to a roommate who owes you an outstanding shared balance. It cannot be used to ask someone to pay a balance you owe them.</Text>{yourPayables.map(item => <View key={item.to_user_id} style={styles.line}><View style={{ flex: 1 }}><Text style={styles.text}>{f.person(item.to_user_id)}</Text><Text style={[styles.statLabel, { color: colors.warning }]}>You owe {money(item.amount_paise)}</Text></View><Button title={`Pay ${f.person(item.to_user_id)}`} secondary onPress={() => f.move("/upi-handoff", { toUserId: item.to_user_id })} /></View>)}</Card>}
    <Button title="View requests" secondary onPress={() => f.move("/incoming-requests")} />
  </FlowPage>;
}

export function IncomingRequests() {
  const f = useFlow(); const [tab, setTab] = useState("incoming"), [page, setPage] = useState(1);
  const result = usePaymentData<Page<PaymentRequest>>(f.root ? `${f.root}/payment-requests?page=${page}&direction=${tab === "incoming" ? "incoming" : "sent"}` : null);
  const items = result.data?.items.filter(item => tab === "incoming" ? item.payer_id === f.user?.id : item.requester_id === f.user?.id) || [];
  return <FlowPage flow={f} title="Incoming requests" subtitle="Requests and live payment updates for this household." loading={result.loading} refresh={result.refresh}>
    <ErrorMessage error={result.error} /><View style={styles.chips}>{["incoming", "sent"].map(value => <Button key={value} title={value === "incoming" ? "Received requests" : "Sent requests"} secondary onPress={() => { setTab(value); setPage(1); }} />)}</View>
    {items.map(item => <Pressable accessibilityRole="button" accessibilityLabel={`Open request ${item.id}`} key={item.id} onPress={() => f.move("/request-details", { requestId: item.id })}><Card><View style={styles.row}><Text style={[styles.heading, { flex: 1 }]}>{tab === "incoming" ? `From ${f.person(item.requester_id)}` : `To ${f.person(item.payer_id)}`}</Text><Text style={styles.listAmount}>{money(item.amount_paise)}</Text></View><Text style={styles.subtitle}>{item.message || "Shared household settlement"}</Text><Status status={item.status} /><Text style={styles.statLabel}>{money(item.paid_paise)} confirmed · {money(item.pending_paise)} pending · {dateTime(item.created_at)}</Text><Text style={{ color: colors.teal, fontWeight: "700" }}>View request ›</Text></Card></Pressable>)}
    {!result.loading && !items.length && <Empty message="No requests on this page. Check Sent or use the page controls for older requests." />}
    <View style={styles.row}><Button title="Previous" secondary disabled={page === 1} onPress={() => setPage(page - 1)} /><Text>Page {page}</Text><Button title="Next" secondary disabled={page * 20 >= (result.data?.total || 0)} onPress={() => setPage(page + 1)} /></View>
    <Button title="Request money" onPress={() => f.move("/request-money")} /><Button title="Settlement history" secondary onPress={() => f.move("/settlement-history")} />
  </FlowPage>;
}

export function RequestDetails() {
  const f = useFlow(), action = useAction();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const result = usePaymentData<WorkflowRequest>(f.root && f.params.requestId ? `${f.root}/payment-requests/${f.params.requestId}` : null);
  const item = result.data, payer = item?.payer_id === f.user?.id;
  const active = item && ["requested", "accepted", "partially_paid"].includes(item.status) && f.room?.status === "active";
  const transition = (name: string) => action.run(async () => { await post(`${f.root}/payment-requests/${item!.id}/${name}`, {}); result.refresh(); });
  return <FlowPage flow={f} title="Request details" subtitle="Only payments matched to this request count toward its amount." loading={result.loading} refresh={result.refresh}>
    <FlowError action={action} data={result} />
    {item && <><Card><Text style={styles.heading}>{payer ? f.person(item.requester_id) + " requested from you" : "You requested from " + f.person(item.payer_id)}</Text><Text style={styles.amount}>{money(item.amount_paise)}</Text><Status status={item.status} />
      <Info label="Household" value={f.room!.name} /><Info label="Request reference" value={item.request_reference} /><Info label="Reason" value={item.message || "Shared household settlement"} /><Info label="Requested on" value={dateTime(item.created_at)} />
      <Text style={styles.text}>Confirmed for this request: {money(item.paid_paise)}</Text><Text style={styles.text}>Awaiting receipt confirmation: {money(item.pending_paise)}</Text><Text style={styles.heading}>Unpaid for this request: {money(item.outstanding_paise)}</Text>
      <Text style={styles.subtitle}>{f.person(item.payer_id)}'s current household payable: {money(Math.max(0, -item.payer_position.net_paise))}. Other requests do not count as payments for this request.</Text>
      {active && payer && item.status === "requested" && <><Button title="Accept request" disabled={action.busy} onPress={() => transition("accept")} /><Button title="Decline request" secondary disabled={action.busy} onPress={() => transition("reject")} /></>}
      {active && payer && item.status !== "requested" && item.remaining_paise > 0 && <Button title={`Pay up to ${money(item.remaining_paise)}`} disabled={action.busy} onPress={() => f.move("/upi-handoff", { requestId: item.id })} />}
      {active && !payer && <><Button title="Send reminder" secondary disabled={action.busy || item.remaining_paise === 0} onPress={() => transition("remind")} /><Button title="Cancel request" secondary disabled={action.busy} onPress={() => setConfirmCancel(true)} />{confirmCancel && <Card><Text style={styles.heading}>Cancel this request?</Text><Text style={styles.subtitle}>This cancels the request only. It does not reverse a bank transfer or confirmed settlement.</Text><Button title="Keep request" secondary onPress={() => setConfirmCancel(false)} /><Button title="Confirm cancel request" disabled={action.busy} onPress={() => action.run(async () => { await post(`${f.root}/payment-requests/${item.id}/cancel`, {}); setConfirmCancel(false); result.refresh(); })} /></Card>}</>}
    </Card>
      {item.attempts.filter(a => !item.settlements.some(s => s.payment_attempt_id === a.id)).map(a => <Card key={a.id}><Status status={a.effective_status} /><Text style={styles.text}>{money(a.amount_paise)} · {a.reference}</Text><Button title="View payment attempt" secondary onPress={() => f.move("/payment-verification", { attemptId: a.id })} /></Card>)}
      {item.settlements.map(s => <Card key={s.id}><Text style={styles.heading}>{money(s.amount_paise)} · {s.utr || s.payment_method}</Text><Status status={s.status} /><Button title="View payment verification" secondary onPress={() => f.move("/payment-verification", { settlementId: s.id })} /></Card>)}
      <Audit items={item.audit_history} /><Button title="Member-wise balance" secondary onPress={() => f.move("/member-balances")} />
    </>}
  </FlowPage>;
}

export function UpiHandoff() {
  const f = useFlow(), action = useAction();
  const request = usePaymentData<WorkflowRequest>(f.root && f.params.requestId ? `${f.root}/payment-requests/${f.params.requestId}` : null);
  const balances = usePaymentData<Snapshot>(f.root && !f.params.requestId ? f.root + "/balances" : null);
  const [amount, setAmount] = useState(""), [attempt, setAttempt] = useState<WorkflowAttemptCreated | null>(null);
  const key = useRef(Crypto.randomUUID());
  const toId = request.data?.requester_id || f.params.toUserId || "";
  const available = request.data?.remaining_paise ?? balances.data?.available_debts.find(x => x.from_user_id === f.user?.id && x.to_user_id === toId)?.amount_paise ?? 0;
  useEffect(() => { if (available && !amount) setAmount((available / 100).toFixed(2)); }, [available]);
  const resume = request.data?.attempts.find(a => a.effective_status === "initiated" && a.from_user_id === f.user?.id);
  return <FlowPage flow={f} title="Pay with UPI" subtitle="Android opens an installed compatible UPI app or its app chooser." loading={request.loading || balances.loading}>
    <FlowError action={action} data={f.params.requestId ? request : balances} />
    <Card><Text style={styles.heading}>Pay {f.person(toId)}</Text><Text style={styles.subtitle}>Google Pay, PhonePe, Paytm, BHIM and other apps can handle generic UPI links. Your installed app and bank determine availability.</Text>
      {resume && !attempt && <Button title="Resume active payment" secondary onPress={() => setAttempt(resume)} />}
      <Input label="Payment amount (₹)" keyboardType="decimal-pad" editable={!attempt} value={attempt ? (attempt.amount_paise / 100).toFixed(2) : amount} onChangeText={setAmount} />
      {!attempt && <Button title="Prepare UPI payment" disabled={action.busy || !toId || !available || !!resume || f.room?.status !== "active"} onPress={() => action.run(async () => { setAttempt(await post<WorkflowAttemptCreated>(f.root + "/payment-attempts", { to_user_id: toId, amount_paise: toPaise(amount), ...(f.params.requestId ? { payment_request_id: f.params.requestId } : {}) }, key.current)); })} />}
      {attempt && <><Info label="Receiving account" value={attempt.receiver_name} /><Info label="Receiver UPI ID" value={attempt.receiver_upi_id} /><Info label="Payment reference" value={attempt.reference} /><Info label="Exact amount" value={money(attempt.amount_paise)} /><Text style={styles.subtitle}>The receiver confirmed these details. RoomMate Ledger has no bank ownership-verification provider. Check the receiving name in your UPI app before paying.</Text>
        <Button title="Open UPI apps" disabled={action.busy} onPress={() => action.run(async () => { await Linking.openURL(attempt.upi_uri); f.move("/payment-verification", { attemptId: attempt.id }, true); })} />
        <Button title="Already paid? Enter UTR" secondary onPress={() => f.move("/payment-verification", { attemptId: attempt.id }, true)} />
        <Button title="Cancel this attempt" secondary disabled={action.busy} onPress={() => action.run(async () => { await post(`${f.root}/payment-attempts/${attempt.id}/cancel`, {}); f.move("/payment-verification", { attemptId: attempt.id }, true); })} />
      </>}
      <Text style={styles.subtitle}>Opening a UPI app never verifies a payment or reduces your balance. Return here after the transfer to submit its UTR.</Text>
    </Card>
  </FlowPage>;
}

export function PaymentVerification() {
  const f = useFlow(), action = useAction();
  const attempt = usePaymentData<WorkflowAttempt>(f.root && f.params.attemptId ? `${f.root}/payment-attempts/${f.params.attemptId}` : null);
  const settlementId = f.params.settlementId || attempt.data?.settlement?.id;
  const detail = usePaymentData<SettlementDetail>(f.root && settlementId ? `${f.root}/settlements/${settlementId}` : null);
  const a = attempt.data, s = detail.data || a?.settlement;
  const status = s?.status || a?.effective_status;
  const [utr, setUtr] = useState(""), [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState<"confirm" | "reject" | "cancel" | "reverse" | null>(null);
  const previous = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (status === "completed" && previous.current === "pending" && settlementId) f.move("/settlement-success", { settlementId }, true);
    previous.current = status;
  }, [status, settlementId]);
  const refresh = () => { attempt.refresh(); detail.refresh(); };
  async function commitConfirmation() {
    if (!s || !confirmation) return;
    const actionName = confirmation;
    await action.run(async () => {
      if (actionName === "reverse") {
        await post(`${f.root}/settlements/${s.id}/reverse/confirm`, { reversal_id: s.reversal!.id });
        refresh();
        return;
      }
      const result = await post<WorkflowSettlement>(`${f.root}/settlements/${s.id}/${actionName}`, {});
      if (result.status === "completed") f.move("/settlement-success", { settlementId: result.id }, true);
      else refresh();
    });
    setConfirmation(null);
  }
  return <FlowPage flow={f} title="Payment verification" subtitle="Balances change only after the recipient confirms the matched transfer." loading={attempt.loading || detail.loading} refresh={refresh}>
    <ErrorMessage error={action.error || attempt.error || detail.error} />
    {(a || s) && <Card><ShieldCheck size={30} color={colors.teal} /><Text style={styles.amount}>{money((s || a)!.amount_paise)}</Text>{status && <Status status={status} />}
      <Info label="From" value={f.person((s || a)!.from_user_id)} /><Info label="To" value={f.person((s || a)!.to_user_id)} />
      <Info label="Reference" value={s?.reference || a?.reference || s?.id || ""} />
      {!!(a?.receiver_upi_id || detail.data?.attempt?.receiver_upi_id) && <Info label="Receiving UPI ID" value={a?.receiver_upi_id || detail.data!.attempt!.receiver_upi_id} />}
      {s?.utr && <Info label="UTR submitted by sender" value={s.utr} />}
      {a?.failure_reason && <Info label="Sender-reported failure" value={a.failure_reason} />}
      <Text style={styles.subtitle}>Verification method: recipient checks receipt. Automatic bank/provider verification is unavailable.</Text>
      {!s && a?.effective_status === "initiated" && a.from_user_id === f.user?.id && <>
        <Input label="UTR / transaction reference" value={utr} onChangeText={setUtr} maxLength={40} autoCapitalize="characters" autoCorrect={false} />
        <Button title="Submit UTR for verification" disabled={action.busy || f.room?.status !== "active"} onPress={() => action.run(async () => {
          if (!/^[A-Za-z0-9]{6,40}$/.test(utr.trim())) throw new Error("Enter the 6–40 character transaction reference from your UPI app.");
          const submitted = await post<WorkflowSettlement>(f.root + "/settlements", { from_user_id: a.from_user_id, to_user_id: a.to_user_id, amount_paise: a.amount_paise, payment_method: "upi", payment_attempt_id: a.id, payment_request_id: a.payment_request_id || null, utr: utr.trim(), note: "" }, "workflow-submit-" + a.id);
          f.move("/payment-verification", { settlementId: submitted.id }, true);
        })} />
        <Input label="Failure reason (only if no money was transferred)" value={reason} onChangeText={setReason} maxLength={500} />
        <Button title="Report failed payment" secondary disabled={action.busy} onPress={() => action.run(async () => { await post(`${f.root}/payment-attempts/${a.id}/fail`, { reason }); refresh(); })} />
        <Button title="Cancel unpaid attempt" secondary disabled={action.busy} onPress={() => action.run(async () => { await post(`${f.root}/payment-attempts/${a.id}/cancel`, {}); refresh(); })} />
      </>}
      {status === "pending" && <><Text accessibilityLiveRegion="polite" style={styles.heading}>Awaiting recipient confirmation. The balance has not changed.</Text>
        {s?.to_user_id === f.user?.id && <><Button title="Confirm money received" disabled={action.busy || f.room?.status !== "active"} onPress={() => setConfirmation("confirm")} /><Button title="Reject receipt" secondary disabled={action.busy} onPress={() => setConfirmation("reject")} /></>}
        {s?.from_user_id === f.user?.id && <Button title="Cancel pending record" secondary disabled={action.busy} onPress={() => setConfirmation("cancel")} />}
      </>}
      {s?.status === "completed" && <><Button title="View confirmed settlement" onPress={() => f.move("/settlement-success", { settlementId: s.id })} />
        {s.reversal?.status === "requested" ? <><Info label="Correction reason" value={s.reversal.reason} /><Text style={styles.subtitle}>A reversal is awaiting the other member. Current balances still include this confirmed payment.</Text>
          {s.reversal.requested_by !== f.user?.id && <><Button title="Approve reversal" disabled={action.busy} onPress={() => setConfirmation("reverse")} /><Button title="Decline reversal" secondary disabled={action.busy} onPress={() => action.run(async () => { await post(`${f.root}/settlements/${s.id}/reverse/reject`, { reversal_id: s.reversal!.id }); refresh(); })} /></>}
        </> : <><Input label="Reason to request a correction" value={reason} onChangeText={setReason} maxLength={500} /><Button title="Request settlement reversal" secondary disabled={action.busy || f.room?.status !== "active"} onPress={() => action.run(async () => { await post(`${f.root}/settlements/${s.id}/reverse`, { reason }); refresh(); })} /></>}
      </>}
      {status === "expired" && <Text style={styles.subtitle}>This handoff expired. It has not changed the ledger. If money was debited, agree the transfer with the receiver and create a fresh matching payment record using its UTR.</Text>}
      {s?.status === "reversed" && <Text style={styles.subtitle}>Both members approved reversing this ledger entry. Its original amount, UTR and confirmation remain in history.</Text>}
      {!!(s?.payment_request_id || a?.payment_request_id) && <Button title="View matched request" secondary onPress={() => f.move("/request-details", { requestId: (s?.payment_request_id || a?.payment_request_id)! })} />}
    </Card>}
    {confirmation && s && <Card><Text style={styles.heading}>{confirmation === "confirm" ? "Confirm exact receipt?" : confirmation === "reverse" ? "Approve settlement correction?" : confirmation === "reject" ? "Reject this receipt?" : "Cancel this pending ledger record?"}</Text><Text style={styles.subtitle}>{confirmation === "confirm" ? `Check your bank or cash receipt for ${money(s.amount_paise)} from ${f.person(s.from_user_id)}. A typed UTR alone is not proof.` : confirmation === "reverse" ? "Both members agree to restore the outstanding balance. This corrects the ledger and does not refund a bank transfer." : "This changes the ledger record only. It does not cancel or refund a bank transfer."}</Text><Button title="Back" secondary disabled={action.busy} onPress={() => setConfirmation(null)} /><Button title={confirmation === "confirm" ? "Confirm receipt" : confirmation === "reverse" ? "Approve reversal" : confirmation === "reject" ? "Confirm reject" : "Confirm cancel"} disabled={action.busy || (confirmation === "confirm" && f.room?.status !== "active")} onPress={() => void commitConfirmation()} /></Card>}
    <Button title="Refresh payment status" secondary onPress={refresh} /><Button title="Settlement history" secondary onPress={() => f.move("/settlement-history")} />
    {(detail.data || a) && <Audit items={detail.data?.audit_history || a?.audit_history} />}
  </FlowPage>;
}

export function SettlementSuccess() {
  const f = useFlow();
  const result = usePaymentData<SettlementDetail>(f.root && f.params.settlementId ? `${f.root}/settlements/${f.params.settlementId}` : null);
  const item = result.data;
  return <FlowPage flow={f} title={item?.status === "completed" ? "Settlement confirmed" : "Settlement status"} subtitle="This status is read from the server, not a UPI app callback." loading={result.loading} refresh={result.refresh}>
    <ErrorMessage error={result.error} />
    {item && <Card>{item.status === "completed" ? <CheckCircle2 size={62} color={colors.success} /> : <Clock3 size={48} color={colors.warning} />}<Status status={item.status} /><Text style={styles.amount}>{money(item.amount_paise)}</Text>
      <Text style={styles.heading}>{f.person(item.from_user_id)} → {f.person(item.to_user_id)}</Text>
      <Info label="Payment reference" value={item.reference || item.id} />{item.utr && <Info label="UTR" value={item.utr} />}<Info label="Confirmed on" value={dateTime(item.completed_at)} />
      {item.status === "completed" && <Text style={styles.subtitle}>Receipt was confirmed by the recipient. Bank/provider verification is not connected.</Text>}
      <Text style={styles.heading}>{f.person(item.from_user_id)}'s remaining household payable: {money(Math.max(0, -item.payer_position.net_paise))}</Text>
      {item.payment_request && <Text style={styles.text}>Unpaid on the matched request: {money(item.payment_request.outstanding_paise)} · Request status: {paymentStatus(item.payment_request.status)}</Text>}
      {item.reversal?.status === "requested" && <Text style={styles.subtitle}>A correction is awaiting approval. The payment is still included in current balances.</Text>}
      <Button title="View settlement record" secondary onPress={() => f.move("/payment-verification", { settlementId: item.id })} /><Button title="Member-wise balance" onPress={() => f.move("/member-balances")} /><Button title="View settlement history" secondary onPress={() => f.move("/settlement-history")} /><Button title="Back to Home" secondary onPress={() => f.router.replace("/(tabs)")} />
    </Card>}
  </FlowPage>;
}

export function MemberBalances() {
  const f = useFlow(); const result = usePaymentData<Snapshot>(f.root ? f.root + "/balances" : null);
  const mine = result.data?.items.find(x => x.user_id === f.user?.id);
  const debts = result.data ? (Array.isArray(result.data.debts) ? result.data.debts : allocateMemberBalances(result.data.items)) : [];
  return <FlowPage flow={f} title="Member-wise balance" subtitle="Net shared expenses minus confirmed payments. Pending UPI activity is excluded." loading={result.loading} refresh={result.refresh}>
    <ErrorMessage error={result.error} />
    {mine && <Card><Text style={styles.heading}>Your current balance</Text><Text style={[styles.amount, { color: mine.net_paise < 0 ? colors.warning : mine.net_paise > 0 ? colors.danger : colors.muted }]}>{mine.net_paise < 0 ? "You owe " : mine.net_paise > 0 ? "Others owe you " : "Settled · "}{money(Math.abs(mine.net_paise))}</Text><Text style={styles.statLabel}>Orange means you need to pay. Red means a roommate owes you.</Text></Card>}
    {(f.room?.members || []).map(member => {
      const memberId = member.user_id;
      const isSelf = memberId === f.user?.id;
      const paying = debts.filter(x => x.from_user_id === f.user?.id && x.to_user_id === memberId).reduce((sum, x) => sum + x.amount_paise, 0);
      const receiving = debts.filter(x => x.from_user_id === memberId && x.to_user_id === f.user?.id).reduce((sum, x) => sum + x.amount_paise, 0);
      const payingAvailable = result.data?.available_debts?.find(x => x.from_user_id === f.user?.id && x.to_user_id === memberId)?.amount_paise ?? paying;
      const receivingAvailable = result.data?.available_debts?.find(x => x.from_user_id === memberId && x.to_user_id === f.user?.id)?.amount_paise ?? receiving;
      const name = f.person(memberId);
      const mineForMember = result.data?.items.find(x => x.user_id === memberId);
      return <Card key={memberId}>
        <View style={styles.row}>{isSelf ? <CheckCircle2 color={colors.teal} /> : paying > 0 ? <ArrowUpRight color={colors.warning} /> : receiving > 0 ? <ArrowDownLeft color={colors.danger} /> : <CheckCircle2 color={colors.muted} />}<Text style={[styles.heading, { flex: 1 }]}>{isSelf ? `${name} (you)` : name}</Text>{member.status !== "active" && <Text style={styles.statLabel}>Former member</Text>}</View>
        {isSelf ? <Text style={styles.subtitle}>Your net room share: {mineForMember ? money(mineForMember.share_paise) : money(0)} · You paid: {mineForMember ? money(mineForMember.paid_paise) : money(0)}</Text> : <>
          <Text style={[styles.subtitle, { color: colors.warning }]}>You need to settle with this person: <Text style={{ fontWeight: "800" }}>{money(paying)}</Text></Text>
          <Text style={[styles.subtitle, { color: colors.danger }]}>This person needs to settle with you: <Text style={{ fontWeight: "800" }}>{money(receiving)}</Text></Text>
          {paying === 0 && receiving === 0 && <Text style={styles.statLabel}>Settled · no amount due</Text>}
          <Button title="View member statement" secondary onPress={() => f.router.push({ pathname: "/member-statement", params: { memberId } })} />
          {payingAvailable > 0 && <Button title={`Pay ${name} · ${money(payingAvailable)}`} disabled={f.room?.status !== "active"} onPress={() => f.move("/upi-handoff", { toUserId: memberId })} />}
          {receivingAvailable > 0 && <Button title={`Request ${money(receivingAvailable)} from ${name}`} secondary disabled={f.room?.status !== "active"} onPress={() => f.move("/request-money", { memberId })} />}
          {(paying > 0 && payingAvailable === 0 || receiving > 0 && receivingAvailable === 0) && <Button title="Review reserved requests and payments" secondary onPress={() => f.move("/incoming-requests")} />}
        </>}
      </Card>;
    })}
    {result.data && !f.room?.members.length && <Empty message="No household members were returned." />}
    <Button title="Incoming requests" secondary onPress={() => f.move("/incoming-requests")} /><Button title="Settlement history" secondary onPress={() => f.move("/settlement-history")} />
  </FlowPage>;
}

export function SettlementHistory() {
  const f = useFlow(); const [page, setPage] = useState(1), [status, setStatus] = useState("");
  const result = usePaymentData<Page<PaymentHistory>>(f.root ? `${f.root}/payment-history?page=${page}${status ? "&status=" + status : ""}` : null);
  return <FlowPage flow={f} title="Settlement history" subtitle="Your matched payments, incomplete attempts, failures and corrections." loading={result.loading} refresh={result.refresh}>
    <ErrorMessage error={result.error} /><Select label="Payment status filter" value={status} onChange={value => { setStatus(value); setPage(1); }} options={[{ value: "", label: "All statuses" }, ...["initiated", "pending", "completed", "failed", "cancelled", "rejected", "expired", "reversed"].map(value => ({ value, label: paymentStatus(value) }))]} />
    {result.data?.items.map(item => <Pressable accessibilityRole="button" accessibilityLabel={`View payment ${item.id}`} key={item.id} onPress={() => f.move("/payment-verification", item.kind === "attempt" ? { attemptId: item.id } : { settlementId: item.id })}><Card><View style={styles.row}><Text style={[styles.heading, { flex: 1 }]}>{f.person(item.from_user_id)} → {f.person(item.to_user_id)}</Text><Text style={styles.listAmount}>{money(item.amount_paise)}</Text></View><Status status={item.effective_status} /><Text selectable style={styles.statLabel}>{item.reference || item.id}</Text><Text style={styles.statLabel}>{dateTime(item.created_at)} · {item.kind === "attempt" ? "UPI handoff, no ledger posting" : "Settlement record"}</Text><Text style={{ color: colors.teal, fontWeight: "700" }}>View details and audit ›</Text></Card></Pressable>)}
    {!result.loading && result.data && !result.data.total && <Empty message="No payment activity matches this filter." />}
    <View style={styles.row}><Button title="Previous" secondary disabled={page === 1} onPress={() => setPage(page - 1)} /><Text>Page {page}</Text><Button title="Next" secondary disabled={page * 20 >= (result.data?.total || 0)} onPress={() => setPage(page + 1)} /></View>
    <Button title="Member-wise balance" secondary onPress={() => f.move("/member-balances")} />
  </FlowPage>;
}
