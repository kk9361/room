"use client";
import { useEffect, useState } from "react";
import { api, money } from "@/lib/api";
import type { Expense } from "@/lib/types";
import { FormError, Spinner } from "./ui";
export function ExpenseDetail({ roomId, expenseId }: { roomId: string; expenseId: string }) {
  const [data, setData] = useState<Expense | null>(null), [error, setError] = useState("");
  useEffect(() => { let live = true; setData(null); setError(""); api<Expense>(`/rooms/${roomId}/expenses/${expenseId}`).then(item => { if (live) setData(item); }).catch(reason => { if (live) setError(reason.message); }); return () => { live = false; }; }, [roomId, expenseId]);
  return <><FormError error={error} />{!data && !error && <Spinner />}{data && <>
    <div className="detail-total">{money(data.total_paise)}</div><h3>{data.description}</h3><p className="muted">{data.expense_date} · {data.category_name} · {data.status}</p><p><b>Paid by {data.paid_by_name}</b> · {data.split_type} split</p>
    {data.member_shares?.map(share => <div className="list-line" key={share.user_id}><span>{share.display_name}{share.user_id === data.paid_by ? " · payer" : ""}</span><b>{money(share.share_paise)}</b></div>)}
    <p className="muted">Payments settle the household net balance. This expense has no individual payment allocation; its original shares remain intact.</p>
    <h4>Audit history</h4>{data.audit_history?.map(event => <div className="list-line" key={event.id}><span>{event.action.replaceAll(".", " ")}</span><small>{new Date(event.created_at).toLocaleString("en-IN")}</small></div>)}
    {data.reversal_reason && <p className="alert warning">Reversed: {data.reversal_reason}</p>}
  </>}</>;
}
