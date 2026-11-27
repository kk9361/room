import { useLocalSearchParams, useRouter } from "expo-router";
import { useSession } from "../../src/session";
import { useResource } from "../../src/hooks";
import { Outstanding, type BalanceSnapshot } from "../../src/outstanding";
import { Button, ErrorMessage, Screen } from "../../src/ui";
import { RoomSwitch } from "../../src/room-switch";
export default function OutstandingScreen() {
  const { mode } = useLocalSearchParams<{ mode: string }>();
  const { user, room } = useSession();
  const router = useRouter();
  const data = useResource<BalanceSnapshot>(room ? `/rooms/${room.id}/balances` : null);
  return <Screen title="Member-wise outstanding" subtitle={room?.name} loading={data.loading} refresh={data.refresh}>
    <Button title="Back" secondary onPress={() => router.canGoBack() ? router.back() : router.replace("/(tabs)")} />
    <RoomSwitch /><ErrorMessage error={data.error} />
    {data.data && user && <Outstanding data={data.data} userId={user.id} members={room?.members || []} mode={mode || "both"} showViewAll={false} />}
  </Screen>;
}
