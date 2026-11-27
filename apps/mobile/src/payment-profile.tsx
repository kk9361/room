import { useState } from "react";
import { Text, Switch, View } from "react-native";
import { api, type PaymentProfile } from "./api";
import { useResource } from "./hooks";
import { Button, Card, Input, ErrorMessage, styles } from "./ui";
export function PaymentDetails() {
  const result = useResource<PaymentProfile>("/users/me/payment-profile");
  const [open, setOpen] = useState(false), [upi, setUpi] = useState(""), [name, setName] = useState("");
  const [confirmed, setConfirmed] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  return <Card><Text style={styles.heading}>My UPI receiving details</Text><Text style={styles.subtitle}>{result.data?.upi_id || "No UPI ID saved"} · {result.data?.verification_status === "owner_confirmed" ? "Confirmed by you; bank verification unavailable" : "Not configured"}</Text><Button title={open ? "Close payment settings" : "Edit UPI details"} secondary onPress={() => { if (!open) { setUpi(result.data?.upi_id || ""); setName(result.data?.account_name || ""); setConfirmed(false); } setOpen(!open); }} />
    {open && <><Input label="Your UPI ID" value={upi} onChangeText={setUpi} autoCapitalize="none" autoCorrect={false} /><Input label="Name on receiving account" value={name} onChangeText={setName} /><View style={styles.row}><Text style={[styles.subtitle, { flex: 1 }]}>I confirm this is my UPI ID and the receiving account belongs to me.</Text><Switch accessibilityLabel="Confirm my UPI ownership" value={confirmed} onValueChange={setConfirmed} /></View><Button title={busy ? "Saving…" : "Save payment details"} disabled={!confirmed || busy} onPress={async () => { setBusy(true); setMessage(""); try { await api("/users/me/payment-profile", { method: "PUT", body: JSON.stringify({ upi_id: upi, account_name: name, confirmation: "I CONFIRM THIS IS MY UPI ID" }) }); result.refresh(); setMessage("Payment details saved."); setOpen(false); } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); } }} /></>}
    {!!message && <Text accessibilityLiveRegion="polite" style={styles.subtitle}>{message}</Text>}<ErrorMessage error={result.error} />
  </Card>;
}
