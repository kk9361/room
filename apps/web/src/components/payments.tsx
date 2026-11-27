"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Check, X } from "lucide-react";
import { api, money, post, toPaise } from "@/lib/api";
import type { Member, PaymentRequest, Room, Settlement, Transfer, User, MemberStatementData, PaymentAttempt } from "@/lib/types";
import { Empty, Field, FormError, Modal, Spinner } from "./ui";
import { PaymentDetails } from "./payment-profile";

type BalanceData = {
  available_debts: Transfer[];
};
type Page<T> = { items: T[]; total: number };
type Draft = { kind: "request" | "payment"; transfer: Transfer; request?: PaymentRequest } | null;
type PaymentMethod = "upi" | "cash" | "bank" | "other";


export function MemberStatement({
  room,
  memberId,
  memberName,
  members,
  close,
  openPayments,
}: {
  room: Room;
  memberId: string;
  memberName: string;
  members: Member[];
  close: () => void;
  openPayments: () => void;
}) {
  const [statement, setStatement] = useState<MemberStatementData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all"), [page, setPage] = useState(1);
  useEffect(() => {
    let live = true;
    setLoading(true); setError(""); setStatement(null);
    api<MemberStatementData>(`/rooms/${room.id}/balances/${memberId}?transaction_type=${filter}&page=${page}`)
      .then((result) => live && setStatement(result))
      .catch((e) => live && setError((e as Error).message))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [memberId, room.id, filter, page]);
  const person = (id: string) => members.find((item) => item.user_id === id)?.display_name || "Former member";
  return (
    <Modal title={`${memberName}’s statement`} close={close}>
      {error && <FormError error={error} />}
      {loading && <Spinner />}
      {statement && (
        <div className="statement-content">
          <section className="statement-summary">
            <span>Current net position</span>
            <strong>{statement.balance.net_paise < 0 ? "Owes " : statement.balance.net_paise > 0 ? "Gets back " : "Settled "}{money(Math.abs(statement.balance.net_paise))}</strong>
            <small>Paid {money(statement.balance.paid_paise)} · Share {money(statement.balance.share_paise)}</small>
          </section>
          <div className="statement-debts">
            <section className="panel">
              <div className="panel-head"><h3>Needs to pay</h3></div>
              {statement.owes.length ? statement.owes.map((item) => <div className="list-line" key={item.to_user_id}>{person(item.to_user_id)} <b>{money(item.amount_paise)}</b></div>) : <p className="muted statement-empty">No payment due.</p>}
            </section>
            <section className="panel">
              <div className="panel-head"><h3>Needs to receive</h3></div>
              {statement.owed_to.length ? statement.owed_to.map((item) => <div className="list-line" key={item.from_user_id}>{person(item.from_user_id)} <b>{money(item.amount_paise)}</b></div>) : <p className="muted statement-empty">No payments due to them.</p>}
            </section>
          </div>
          <section className="panel">
            <div className="panel-head"><h3>Related shared expenses</h3></div>
            {statement.expenses.items.length ? statement.expenses.items.map((item) => <div className="list-line" key={item.id}><span>{item.description}<small>{item.expense_date}</small></span><b>{money(item.total_paise)}</b></div>) : <p className="muted statement-empty">No related shared expenses.</p>}
          </section>
          <section className="panel">
            <div className="panel-head"><h3>Settlement history</h3></div>
            {statement.settlements.length ? statement.settlements.slice(0, 20).map((item) => <div className="list-line" key={item.id}><span>{person(item.from_user_id)} → {person(item.to_user_id)}<small>{item.status} · {new Date(item.created_at).toLocaleDateString("en-IN")}</small></span><b>{money(item.amount_paise)}</b></div>) : <p className="muted statement-empty">No settlements recorded.</p>}
          </section>
          <section className="panel"><div className="panel-head"><h3>Payment summary</h3></div><div className="list-line"><span>Confirmed payments involving this member</span><b>{money(statement.summary.completed_paise)}</b></div><div className="list-line"><span>Pending payment records</span><b>{money(statement.summary.pending_paise)}</b></div></section>
          <section className="panel"><div className="panel-head"><h3>Complete transaction history</h3></div><Field label="Transaction filter"><select value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}>{["all", "expenses", "payments", "pending", "settled", "reversed"].map(value => <option value={value} key={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</select></Field>
            {statement.transactions.items.map(item => <div className="list-line" key={item.id}><span>{item.kind === "expense" ? item.description : `${person(item.from_user_id)} → ${person(item.to_user_id)}`}<small>{item.kind === "expense" ? `Paid by ${person(item.paid_by)} · Member share ${money(item.member_share_paise || 0)}` : item.payment_method} · {item.status}</small></span><b>{money(item.kind === "expense" ? item.total_paise : item.amount_paise)}</b></div>)}
            {!statement.transactions.total && <p className="muted statement-empty">No transactions match this filter.</p>}
            <div className="pagination"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page}</span><button disabled={page * 20 >= statement.transactions.total} onClick={() => setPage(page + 1)}>Next</button></div>
          </section>
          <p className="muted">Payments settle the household net balance and are not allocated to individual expenses.</p>
          <button type="button" className="button primary full" onClick={openPayments}>Open payments centre</button>
        </div>
      )}
    </Modal>
  );
}

export function PaymentsCenter({
  room,
  members,
  user,
  disabled,
  changed,
}: {
  room: Room | null;
  members: Member[];
  user: User;
  disabled: boolean;
  changed: () => void;
}) {
  const [tab, setTab] = useState("to-pay");
  useEffect(() => { const requested = new URLSearchParams(window.location.search).get("tab"); if (requested && ["to-pay", "to-receive", "received", "sent", "history"].includes(requested)) setTab(requested); }, []);
  const [debts, setDebts] = useState<Transfer[]>([]);
  const [requests, setRequests] = useState<PaymentRequest[]>([]);
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [draft, setDraft] = useState<Draft>(null);
  const [amount, setAmount] = useState("");
  const [message, setMessage] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("upi");
  const [attempt, setAttempt] = useState<PaymentAttempt | null>(null), [utr, setUtr] = useState("");
  const [attempts, setAttempts] = useState<PaymentAttempt[]>([]);
  const draftKey = useRef("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");

  const refresh = useCallback(async () => {
    if (!room) {
      setDebts([]);
      setRequests([]);
      setSettlements([]);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const root = `/rooms/${room.id}`;
      const [balanceData, requestPage, settlementPage, attemptPage] = await Promise.all([
        api<BalanceData>(root + "/balances"),
        api<Page<PaymentRequest>>(root + "/payment-requests?page_size=100"),
        api<Page<Settlement>>(root + "/settlements?page_size=100"),
        api<Page<PaymentAttempt>>(root + "/payment-attempts"),
      ]);
      setDebts(balanceData.available_debts);
      setRequests(requestPage.items);
      setSettlements(settlementPage.items);
      setAttempts(attemptPage.items);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [room]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const person = (id: string) =>
    members.find((member) => member.user_id === id)?.display_name ||
    (id === user.id ? user.display_name : "Former member");
  const close = useCallback(() => {
    setDraft(null);
    setError("");
  }, []);
  const startRequest = (transfer: Transfer) => {
    draftKey.current = crypto.randomUUID(); setAttempt(null); setUtr("");
    setAmount((transfer.amount_paise / 100).toFixed(2));
    setMessage("");
    setError("");
    setDraft({ kind: "request", transfer });
  };
  const startPayment = (transfer: Transfer, request?: PaymentRequest) => {
    draftKey.current = crypto.randomUUID(); setAttempt(null); setUtr("");
    const limit = request?.remaining_paise ?? transfer.amount_paise;
    setAmount((limit / 100).toFixed(2));
    setMessage("");
    setPaymentMethod("upi");
    setError("");
    setDraft({ kind: "payment", transfer, request });
  };
  const runAction = async (id: string, action: string) => {
    if (!room) return;
    setBusy(`${id}:${action}`);
    setError("");
    try {
      await post(`/rooms/${room.id}/payment-requests/${id}/${action}`, {});
      await refresh();
      changed();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!room || !draft) return;
    setBusy("submit");
    setError("");
    try {
      const amountPaise = toPaise(amount);
      if (draft.kind === "request") {
        await post(
          `/rooms/${room.id}/payment-requests`,
          {
            payer_id: draft.transfer.from_user_id,
            amount_paise: amountPaise,
            message,
          },
          draftKey.current,
        );
      } else {
        await post(
          `/rooms/${room.id}/settlements`,
          {
            from_user_id: user.id,
            to_user_id: draft.transfer.to_user_id,
            amount_paise: amountPaise,
            payment_method: paymentMethod,
            note: message,
            ...(draft.request ? { payment_request_id: draft.request.id } : {}),
            ...(attempt ? { payment_attempt_id: attempt.id, utr } : {}),
          },
          draftKey.current,
        );
      }
      setDraft(null);
      await refresh();
      changed();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const incoming = requests.filter((item) => item.payer_id === user.id);
  const outgoing = requests.filter((item) => item.requester_id === user.id);
  const visibleRequests = requests.filter((item) => {
    if (tab === "received") return item.payer_id === user.id;
    if (tab === "sent") return item.requester_id === user.id;
    return true;
  });
  const activeTransfers = debts.filter((item) => item.from_user_id === user.id || item.to_user_id === user.id);
  const toPay = activeTransfers.filter((item) => item.from_user_id === user.id);
  const toReceive = activeTransfers.filter((item) => item.to_user_id === user.id);

  const tabs = [
    ["to-pay", "To pay"],
    ["to-receive", "To receive"],
    ["received", `Requests received${incoming.length ? ` (${incoming.length})` : ""}`],
    ["sent", "Requests sent"],
    ["history", "History"],
  ];

  return (
    <>
      <PaymentDetails />
      {!room ? (
        <Empty title="Choose a household" detail="Select a room to see its balances and payment requests." />
      ) : (
        <>
          {!!attempts.length && <section className="panel"><div className="panel-head"><h3>Incomplete UPI handoffs</h3></div>{attempts.map(item => <div className="list-line" key={item.id}><span>{person(item.to_user_id)} · {money(item.amount_paise)}<small>{item.reference}</small></span><div className="button-row"><button className="button secondary" onClick={() => { startPayment(item, requests.find(request => request.id === item.payment_request_id)); setAttempt(item); }}>Resume and submit UTR</button><button className="button secondary" disabled={!!busy} onClick={async () => { setBusy(item.id); try { await post(`/rooms/${room!.id}/payment-attempts/${item.id}/cancel`, {}); await refresh(); } catch (reason) { setError((reason as Error).message); } finally { setBusy(""); } }}>Cancel handoff</button></div></div>)}</section>}
          <section className="panel payments-intro">
            <div className="panel-head">
              <div>
                <h3>{room.name} payments</h3>
                <p>Requests organize a payment. A transfer changes balances only after the recipient confirms receipt.</p>
              </div>
              <button className="button secondary" type="button" onClick={() => void refresh()} disabled={loading}>
                Refresh
              </button>
            </div>
            <div className="payment-tabs" role="tablist" aria-label="Payment centre">
              {tabs.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className={tab === id ? "payment-tab active" : "payment-tab"}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>
          {error && <FormError error={error} />}
          {loading && <Spinner />}

          {(tab === "to-pay" || tab === "to-receive") && (
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h3>{tab === "to-pay" ? "Payments to make" : "Payments to receive"}</h3>
                  <p>{tab === "to-pay" ? "Record full or partial payments after sending them outside the app." : "Ask a roommate to settle an amount currently due to you."}</p>
                </div>
              </div>
              <div className="stack-list">
                {(tab === "to-pay" ? toPay : toReceive).map((transfer) => (
                  <article className="list-line payment-line" key={`${transfer.from_user_id}:${transfer.to_user_id}`}>
                    <span className="payment-direction" aria-hidden="true">
                      {tab === "to-pay" ? <ArrowUpRight size={18} /> : <ArrowDownLeft size={18} />}
                    </span>
                    <div className="payment-copy">
                      <strong>{tab === "to-pay" ? `Pay ${person(transfer.to_user_id)}` : `${person(transfer.from_user_id)} owes you`}</strong>
                      <small>{tab === "to-pay" ? "Only the recipient can confirm receipt." : "Requests expire after seven days."}</small>
                    </div>
                    <strong className="payment-amount">{money(transfer.amount_paise)}</strong>
                    {tab === "to-pay" ? (
                      <button className="button primary" type="button" disabled={disabled} onClick={() => startPayment(transfer)}>
                        Record payment
                      </button>
                    ) : (
                      <button className="button primary" type="button" disabled={disabled} onClick={() => startRequest(transfer)}>
                        Request payment
                      </button>
                    )}
                  </article>
                ))}
                {!(tab === "to-pay" ? toPay : toReceive).length && (
                  <Empty title="All clear" detail={tab === "to-pay" ? "You have no available payments to make." : "No roommate currently owes you a payment."} />
                )}
              </div>
            </section>
          )}

          {(tab === "received" || tab === "sent") && (
            <section className="panel">
              <div className="panel-head"><div><h3>{tab === "received" ? "Requests received" : "Requests sent"}</h3><p>Accepted requests may be paid in more than one settlement.</p></div></div>
              <div className="stack-list">
                {visibleRequests.map((item) => {
                  const incomingRequest = item.payer_id === user.id;
                  const activeRequest = ["requested", "accepted", "partially_paid"].includes(item.status);
                  return (
                    <article className="list-line payment-line request-line" key={item.id}>
                      <div className="payment-copy">
                        <strong>{incomingRequest ? `From ${person(item.requester_id)}` : `To ${person(item.payer_id)}`}</strong>
                        <small>{item.message || "Payment request"} · {item.paid_paise ? `${money(item.paid_paise)} received` : `Expires ${new Date(item.expires_at).toLocaleDateString()}`}</small>
                      </div>
                      <strong className="payment-amount">{money(item.remaining_paise)} <span>remaining</span></strong>
                      <span className={`badge ${item.status === "completed" ? "success" : item.status === "rejected" || item.status === "cancelled" || item.status === "expired" ? "danger" : "warning"}`}>{item.status.replaceAll("_", " ")}</span>
                      {incomingRequest && item.status === "requested" && (
                        <div className="button-row">
                          <button className="button primary" type="button" disabled={!!busy} onClick={() => void runAction(item.id, "accept")}><Check size={15} /> Accept</button>
                          <button className="button secondary" type="button" disabled={!!busy} onClick={() => void runAction(item.id, "reject")}><X size={15} /> Decline</button>
                        </div>
                      )}
                      {incomingRequest && ["accepted", "partially_paid"].includes(item.status) && item.remaining_paise > 0 && (
                        <button className="button primary" type="button" disabled={disabled} onClick={() => startPayment({ from_user_id: user.id, to_user_id: item.requester_id, amount_paise: item.remaining_paise }, item)}>Record payment</button>
                      )}
                      {!incomingRequest && activeRequest && (
                        <button className="button secondary" type="button" disabled={!!busy} onClick={() => void runAction(item.id, "remind")}>Send reminder</button>
                      )}
                      {!incomingRequest && activeRequest && (
                        <button className="button secondary" type="button" disabled={!!busy} onClick={() => void runAction(item.id, "cancel")}>Cancel request</button>
                      )}
                    </article>
                  );
                })}
                {!visibleRequests.length && <Empty title="No requests yet" detail="Payment requests for this room will appear here." />}
              </div>
            </section>
          )}

          {tab === "history" && (
            <section className="panel">
              <div className="panel-head"><div><h3>Settlement history</h3><p>Pending entries do not change the room balance.</p></div></div>
              <div className="stack-list">
                {settlements.map((item) => (
                  <article className="list-line payment-line" key={item.id}>
                    <div className="payment-copy"><strong>{person(item.from_user_id)} → {person(item.to_user_id)}</strong><small>{item.payment_method.toUpperCase()} · {new Date(item.created_at).toLocaleDateString()} {item.note && `· ${item.note}`}</small></div>
                    <strong className="payment-amount">{money(item.amount_paise)}</strong>
                    <span className={`badge ${item.status === "completed" ? "success" : item.status === "pending" ? "warning" : "neutral"}`}>{item.status}</span>
                    {item.status === "pending" && item.to_user_id === user.id && (
                      <div className="button-row">
                        <button className="button primary" type="button" disabled={!!busy} onClick={() => void (async () => { setBusy(item.id); try { await post(`/rooms/${room.id}/settlements/${item.id}/confirm`, {}); await refresh(); changed(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); } })()}><Check size={15} /> Confirm received</button>
                        <button className="button secondary" type="button" disabled={!!busy} onClick={() => void (async () => { setBusy(item.id); try { await post(`/rooms/${room.id}/settlements/${item.id}/reject`, {}); await refresh(); changed(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); } })()}>Reject</button>
                      </div>
                    )}
                    {item.status === "pending" && item.from_user_id === user.id && (
                      <button className="button secondary" type="button" disabled={!!busy} onClick={() => void (async () => { setBusy(item.id); try { await post(`/rooms/${room.id}/settlements/${item.id}/cancel`, {}); await refresh(); changed(); } catch (e) { setError((e as Error).message); } finally { setBusy(""); } })()}>Cancel record</button>
                    )}
                  </article>
                ))}
                {!settlements.length && <Empty title="No history yet" detail="Recorded settlements will appear here." />}
              </div>
            </section>
          )}
        </>
      )}

      {draft && room && (
        <Modal title={draft.kind === "request" ? "Request a payment" : "Record an outside payment"} close={close}>
          <form className="form-stack" onSubmit={submit}>
            <FormError error={error} />
            <p className="muted">
              {draft.kind === "request"
                ? `Request from ${person(draft.transfer.from_user_id)}. This does not mark a payment as received.`
                : `Record money sent to ${person(draft.transfer.to_user_id)}. The recipient must confirm receipt before balances change.`}
            </p>
            <Field label="Amount (₹)">
              <input required inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} readOnly={!!attempt} />
            </Field>
            <Field label={draft.kind === "request" ? "Message (optional)" : "Note (optional)"}>
              <input maxLength={500} value={message} onChange={(event) => setMessage(event.target.value)} />
            </Field>
            {draft.kind === "payment" && (
              <Field label="Payment method">
                <select value={paymentMethod} disabled={!!attempt} onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)}>
                  <option value="upi">UPI</option>
                  <option value="bank">Bank transfer</option>
                  <option value="cash">Cash</option>
                  <option value="other">Other</option>
                </select>
              </Field>
            )}
            {draft.kind === "payment" && paymentMethod === "upi" && <>
              <button type="button" className="button secondary" disabled={!!busy || !!attempt} onClick={async () => { setBusy("handoff"); setError(""); try { const item = await post<PaymentAttempt>(`/rooms/${room.id}/payment-attempts`, { to_user_id: draft.transfer.to_user_id, amount_paise: toPaise(amount), ...(draft.request ? { payment_request_id: draft.request.id } : {}) }, draftKey.current + "-upi"); setAttempt(item); await refresh(); } catch (reason) { setError((reason as Error).message); } finally { setBusy(""); } }}>Prepare UPI payment</button>
              {attempt && <><p className="muted">Check receiver {attempt.receiver_name} · {attempt.receiver_upi_id} · {money(attempt.amount_paise)} in your UPI app. The ID is owner-confirmed; no bank verification is connected.</p><a className="button secondary" href={attempt.upi_uri}>Open compatible UPI app</a><small>Reference {attempt.reference}</small><Field label="UTR from your UPI app"><input value={utr} onChange={event => setUtr(event.target.value)} required pattern="[A-Za-z0-9]{6,40}" maxLength={40} /></Field></>}
            </>}
            {draft.kind === "payment" && <p className="muted">Record only a transfer you actually sent. Opening a UPI app does not confirm payment; the recipient must check and confirm receipt.</p>}
            <button className="button primary" disabled={busy === "submit" || disabled}>
              {busy === "submit" ? "Saving…" : draft.kind === "request" ? "Send request" : "Record payment"}
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
