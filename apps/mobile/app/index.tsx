import { useState } from "react";
import { View, Text, Pressable, ActivityIndicator } from "react-native";
import { randomUUID } from "expo-crypto";
import { Redirect } from "expo-router";
import { post, changePassword } from "../src/api";
import { useSession } from "../src/session";
import { Screen, Card, Input, Button, ErrorMessage, colors, styles } from "../src/ui";
export default function Login() {
  const session = useSession();
  const [register, setRegister] = useState(false),
    [recovering, setRecovering] = useState(false),
    [identifier, setIdentifier] = useState(""),
    [password, setPassword] = useState(""),
    [display, setDisplay] = useState(""),
    [email, setEmail] = useState("");
  const [next, setNext] = useState(""),
    [confirm, setConfirm] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  if (session.loading)
    return (
      <Screen title="RoomMate Ledger">
        <ActivityIndicator />
      </Screen>
    );
  if (session.user && !session.user.must_change_password)
    return <Redirect href="/(tabs)" />;
  const forced = session.user?.must_change_password;
  return (
    <Screen title="RoomMate Ledger" subtitle="Shared fairly. Settled simply.">
      <View style={{ height: 18 }} />
      <Card>
        <Text style={styles.title}>
          {forced
            ? "Secure your account."
            : register
              ? "Make yourself at home."
              : "Welcome back."}
        </Text>
        <Text style={styles.subtitle}>
          {forced
            ? "Change your temporary password before continuing."
            : recovering
              ? "We’ll email you a secure, one-time reset link."
              : register
                ? "Use your email to sign in. Your name can match another roommate."
                : "Your household expenses, all in one place."}
        </Text>
        <ErrorMessage error={error || session.error} />
        {!!notice && <Text accessibilityRole="alert" style={[styles.subtitle, { color: colors.success }]}>{notice}</Text>}
        {!forced && (
          <>
            <Input
              label={register || recovering ? "Email address" : "Username or email"}
              value={register || recovering ? email : identifier}
              onChangeText={register || recovering ? setEmail : setIdentifier}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType={register || recovering ? "email-address" : "default"}
              autoComplete={register ? "email" : recovering ? "email" : "username"}
            />
            {register && (
              <Input
                label="Your name"
                value={display}
                onChangeText={setDisplay}
                autoComplete="name"
              />
            )}
          </>
        )}
        {!recovering && <Input
          label={forced ? "Current password" : "Password"}
          secureTextEntry
          value={password}
          onChangeText={setPassword}
          autoComplete={register ? "new-password" : "current-password"}
        />}
        {forced && (
          <>
            <Input
              label="New password (at least 6 characters)"
              secureTextEntry
              value={next}
              onChangeText={setNext}
              autoComplete="new-password"
            />
            <Input
              label="Confirm new password"
              secureTextEntry
              value={confirm}
              onChangeText={setConfirm}
              autoComplete="new-password"
            />
          </>
        )}
        <Button
          disabled={busy || (register && password.length < 6) || (forced && next.length < 6)}
          title={
            busy
              ? "Please wait…"
              : forced
                ? "Change password"
                : recovering
                  ? "Send reset link"
                  : register
                    ? "Create account"
                    : "Sign in"
          }
          onPress={async () => {
            setError("");
              setNotice("");
            setBusy(true);
            try {
              if (forced) {
                if (next.length < 6) throw new Error("Use at least 6 characters for your new password.");
                if (next !== confirm)
                  throw new Error("Passwords do not match.");
                session.setUser(await changePassword(password, next));
                } else if (recovering) {
                  const result = await post<{ message: string }>("/auth/forgot-password", { email: email.trim() });
                  setNotice(result.message + " Check your email, then open the link in your browser to finish resetting your password.");
                } else {
                  if (register && password.length < 6) throw new Error("Use at least 6 characters for your password.");
                  if (register) {
                  await post("/auth/register", {
                      username: `member_${randomUUID().replaceAll("-", "").slice(0, 12)}`,
                    display_name: display,
                    password,
                      email: email.trim(),
                  });
                    await session.login(email.trim(), password);
                  } else {
                    await session.login(identifier, password);
                  }
              }
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
        {!forced && !recovering && !register && (
          <Button
            secondary
            title="Forgot password?"
            onPress={() => {
              setRecovering(true);
              setRegister(false);
              setEmail(identifier.includes("@") ? identifier : "");
              setError("");
              setNotice("");
            }}
          />
        )}
        {!forced && <Button
          secondary
          title={recovering ? "Back to sign in" : register ? "Already have an account? Sign in" : "New here? Create an account"}
          onPress={() => {
            if (recovering) {
              setRecovering(false);
              setRegister(false);
              setIdentifier(email);
            } else {
              setRegister((value) => !value);
              setRecovering(false);
            }
            setError("");
            setNotice("");
          }}
        />}
        <Text style={styles.subtitle}>
          Personal expenses stay private. Password reset links expire after 30 minutes.
        </Text>
      </Card>
    </Screen>
  );
}
