import { useState, useEffect } from "react";
import { View, Text, Pressable } from "react-native";
import { X } from "lucide-react-native";
import { useRouter, useLocalSearchParams, Redirect } from "expo-router";
import * as Crypto from "expo-crypto";
import { useSession } from "../src/session";
import { RoomSwitch } from "../src/room-switch";
import { useResource } from "../src/hooks";
import {
  post,
  patch,
  toPaise,
  previewSplit,
  money,
  today,
  type Member,
  type Category,
  type Page,
  type Expense,
} from "../src/api";
import {
  Screen,
  Card,
  Input,
  Select,
  Button,
  ErrorMessage,
  colors,
  styles,
} from "../src/ui";
import { floatingQuickAdd } from "../src/quick-add";
export default function ExpenseEditor() {
  const { user, room } = useSession(),
    router = useRouter();
  const params = useLocalSearchParams<{
      personal?: string;
      quick?: string;
      edit?: string;
      reverse?: string;
    }>();
  const [quickPersonal, setQuickPersonal] = useState(params.personal === "1");
  const quick = params.quick === "1";
  const personal = quick ? quickPersonal : params.personal === "1";
  const members = useResource<{ items: Member[] }>(
    room ? `/rooms/${room.id}/members` : null,
  );
  const categories = useResource<Page<Category>>(
    personal
      ? "/personal/categories"
      : room
        ? `/rooms/${room.id}/categories`
        : null,
  );
  const existing = useResource<Expense>(
    params.edit ? `/personal/expenses/${params.edit}` : null,
  );
  const [description, setDescription] = useState(""),
    [amount, setAmount] = useState(""),
    [date, setDate] = useState(today(room?.timezone)),
    [category, setCategory] = useState(""),
    [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("other");
  const [payer, setPayer] = useState(user?.id || ""),
    [participants, setParticipants] = useState<string[] | null>(null),
    [split, setSplit] = useState("equal"),
    [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [key] = useState(() => Crypto.randomUUID());
  const active = members.data?.items.filter((m) => m.status === "active") || [],
    selected = participants || active.map((m) => m.user_id);
  const roomMember = room?.members.find((member) => member.user_id === user?.id);
  const canPostShared = !!room && (room.settings.allow_member_expenses || roomMember?.role === "room_admin");
  useEffect(() => {
    setCategory("");
    setPayer(user?.id || "");
    setParticipants(null);
    setValues({});
  }, [room?.id]);
  useEffect(() => {
    if (existing.data) {
      setDescription(existing.data.description);
      setAmount((existing.data.amount_paise! / 100).toFixed(2));
      setDate(existing.data.expense_date);
      setCategory(existing.data.category_id || "");
      setNotes(existing.data.notes || "");
      setPaymentMethod(existing.data.payment_method || "other");
    }
  }, [existing.data?.id]);
  const desc = description,
    amt = amount;
  let shares: { user_id: string; share_paise: number }[] = [],
    previewError = "";
  try {
    if (amt && !personal)
      shares = previewSplit(toPaise(amt), selected, split, values);
  } catch (e) {
    previewError = (e as Error).message;
  }
  if (!user) return <Redirect href="/sign-in" />;
  async function close() {
    if (quick) await floatingQuickAdd.returnToPreviousApp();
    else router.back();
  }
  async function submit() {
    setError("");
    setBusy(true);
    try {
      if (!params.reverse && !description.trim()) throw new Error("Enter an expense description.");
      if (!params.reverse && toPaise(amount) <= 0) throw new Error("Enter an amount greater than ₹0.00.");
      if (!personal && !params.reverse) {
        if (!room) throw new Error("Choose a household before saving this shared expense.");
        if (room.status !== "active") throw new Error("This household is archived. Select an active household to add an expense.");
        if (!canPostShared) throw new Error("Only a household administrator can add expenses in this household.");
        if (members.loading || !members.data) throw new Error("Household members are still loading. Please wait and try again.");
        if (!active.length) throw new Error("There are no active household members to split this expense with.");
        if (!selected.length) throw new Error("Select at least one household member for the split.");
        if (!active.some((member) => member.user_id === payer)) throw new Error("Choose an active member in this household for Paid by.");
      }
      if (params.reverse)
        await post(`/rooms/${room!.id}/expenses/${params.reverse}/reverse`, {
          reason,
        });
      else if (personal) {
        const data = {
          description: desc,
          expense_date: date,
          amount_paise: toPaise(amt),
          category_id: category || null,
          notes,
          payment_method: paymentMethod,
        };
        if (params.edit) await patch(`/personal/expenses/${params.edit}`, data);
        else await post("/personal/expenses", data, key);
      } else {
        const total = toPaise(amount),
          preview = previewSplit(total, selected, split, values);
        await post(
          `/rooms/${room!.id}/expenses`,
          {
            description,
            expense_date: date,
            category_id: category || null,
            paid_by: payer,
            total_paise: total,
            participants: selected,
            split_type: split,
            ...(split === "exact" ? { shares: preview } : {}),
            ...(split === "percentage"
              ? {
                  percentages: selected.map((id) => ({
                    user_id: id,
                    basis_points: Math.round(Number(values[id] || 0) * 100),
                  })),
                }
              : {}),
          },
          key,
        );
      }
      if (quick) await floatingQuickAdd.returnToPreviousApp();
      else router.back();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Screen
      title={quick ? "Quick Add expense" :
        params.reverse
          ? "Reverse shared expense"
          : params.edit
            ? "Edit personal expense"
            : personal
              ? "Add personal expense"
              : "Add shared expense"
      }
      subtitle={
        quick
          ? "Add a shared or personal expense without opening your dashboard."
          : personal
          ? "Private. Only you can see this."
          : "Split fairly, down to the last paisa."
      }
    >
      {quick && <>
        <View style={[styles.row, { justifyContent: "flex-end" }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close Quick Add and return to the previous app" onPress={() => void close()} hitSlop={10} style={{ padding: 8 }}><X color={colors.navy} size={25} /></Pressable>
        </View>
        <Select label="Expense type" value={personal ? "personal" : "shared"} onChange={value => setQuickPersonal(value === "personal")} options={[{ label: "Shared household expense", value: "shared" }, { label: "Personal expense", value: "personal" }]} />
      </>}
      {!personal && !params.reverse && <RoomSwitch />}
      <ErrorMessage
        error={error || members.error || categories.error || existing.error}
      />
      {!personal && !params.reverse && members.loading && <Text style={styles.statLabel}>Loading members for this household…</Text>}
      {!personal && !params.reverse && !members.loading && !members.error && !active.length && <Text style={styles.error}>No active household members are available. Join or create a household before saving a shared expense.</Text>}
      {!personal && !params.reverse && room?.status !== "active" && <Text style={styles.error}>Choose an active household to add a shared expense.</Text>}
      {!personal && !params.reverse && room?.status === "active" && !canPostShared && <Text style={styles.error}>Only a household administrator can add expenses in this household. Ask an administrator to enable member expense entry in Room settings.</Text>}
      {params.reverse ? (
        <Card>
          <Text style={styles.subtitle}>
            This keeps the original in history and excludes it from balances. A
            reason is required.
          </Text>
          <Input
            label="Reversal reason"
            value={reason}
            onChangeText={setReason}
          />
        </Card>
      ) : (
        <>
          <Input
            label="Description"
            value={desc}
            onChangeText={setDescription}
          />
          <Input
            label="Amount (₹)"
            value={amt}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
          />
          <Input
            label="Date (YYYY-MM-DD)"
            value={date}
            onChangeText={setDate}
          />
          <Select
            label="Category"
            value={category}
            onChange={setCategory}
            options={[
              { label: "Uncategorized", value: "" },
              ...(categories.data?.items
                .filter((c) => c.is_active)
                .map((c) => ({ label: c.name, value: c.id })) || []),
            ]}
          />
          {personal && <><Select label="Payment method" value={paymentMethod} onChange={setPaymentMethod} options={[
            { label: "Cash", value: "cash" }, { label: "UPI", value: "upi" },
            { label: "Debit card", value: "debit_card" }, { label: "Credit card", value: "credit_card" },
            { label: "Bank transfer", value: "bank" }, { label: "Other", value: "other" },
          ]} /><Input label="Notes (optional)" value={notes} onChangeText={setNotes} multiline maxLength={2000} /></>}
          {!personal && (
            <>
              <Select
                label="Paid by"
                value={payer}
                onChange={setPayer}
                options={active.map((m) => ({
                  label: m.display_name || m.user_id,
                  value: m.user_id,
                }))}
              />
              <View style={styles.sectionHeadingRow}>
                <Text style={styles.label}>Split between</Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setParticipants(selected.length === active.length ? [] : active.map((m) => m.user_id))}
                  hitSlop={8}
                >
                  <Text style={[styles.sectionMeta, { color: colors.tealDark }]}>
                    {selected.length === active.length ? "Clear all" : "Select all"}
                  </Text>
                </Pressable>
              </View>
              <View style={styles.chips}>
                {active.map((m) => (
                  <Pressable
                    key={m.user_id}
                    accessibilityRole="checkbox"
                    accessibilityState={{
                      checked: selected.includes(m.user_id),
                    }}
                    style={[
                      styles.chip,
                      selected.includes(m.user_id) && styles.selected,
                    ]}
                    onPress={() =>
                      setParticipants(
                        selected.includes(m.user_id)
                          ? selected.filter((x) => x !== m.user_id)
                          : [...selected, m.user_id],
                      )
                    }
                  >
                    <Text style={styles.text}>
                      {selected.includes(m.user_id) ? "✓ " : ""}
                      {m.display_name}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Select
                label="Split method"
                value={split}
                onChange={(v) => {
                  setSplit(v);
                  setValues({});
                }}
                options={[
                  { label: "Equal", value: "equal" },
                  { label: "Exact amounts", value: "exact" },
                  { label: "Percentages", value: "percentage" },
                ]}
              />
              {split !== "equal" &&
                active
                  .filter((m) => selected.includes(m.user_id))
                  .map((m) => (
                    <Input
                      key={m.user_id}
                      label={`${m.display_name} (${split === "exact" ? "₹" : "%"})`}
                      value={values[m.user_id] || ""}
                      onChangeText={(v) =>
                        setValues({ ...values, [m.user_id]: v })
                      }
                      keyboardType="decimal-pad"
                    />
                  ))}
              <Card>
                <View style={styles.sectionHeadingRow}>
                  <View>
                    <Text style={styles.heading}>Split preview</Text>
                    <Text style={styles.sectionMeta}>{selected.length} {selected.length === 1 ? "person" : "people"} included</Text>
                  </View>
                  {!!amt && !previewError && <Text style={[styles.heading, { color: colors.tealDark }]}>{money(toPaise(amt))}</Text>}
                </View>
                {previewError ? (
                  <Text style={styles.error}>{previewError}</Text>
                ) : !selected.length ? (
                  <Text style={styles.subtitle}>Select at least one roommate to preview each person’s share.</Text>
                ) : !amt ? (
                  <Text style={styles.subtitle}>Enter an amount to see each person’s share before saving.</Text>
                ) : (
                  shares.map((s) => (
                    <View key={s.user_id} style={styles.row}>
                      <Text style={styles.text}>
                        {
                          active.find((m) => m.user_id === s.user_id)
                            ?.display_name
                        }
                      </Text>
                      <Text style={[styles.heading, { color: colors.tealDark }]}>{money(s.share_paise)}</Text>
                    </View>
                  ))
                )}
              </Card>
            </>
          )}
        </>
      )}
      <Button
        title={
          busy
            ? "Saving…"
            : params.reverse
              ? "Confirm reversal"
              : "Save expense"
        }
        disabled={busy || !!previewError || (!personal && !room) || (!personal && !params.reverse && (!selected.length || members.loading || !members.data || !canPostShared || room?.status !== "active"))}
        onPress={submit}
      />
      <Button
        secondary
        title="Cancel"
        disabled={busy}
        onPress={() => void close()}
      />
    </Screen>
  );
}
