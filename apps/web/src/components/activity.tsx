"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, post } from "@/lib/api";
import type { ActivityEvent, AppNotification, Expense, Page, Room } from "@/lib/types";
import { Empty, FormError, Spinner } from "./ui";
export function ActivityCentre({ room, openExpense }: { room?: Room; openExpense: (expense: Expense, personal?: boolean) => void }) {
  const [data, setData] = useState<Page<ActivityEvent> | null>(null), [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [page, setPage] = useState(1), [version, setVersion] = useState(0), [error, setError] = useState("");
  const router = useRouter();
  useEffect(() => { if (!room) return; let live = true; setData(null); setNotifications([]); setError(""); Promise.all([api<Page<ActivityEvent>>(`/rooms/${room.id}/activity?page=${page}`), api<Page<AppNotification>>(`/notifications?room_id=${room.id}`)]).then(([events, messages]) => { if (live) { setData(events); setNotifications(messages.items); } }).catch(reason => { if (live) setError(reason.message); }); return () => { live = false; }; }, [room?.id, page, version]);
  return <><FormError error={error} />{!room ? <Empty title="Choose a household" detail="Activity appears for the selected household." /> : <><button className="button secondary" onClick={() => setVersion(value => value + 1)}>Refresh activity</button><section className="panel"><div className="panel-head"><h3>Payment notifications</h3></div>{notifications.map(item => <button type="button" className="outstanding-row list-line" key={item.id} onClick={async () => { try { await post(`/notifications/${item.id}/read`, {}); router.push("/payments"); } catch (reason) { setError((reason as Error).message); } }}><span>{item.read ? "" : "● "}{item.message}<small>{new Date(item.created_at).toLocaleString("en-IN")}</small></span><span>Open ›</span></button>)}{!notifications.length && <Empty title="No notifications yet" detail="Payment requests and confirmations appear here." />}</section>
    <section className="panel"><div className="panel-head"><h3>Recent activity</h3></div>{!data && !error && <Spinner />}{data?.items.map(item => <button type="button" className="outstanding-row list-line" key={item.id} onClick={async () => { try { if (item.target === "expense") openExpense(await api<Expense>(`/rooms/${room.id}/expenses/${item.resource_id}`)); else if (item.target === "personal") openExpense(await api<Expense>(`/personal/expenses/${item.resource_id}`), true); else router.push(`/${item.target}`); } catch (reason) { setError((reason as Error).message); } }}><span>{item.action.replaceAll(".", " ").replaceAll("_", " ")}<small>{new Date(item.created_at).toLocaleString("en-IN")}</small></span><span>Open ›</span></button>)}{data && !data.total && <Empty title="No activity yet" detail="Room events will appear here." />}</section><div className="pagination"><button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page}</span><button disabled={page * 20 >= (data?.total || 0)} onClick={() => setPage(page + 1)}>Next</button></div></>}</>;
}

export function PaymentNotifications({ room, userId }: { room?: Room; userId: string }) {
  const [notice, setNotice] = useState<AppNotification | null>(null), [count, setCount] = useState(0);
  const [seen] = useState(() => new Set<string>()); const router = useRouter();
  useEffect(() => {
    setNotice(null); setCount(0); if (!room) return;
    let live = true, pending = false;
    const poll = async () => { if (pending) return; pending = true; try { const data = await api<Page<AppNotification>>(`/notifications?room_id=${room.id}&unread=true`); if (!live) return; setCount(data.total); const fresh = data.items.find(item => !seen.has(item.id)); if (fresh) { seen.add(fresh.id); setNotice(fresh); } } catch { /* Retry next poll. */ } finally { pending = false; } };
    void poll(); const timer = setInterval(() => void poll(), 10000); return () => { live = false; clearInterval(timer); };
  }, [room?.id, userId, seen]);
  return <>{count > 0 && <button className="text-button" onClick={() => router.push("/activity")}>{count} unread payment update{count === 1 ? "" : "s"}</button>}{notice && <aside className="alert success payment-notice" role="status"><span>{notice.message}</span><button className="text-button" onClick={async () => { try { await post(`/notifications/${notice.id}/read`, {}); setCount(value => Math.max(0, value - 1)); } catch { /* Keep notification unread; Payments still offers review. */ } finally { setNotice(null); router.push("/payments"); } }}>Open payments</button><button className="text-button" aria-label="Dismiss payment update" onClick={() => setNotice(null)}>Dismiss</button></aside>}</>;
}
