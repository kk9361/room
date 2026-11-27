"use client";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { api, money, today } from "@/lib/api";
import type { AnalyticsReport, Category, Member, Page, Room } from "@/lib/types";
import { chartColors, linePoints, percentage } from "../../../../packages/api-contract/charts";
import { Empty, Field, FormError, Spinner } from "./ui";

function Bars({ rows }: { rows: { label: string; amount: number; color?: string }[] }) {
  const maximum = Math.max(...rows.map(item => item.amount), 1);
  return <div className="bar-list">{rows.map((item, index) => <div key={`${item.label}:${index}`}><div className="bar-label"><span>{item.label}</span><b>{money(item.amount)}</b></div><div className="bar-track"><i style={{ width: `${Math.max(item.amount, 0) / maximum * 100}%`, background: item.color || chartColors[index % chartColors.length] }} /></div></div>)}</div>;
}

export function ReportDashboard({ room, categories, members, notify }: { room?: Room; categories: Category[]; members: Member[]; notify: (message: string) => void }) {
  const [scope, setScope] = useState("room"), [period, setPeriod] = useState("monthly"), [anchor, setAnchor] = useState(today(room?.timezone));
  const [from, setFrom] = useState(today(room?.timezone).slice(0, 7) + "-01"), [to, setTo] = useState(today(room?.timezone));
  const [category, setCategory] = useState(""), [memberId, setMemberId] = useState("");
  const [result, setResult] = useState<{ key: string; data: AnalyticsReport } | null>(null);
  const [personalCategories, setPersonalCategories] = useState<Category[]>([]);
  const [error, setError] = useState(""), [loading, setLoading] = useState(false), [version, setVersion] = useState(0);
  const root = scope === "personal" ? "/personal" : room ? `/rooms/${room.id}` : null;
  const query = new URLSearchParams({ scope, period, anchor, ...(period === "custom" ? { from, to } : {}), ...(category ? { category_id: category } : {}), ...(scope === "member" ? { member_id: memberId || members[0]?.user_id || "" } : {}) });
  const key = root ? `${root}/reports/analytics?${query}` : "";
  const report = result?.key === key ? result.data : null;
  useEffect(() => {
    let live = true;
    api<Page<Category>>("/personal/categories").then(data => { if (live) setPersonalCategories(data.items); }).catch(() => {});
    return () => { live = false; };
  }, []);
  useEffect(() => {
    if (!key) return;
    let live = true;
    setLoading(true); setError("");
    api<AnalyticsReport>(key).then(data => { if (live) setResult({ key, data }); }).catch(reason => { if (live) setError(reason.message); }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [key, version]);
  const changeScope = (value: string) => { setScope(value); setCategory(""); };
  const person = (id: string) => members.find(item => item.user_id === id)?.display_name || "Former member";
  const availableCategories = scope === "personal" ? personalCategories : scope === "all_my" ? [...categories, ...personalCategories] : categories;
  const rows = report?.by_category.filter(item => item.amount_paise > 0) || [];
  const total = rows.reduce((sum, item) => sum + item.amount_paise, 0);
  let offset = 0;
  const circumference = 2 * Math.PI * 64;
  async function download() {
    if (!report || !root) return;
    try {
      const query = new URLSearchParams({ from: report.from, to: report.to, scope, ...(category ? { category_id: category } : {}), ...(scope === "member" ? { member_id: memberId || members[0]?.user_id || "" } : {}) });
      const blob = await api<Blob>(`${root}/reports/export?${query}`);
      const url = URL.createObjectURL(blob), link = document.createElement("a"); link.href = url; link.download = `roommate-${report.from}.csv`; link.click(); URL.revokeObjectURL(url); notify("CSV export downloaded.");
    } catch (reason) { setError((reason as Error).message); }
  }
  return <>
    <div className="toolbar"><div className="segmented"><button className={scope === "room" ? "active" : ""} onClick={() => changeScope("room")}>Room report</button><button className={scope === "personal" ? "active" : ""} onClick={() => changeScope("personal")}>My personal report</button></div><button className="button secondary" disabled={!report || !root} onClick={download}><Download size={16} />Export CSV</button></div>
    <section className="panel analytics-filters">
      <Field label="Report scope"><select value={scope} onChange={event => changeScope(event.target.value)}>{[["room", "Shared room expenses"], ["personal", "My private expenses"], ["all_my", "All my expenses (share + personal)"], ["member", "Member expense shares"], ["settlements", "Settlement reports"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
      <Field label="Report period"><select value={period} onChange={event => setPeriod(event.target.value)}>{["daily", "weekly", "monthly", "quarterly", "yearly", "custom"].map(value => <option key={value} value={value}>{value[0].toUpperCase() + value.slice(1)}</option>)}</select></Field>
      <Field label="Reference date"><input type="date" value={anchor} onChange={event => { if (event.target.value) setAnchor(event.target.value); }} /></Field>
      {period === "custom" && <><Field label="From date"><input type="date" value={from} onChange={event => setFrom(event.target.value)} /></Field><Field label="To date"><input type="date" value={to} onChange={event => setTo(event.target.value)} /></Field></>}
      {scope === "member" && <Field label="Report member"><select value={memberId || members[0]?.user_id} onChange={event => setMemberId(event.target.value)}>{members.map(item => <option key={item.user_id} value={item.user_id}>{item.display_name}</option>)}</select></Field>}
      {scope !== "settlements" && <Field label="Report category"><select value={category} onChange={event => setCategory(event.target.value)}><option value="">All categories</option>{availableCategories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}
    </section>
    <FormError error={error} />{error && <button className="button secondary" onClick={() => setVersion(value => value + 1)}>Retry report</button>}
    {loading && <Spinner />}
    {!key && <Empty title="Choose a household or your personal report" detail="Reports use your actual stored expenses." />}
    {report && <>
      <div className="report-summary"><div><span className="eyebrow">{scope === "all_my" ? "MY ASSIGNED SHARES + PRIVATE SPENDING" : scope === "personal" ? "YOUR PRIVATE SPENDING" : scope === "settlements" ? "CONFIRMED PAYMENT VOLUME" : "SELECTED SPENDING"}</span><h2>{money(report.total_paise)}</h2><p>{report.from} – {report.to} · {report.count} entries</p><small>Previous period: {money(report.previous_total_paise)}</small></div></div>
      <div className="two-columns">
        <section className="panel"><div className="panel-head"><h3>Spending by category</h3></div>{total ? <div className="analytics-donut"><svg viewBox="0 0 190 190" role="img" aria-label={`Spending by category, total ${money(total)}`}><circle cx="95" cy="95" r="64" stroke="#eee8f5" strokeWidth="26" fill="none" />{rows.map((item, index) => { const length = item.amount_paise / total * circumference; const used = offset; offset += length; return <circle key={item.category_id} cx="95" cy="95" r="64" stroke={chartColors[index % chartColors.length]} strokeWidth="26" fill="none" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-used} transform="rotate(-90 95 95)" />; })}<text x="95" y="100" textAnchor="middle" fill="currentColor" fontSize="14" fontWeight="700">{money(total)}</text></svg><div className="analytics-legend">{rows.map((item, index) => <div className="list-line" key={item.category_id}><span><i style={{ background: chartColors[index % chartColors.length] }} />{item.name} · {percentage(item.amount_paise, total)}</span><b>{money(item.amount_paise)}</b></div>)}</div></div> : <Empty title="No spending in this period" detail="Choose another period or category." />}</section>
        <section className="panel"><div className="panel-head"><h3>Spending trend</h3></div><p className="muted">{report.timeline[0]?.date} – {report.timeline.at(-1)?.date} · Peak {money(Math.max(...report.timeline.map(item => item.amount_paise), 0))}</p><svg className="analytics-line" viewBox="0 0 300 155" role="img" aria-label="Spending trend">{[25, 80, 140].map(y => <line key={y} x1="12" x2="288" y1={y} y2={y} stroke="#e8e1f1" strokeDasharray="4 4" />)}<polyline points={linePoints(report.timeline.map(item => item.amount_paise))} fill="none" stroke="#7346b5" strokeWidth="3" /></svg><details><summary>View exact trend values</summary>{report.timeline.filter(item => item.amount_paise > 0).map(item => <div className="list-line" key={item.date}><span>{item.date}</span><b>{money(item.amount_paise)}</b></div>)}</details></section>
      </div>
      <div className="two-columns">
        {!!report.member_totals.length && <section className="panel"><div className="panel-head"><h3>Member contributions</h3></div><p className="muted">Activity in the selected period</p><Bars rows={report.member_totals.flatMap(item => [{ label: `${person(item.user_id)} · paid`, amount: item.paid_paise, color: chartColors[0] }, { label: `${person(item.user_id)} · share`, amount: item.share_paise, color: chartColors[1] }, { label: `${person(item.user_id)} · received`, amount: item.settlements_received_paise, color: chartColors[2] }])} /></section>}
        <section className="panel"><div className="panel-head"><h3>Spending and payment activity</h3></div><p className="muted">Composition of expense and payment activity, not a spending total. Payments use the selected period and are not category allocated.</p><div className="analytics-stacked">{[report.shared_paise, report.personal_paise, report.settlements.completed_paise, report.settlements.pending_paise].map((amount, index) => <span key={index} style={{ flexGrow: amount, background: chartColors[index] }} />)}</div><Bars rows={[{ label: scope === "all_my" || scope === "member" ? "Assigned shared shares" : "Room expenses", amount: report.shared_paise }, { label: "My personal spending", amount: report.personal_paise }, { label: "Confirmed payments", amount: report.settlements.completed_paise }, { label: "Pending payment records", amount: report.settlements.pending_paise }]} /></section>
      </div>
      <div className="two-columns">
        {scope !== "personal" && <section className="panel"><div className="panel-head"><h3>Settlement overview</h3></div><p className="muted">Current position is all time. Payment volumes use the selected period.</p><Bars rows={[{ label: "My current payable", amount: report.current_position.payable_paise }, { label: "My current receivable", amount: report.current_position.receivable_paise }, { label: "Confirmed in period", amount: report.settlements.completed_paise }, { label: "Pending in period", amount: report.settlements.pending_paise }]} /></section>}
        <section className="panel"><div className="panel-head"><h3>Category comparison</h3></div><p className="muted">Compared with {report.previous_from} – {report.previous_to}</p><Bars rows={report.by_category.flatMap(item => [{ label: `${item.name} · selected`, amount: item.amount_paise, color: chartColors[0] }, { label: `${item.name} · previous`, amount: item.previous_paise, color: chartColors[3] }])} /></section>
      </div>
    </>}
  </>;
}
