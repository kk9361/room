import { useState } from "react";
import { Text, View, Alert, Pressable } from "react-native";
import { useRouter } from "expo-router";
import { Plus, RotateCcw } from "lucide-react-native";
import { useSession } from "../../src/session";
import { useResource } from "../../src/hooks";
import { post, money, type Expense, type Page, type Category } from "../../src/api";
import { RoomSwitch } from "../../src/room-switch";
import {
  Screen,
  Card,
  Input,
  Select,
  Button,
  Badge,
  ErrorMessage,
  Empty,
  colors,
  styles,
} from "../../src/ui";
export default function Expenses() {
  const { room, user } = useSession(),
    router = useRouter();
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(""),
    [error, setError] = useState("");
  const [category, setCategory] = useState(""), [paidBy, setPaidBy] = useState(""), [status, setStatus] = useState("");
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false), [memberId, setMemberId] = useState("");
  const categories = useResource<Page<Category>>(room ? `/rooms/${room.id}/categories` : null);
  const query = new URLSearchParams({ page: String(page), search, ...(category ? { category_id: category } : {}), ...(paidBy ? { paid_by: paidBy } : {}), ...(memberId ? { member_id: memberId } : {}), ...(status ? { status } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) });
  const result = useResource<Page<Expense>>(
    room
      ? `/rooms/${room.id}/expenses?${query}`
      : null,
  );
  const admin =
    room?.members.find((m) => m.user_id === user?.id)?.role === "room_admin";
  return (
    <Screen
      title="Expenses"
      subtitle="Everything you’ve shared, in one place."
      loading={result.loading}
      refresh={result.refresh}
    >
      <RoomSwitch />
      <View style={styles.row}><Button title="Shared" secondary onPress={() => { setSearch(""); setPage(1); }} /><Button title="Personal" secondary onPress={() => router.push("/personal")} /><Button title="Settlements" secondary onPress={() => router.push("/payments")} /></View>
      <ErrorMessage error={error || result.error} />
      <Button
        title="Add shared expense"
        icon={<Plus size={18} color={colors.surface} strokeWidth={2.5} />}
        disabled={!room || room.status === "archived"}
        onPress={() => router.push("/expense")}
      />
      <Input
        label="Search expenses"
        value={search}
        onChangeText={(v) => {
          setSearch(v);
          setPage(1);
        }}
      />
      <Button title={filtersOpen ? "Hide filters" : "Filter expenses"} secondary onPress={() => setFiltersOpen(!filtersOpen)} />
      {filtersOpen && <><Select label="Category filter" value={category} onChange={value => { setCategory(value); setPage(1); }} options={[{ value: "", label: "All categories" }, ...(categories.data?.items || []).map(item => ({ value: item.id, label: item.name }))]} />
      <Select label="Member share" value={memberId} onChange={value => { setMemberId(value); setPage(1); }} options={[{ value: "", label: "All members" }, ...(room?.members || []).map(member => ({ value: member.user_id, label: member.display_name || "Former member" }))]} />
      <Select label="Paid by" value={paidBy} onChange={value => { setPaidBy(value); setPage(1); }} options={[{ value: "", label: "All payers" }, ...(room?.members || []).map(member => ({ value: member.user_id, label: member.display_name || "Former member" }))]} />
      <Select label="Status" value={status} onChange={value => { setStatus(value); setPage(1); }} options={[{ value: "", label: "All statuses" }, { value: "posted", label: "Posted" }, { value: "reversed", label: "Reversed" }]} />
      <Input label="From date (YYYY-MM-DD, optional)" value={from} onChangeText={value => { setFrom(value); setPage(1); }} />
      <Input label="To date (YYYY-MM-DD, optional)" value={to} onChangeText={value => { setTo(value); setPage(1); }} />
      <Button title="Clear filters" secondary onPress={() => { setCategory(""); setMemberId(""); setPaidBy(""); setStatus(""); setFrom(""); setTo(""); setPage(1); }} /></>}
      {result.data?.items.map((x) => (
        <Card key={x.id}>
          <Pressable accessibilityRole="button" accessibilityLabel={`View ${x.description}`} onPress={() => router.push({ pathname: "/expense-detail", params: { expenseId: x.id, roomId: room!.id } })} style={styles.row}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text numberOfLines={2} style={styles.heading}>
                {x.description}
              </Text>
              <Text style={styles.statLabel}>
                {x.expense_date} · {x.splits.length} people · {x.split_type}
              </Text>
            </View>
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              style={styles.listAmount}
            >
              {money(x.total_paise)}
            </Text>
          </Pressable>
          <Text style={styles.subtitle}>Paid by {room?.members.find(member => member.user_id === x.paid_by)?.display_name || "Former member"}</Text>
          <View style={styles.row}>
            <Badge
              label={x.status}
              tone={x.status === "posted" ? "success" : "danger"}
            />
          </View>
          {x.status === "posted" &&
            room?.status === "active" &&
            (admin || x.created_by === user?.id) && (
              <Button
                secondary
                icon={<RotateCcw size={15} color={colors.tealDark} />}
                title="Reverse"
                onPress={() =>
                  router.push({
                    pathname: "/expense",
                    params: { reverse: x.id },
                  })
                }
              />
            )}
        </Card>
      ))}
      {!result.loading && !result.data?.items.length && (
        <Empty message="No shared expenses found." />
      )}
      <View style={styles.row}>
        <Button
          secondary
          title="Previous"
          disabled={page === 1}
          onPress={() => setPage((p) => p - 1)}
        />
        <Text style={styles.statLabel}>Page {page}</Text>
        <Button
          secondary
          title="Next"
          disabled={page * 20 >= (result.data?.total || 0)}
          onPress={() => setPage((p) => p + 1)}
        />
      </View>
      <Button
        secondary
        title="Open my personal expenses"
        onPress={() => router.push("/personal")}
      />
    </Screen>
  );
}
