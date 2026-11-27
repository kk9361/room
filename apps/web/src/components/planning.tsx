"use client";
import { useEffect, useState } from "react";
import { api, money, toPaise, today } from "@/lib/api";
import type { Category, Page, Room } from "@/lib/types";
import { rupees, type Budget, type SavingsGoal } from "../../../../packages/api-contract/planning";
import { Empty, Field, FormError, Spinner } from "./ui";

export function PlanningCentre({ room, isAdmin }: { room?: Room; isAdmin: boolean }) {
  const [scope, setScope] = useState("personal"), [month, setMonth] = useState(today(room?.timezone).slice(0, 7));
  const [budget, setBudget] = useState<Budget | null>(null), [goals, setGoals] = useState<SavingsGoal[]>([]), [categories, setCategories] = useState<Category[]>([]);
  const [limit, setLimit] = useState(""), [limits, setLimits] = useState<Record<string, string>>({}), [editing, setEditing] = useState(false);
  const [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false), [version, setVersion] = useState(0);
  const [goal, setGoal] = useState<SavingsGoal | null>(null), [goalOpen, setGoalOpen] = useState(false), [archive, setArchive] = useState<SavingsGoal | null>(null);
  const [name, setName] = useState(""), [target, setTarget] = useState(""), [saved, setSaved] = useState("0");
  const base = scope === "personal" ? "/personal" : room ? `/rooms/${room.id}` : null;
  const valid = /^20\d{2}-(0[1-9]|1[0-2])$/.test(month), canEdit = scope === "personal" || isAdmin && room?.status === "active";
  useEffect(() => {
    let live = true; setBudget(null); setCategories([]); setError(""); setEditing(false);
    if (base && valid) Promise.all([api<Budget>(`${base}/budgets/${month}`), api<Page<Category>>(`${base}/categories`)]).then(([data, cats]) => { if (live) { setBudget(data); setCategories(cats.items); } }).catch(reason => { if (live) setError(reason.message); });
    return () => { live = false; };
  }, [base, month, valid, version]);
  useEffect(() => { let live = true; api<Page<SavingsGoal>>("/personal/savings-goals").then(data => { if (live) setGoals(data.items); }).catch(reason => { if (live) setError(reason.message); }); return () => { live = false; }; }, [version]);
  async function act(action: () => Promise<unknown>, success: string) {
    setBusy(true); setError(""); setMessage("");
    try { await action(); setVersion(v => v + 1); setMessage(success); }
    catch (reason) { setError((reason as Error).message); }
    finally { setBusy(false); }
  }
  return <><div className="report-filters"><Field label="Budget scope"><select value={scope} onChange={e => setScope(e.target.value)}><option value="personal">My private budget</option><option value="room">Household budget</option></select></Field><Field label="Budget month"><input type="month" value={month} onChange={e => setMonth(e.target.value)} /></Field></div>
    <FormError error={error || (!valid ? "Choose a month." : "")} />{message && <p role="status" className="alert success">{message}</p>}
    {!base ? <Empty title="Choose a household" detail="Select a household to see its budget." /> : valid && !budget && !error ? <Spinner /> : budget && <section className="panel"><div className="panel-head"><h3>{scope === "personal" ? "My private" : "Household"} monthly budget</h3></div><p className="chart-total">{money(budget.spent_paise)} spent</p><p>{budget.limit_paise ? `${money(budget.limit_paise)} limit · ${money(Math.abs(budget.remaining_paise))} ${budget.over_budget ? "over budget" : "remaining"}` : "No limit set for this month."}</p>
      {budget.over_budget && <p role="alert" className="alert error">Monthly spending is above your budget.</p>}
      {budget.category_limits.map(item => <p key={item.category_id}>{categories.find(c => c.id === item.category_id)?.name || "Category"}: {money(item.spent_paise)} / {money(item.limit_paise)}{item.spent_paise > item.limit_paise ? " · limit exceeded" : ""}</p>)}
      {!canEdit && <p className="muted">Household administrators can change this budget.</p>}
      {canEdit && !editing && <button className="button secondary" onClick={() => { setLimit(budget.limit_paise ? rupees(budget.limit_paise) : ""); setLimits(Object.fromEntries(budget.category_limits.map(c => [c.category_id, rupees(c.limit_paise)]))); setEditing(true); }}>Edit budget</button>}
      {editing && <form className="form-stack" onSubmit={e => { e.preventDefault(); void act(async () => { await api(`${base}/budgets/${month}`, { method: "PUT", body: JSON.stringify({ limit_paise: toPaise(limit), category_limits: Object.entries(limits).filter(([, value]) => value.trim()).map(([category_id, value]) => ({ category_id, limit_paise: toPaise(value) })) }) }); setEditing(false); }, "Budget saved."); }}><Field label="Monthly limit (₹)"><input required inputMode="decimal" value={limit} onChange={e => setLimit(e.target.value)} /></Field><p className="muted">Optional category limits. Leave blank to omit a limit.</p>
        {categories.filter(c => c.is_active || limits[c.id]).map(c => <Field key={c.id} label={`${c.name} limit (₹)`}><input inputMode="decimal" value={limits[c.id] || ""} onChange={e => setLimits({ ...limits, [c.id]: e.target.value })} /></Field>)}<div className="button-row"><button className="button primary" disabled={busy}>Save budget</button><button type="button" className="button secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel budget edit</button></div></form>}
    </section>}
    <section className="panel"><div className="panel-head"><h3>My private savings goals</h3></div><p className="muted">Progress is entered by you. Saving a goal does not move money or change room balances.</p>
      {goals.map(item => <div className="list-line" key={item.id}><strong>{item.name}</strong><p>{money(item.saved_paise)} of {money(item.target_paise)}</p><div className="button-row"><button className="button secondary" onClick={() => { setGoal(item); setName(item.name); setTarget(rupees(item.target_paise)); setSaved(rupees(item.saved_paise)); setGoalOpen(true); }}>Update goal</button><button className="button secondary" disabled={busy} onClick={() => setArchive(item)}>Archive</button></div></div>)}
      {!goals.length && <p className="muted">Create a goal for something you are saving towards.</p>}
      {archive && <div className="alert" role="alert"><p>Archive “{archive.name}”?</p><button className="button secondary" onClick={() => setArchive(null)}>Keep goal</button><button className="button danger" disabled={busy} onClick={() => act(async () => { await api(`/personal/savings-goals/${archive.id}`, { method: "DELETE" }); setArchive(null); }, "Goal archived.")}>Confirm archive</button></div>}
      {!goalOpen && <button className="button secondary" onClick={() => { setGoal(null); setName(""); setTarget(""); setSaved("0"); setGoalOpen(true); }}>New savings goal</button>}
      {goalOpen && <form className="form-stack" onSubmit={e => { e.preventDefault(); void act(async () => { await api(goal ? `/personal/savings-goals/${goal.id}/${goal.version}` : "/personal/savings-goals", { method: goal ? "PUT" : "POST", body: JSON.stringify({ name, target_paise: toPaise(target), saved_paise: /^0(?:\.0{1,2})?$/.test(saved.trim()) ? 0 : toPaise(saved) }) }); setGoalOpen(false); }, "Savings goal saved."); }}><Field label="Goal name"><input required maxLength={200} value={name} onChange={e => setName(e.target.value)} /></Field><Field label="Target amount (₹)"><input required inputMode="decimal" value={target} onChange={e => setTarget(e.target.value)} /></Field><Field label="Progress saved (₹)"><input required inputMode="decimal" value={saved} onChange={e => setSaved(e.target.value)} /></Field><div className="button-row"><button className="button primary" disabled={busy}>Save goal</button><button type="button" className="button secondary" disabled={busy} onClick={() => setGoalOpen(false)}>Cancel goal edit</button></div></form>}
    </section></>;
}
