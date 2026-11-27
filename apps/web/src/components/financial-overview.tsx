"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { api, money, today } from "@/lib/api";
import type { Room, User, Member, Transfer, Report, PaymentRequest, Page } from "@/lib/types";
import { Empty, FormError, Spinner } from "./ui";
export function FinancialOverview({ room, user, members, version, openMember }: { room: Room; user: User; members: Member[]; version: number; openMember: (id: string) => void }) {
  const [snapshot, setSnapshot] = useState<{ roomId: string; debts: Transfer[]; privateReport: Report; requests: PaymentRequest[] } | null>(null);
  const [error, setError] = useState("");
  const [year, month] = today(room.timezone).split("-");
  useEffect(() => {
    let live = true; setError("");
    Promise.all([api<{ debts: Transfer[] }>(`/rooms/${room.id}/balances`), api<Report>(`/personal/reports/monthly?year=${year}&month=${month}`), api<Page<PaymentRequest>>(`/rooms/${room.id}/payment-requests?page_size=100`)]).then(([balance, personal, requests]) => { if (live) setSnapshot({ roomId: room.id, debts: balance.debts, privateReport: personal, requests: requests.items }); }).catch(reason => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [room.id, year, month, version]);
  const data = snapshot?.roomId === room.id ? snapshot : null;
  const person = (id: string) => members.find(item => item.user_id === id)?.display_name || "Former member";
  if (!data) return error ? <FormError error={error} /> : <Spinner />;
  const requests = data.requests.filter(item => item.payer_id === user.id && ["requested", "accepted", "partially_paid"].includes(item.status));
  return <>
    <FormError error={error} />
    <div className="two-columns outstanding-panels">
      {["payable", "receivable"].map(kind => {
        const flows = data.debts.filter(item => kind === "payable" ? item.from_user_id === user.id : item.to_user_id === user.id);
        return <section key={kind} className="panel"><div className="panel-head"><div><h3>{kind === "payable" ? "Whom do I owe?" : "Who owes me?"}</h3><button type="button" className={`outstanding-total ${kind === "payable" ? "debt" : "credit"}`} onClick={() => openMember(user.id)}>{money(flows.reduce((sum, item) => sum + item.amount_paise, 0))}</button></div></div>
          {flows.length ? flows.map(item => { const memberId = kind === "payable" ? item.to_user_id : item.from_user_id; return <button key={memberId} type="button" className="outstanding-row list-line" onClick={() => openMember(memberId)}><span className="member-name"><span className="avatar">{person(memberId)[0]}</span><span>{person(memberId)}</span></span><b>{money(item.amount_paise)} ›</b></button>; }) : <Empty title="All clear" detail="No outstanding payments in this direction." />}
          <p className="muted statement-empty">Net household allocation after confirmed payments. Expense details preserve each original payer.</p>
          {!!flows.length && <Link className="button secondary" href={`/payments?tab=${kind === "payable" ? "to-pay" : "to-receive"}`}>{kind === "payable" ? "Pay or record a payment" : "Request money"}</Link>}
        </section>;
      })}
    </div>
    <section className="panel"><div className="panel-head"><div><h3>My private spending this month</h3><p>Personal expenses stay separate from household settlements.</p></div><strong>{money(data.privateReport.total_paise)}</strong><Link className="text-button" href="/personal/expenses">View personal expenses</Link></div></section>
    {!!requests.length && <section className="panel"><div className="panel-head"><h3>Payment requests · {requests.length}</h3><Link className="button secondary" href="/payments?tab=received">Review requests</Link></div>{requests.slice(0, 3).map(item => <div className="list-line" key={item.id}><span>{person(item.requester_id)} · {item.message || "Payment request"}</span><b>{money(item.remaining_paise)}</b></div>)}</section>}
  </>;
}
