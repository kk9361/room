"""Emulator E2E with a disposable API and separate no-transfer UPI Intent fixture.

Never runs against production, a physical device, or the production APK.
Run --seed-only before starting the emulator if this computer has limited RAM.
"""

import argparse
import hashlib
import json
import os
import re
import secrets
import shlex
import subprocess
import time
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from urllib.parse import urlencode, urlsplit

import httpx

ROOT = Path(__file__).resolve().parents[1]
ARTIFACTS = ROOT / "artifacts"
FIXTURE = ARTIFACTS / "android-workflow-fixture.json"
PACKAGE = "com.roommate.ledger"


class Api:
    def __init__(self, base):
        assert urlsplit(base).hostname in ("127.0.0.1", "localhost"), (
            "Only a loopback QA API is permitted"
        )
        self.http = httpx.Client(base_url=base.rstrip("/") + "/", timeout=30)
        ready = self.http.get("health/ready").json()
        assert ready["status"] == "ready" and ready["database"].startswith(
            ("qa_", "test_")
        ), "Refuse application databases"

    def call(self, method, path, actor=None, body=None, key=None):
        headers = {"Authorization": "Bearer " + actor["access_token"]} if actor else {}
        if method == "POST":
            headers["Idempotency-Key"] = key or secrets.token_hex(16)
        response = self.http.request(
            method, path.lstrip("/"), headers=headers, json=body
        )
        assert response.is_success, f"QA API {method} {path}: {response.status_code}"
        return response.json()

    def login(self, account):
        return self.call(
            "POST",
            "auth/login",
            body={
                "identifier": account["email"],
                "password": account["password"],
                "client": "mobile",
            },
        )


def seed(api):
    suffix = secrets.token_hex(3)
    people, tokens = [], []
    for index, name in enumerate(("QA Receiver", "QA Payer", "QA Third", "QA Fourth")):
        account = {
            "email": f"qa{suffix}{index}@example.test",
            "password": "WorkflowQA!2345",
            "display_name": name,
        }
        api.call("POST", "auth/register", body=account)
        person = api.login(account)
        people.append({**account, "id": person["user"]["id"]})
        tokens.append(person)
    room = api.call("POST", "rooms", tokens[0], {"name": "UPI Workflow QA " + suffix})
    root = f"rooms/{room['id']}"
    for person, token in zip(people[1:], tokens[1:], strict=True):
        invitation = api.call(
            "POST",
            root + "/invitations",
            tokens[0],
            {"email_or_username": person["email"]},
        )
        api.call("POST", "invitations/accept", token, {"token": invitation["token"]})
    api.call(
        "POST",
        root + "/expenses",
        tokens[0],
        {
            "description": "QA four-member shared meal",
            "total_paise": 33800,
            "expense_date": "2026-11-16",
            "paid_by": people[0]["id"],
            "participants": [p["id"] for p in people],
        },
    )
    api.call(
        "PUT",
        "users/me/payment-profile",
        tokens[0],
        {
            "upi_id": "qa-receiver@bank",
            "account_name": people[0]["display_name"],
            "confirmation": "I CONFIRM THIS IS MY UPI ID",
        },
    )
    FIXTURE.write_text(
        json.dumps(
            {"api": str(api.http.base_url), "room": room, "people": people}, indent=2
        ),
        encoding="utf-8",
    )
    print(
        "Seeded isolated four-member QA ledger. No production data or credentials used.",
        flush=True,
    )


class Android:
    def __init__(self, serial):
        assert serial.startswith("emulator-"), (
            "Physical devices are deliberately excluded"
        )
        self.serial = serial
        self.adb = str(
            Path(os.environ["LOCALAPPDATA"]) / "Android/Sdk/platform-tools/adb.exe"
        )
        self.nodes = []

    def call(self, *args, binary=False):
        result = subprocess.run(
            [self.adb, "-s", self.serial, *args],
            capture_output=True,
            timeout=120 if args and args[0] == "install" else 45,
            check=True,
        )
        return (
            result.stdout if binary else result.stdout.decode("utf-8", errors="replace")
        )

    def dump(self):
        for _ in range(4):
            self.call(
                "shell",
                "uiautomator",
                "dump",
                "--compressed",
                "/sdcard/roommate-qa.xml",
            )
            xml = self.call("exec-out", "cat", "/sdcard/roommate-qa.xml")
            start = xml.find("<?xml")
            if start >= 0:
                self.nodes = list(ET.fromstring(xml[start:]).iter("node"))
                return self.nodes
            time.sleep(1)
        raise AssertionError("UIAutomator did not produce a hierarchy after startup")

    def locate(self, text, contains=False, enabled=False):
        # Prefer the actual input/button accessibility label over its static caption.
        expected = text.casefold()
        for attribute in ("content-desc", "text"):
            for node in self.nodes:
                value = node.get(attribute, "").casefold()
                if (enabled and node.get("enabled") == "false") or not (
                    expected in value if contains else value == expected
                ):
                    continue
                coords = list(map(int, re.findall(r"\d+", node.get("bounds", ""))))
                if len(coords) == 4 and coords[2] > coords[0] and coords[3] > coords[1]:
                    return coords
        return None

    def tap_bounds(self, bounds):
        self.call(
            "shell",
            "input",
            "tap",
            str((bounds[0] + bounds[2]) // 2),
            str((bounds[1] + bounds[3]) // 2),
        )

    def dismiss_notice(self):
        system_dialog = self.locate("Bluetooth keeps stopping") or self.locate(
            "System UI isn't responding"
        )
        if system_dialog and self.locate("Close app"):
            self.tap_bounds(self.locate("Close app"))
            time.sleep(0.5)
            self.dump()
        if self.locate("Later") and (
            self.locate("Payment update") or self.locate("Announcement")
        ):
            self.tap_bounds(self.locate("Later"))
            time.sleep(0.5)
            self.dump()

    def tap(self, text, contains=False, *, press=True):
        for index in range(16):
            self.dump()
            self.dismiss_notice()
            bounds = self.locate(text, contains, enabled=True)
            if bounds:
                if press:
                    self.tap_bounds(bounds)
                time.sleep(0.7)
                return
            if index < 2:
                time.sleep(1)
            else:
                self.call(
                    "shell",
                    "input",
                    "swipe",
                    "500",
                    "1400" if index < 10 else "500",
                    "500",
                    "500" if index < 10 else "1400",
                    "400",
                )
        visible = [
            n.get("text") or n.get("content-desc")
            for n in self.nodes
            if n.get("text") or n.get("content-desc")
        ]
        raise AssertionError(
            f"Android control not found: {text}; visible: {visible[:24]}"
        )

    def tap_last(self, text):
        """Tap the last matching button when an inline confirmation duplicates its action label."""
        self.dump()
        matches = [
            node
            for node in self.nodes
            if node.get("class") == "android.widget.Button"
            and node.get("enabled") != "false"
            and (node.get("content-desc") or node.get("text")) == text
        ]
        if not matches:
            raise AssertionError(f"Android button not found: {text}")
        coords = list(map(int, re.findall(r"\d+", matches[-1].get("bounds", ""))))
        if len(coords) != 4:
            raise AssertionError(f"Android button has invalid bounds: {text}")
        self.tap_bounds(coords)
        time.sleep(0.7)

    def wait(self, text, contains=False, timeout=75):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            self.dump()
            self.dismiss_notice()
            if self.locate(text, contains):
                return
            time.sleep(1)
        raise AssertionError("Android screen not reached: " + text)

    def enter(self, label, value):
        self.tap(label)
        # Ctrl+A is ignored by some Android decimal keyboards. Move to the end
        # and clear a generously sized tail before typing into prefilled forms.
        self.call("shell", "input", "keyevent", "123")
        self.call("shell", "input", "keyevent", *(["67"] * 64))
        # Prefer one quick text event; some numeric keyboards drop burst input,
        # so fall back to paced characters only if verification detects loss.
        self.call("shell", "input", "text", shlex.quote(value.replace(" ", "%s")))
        time.sleep(0.6)
        self.dump()
        field = next(
            n
            for n in self.nodes
            if n.get("content-desc") == label
            and n.get("class") == "android.widget.EditText"
        )
        if field.get("password") != "true" and field.get("text") != value:
            self.call("shell", "input", "keyevent", "123")
            self.call("shell", "input", "keyevent", *( ["67"] * 64))
            for character in value:
                self.call("shell", "input", "text", shlex.quote(character.replace(" ", "%s")))
                time.sleep(0.04)
            time.sleep(0.6)
            self.dump()
            field = next(
                n
                for n in self.nodes
                if n.get("content-desc") == label
                and n.get("class") == "android.widget.EditText"
            )
            assert field.get("text") == value, "Synthetic input was truncated: " + label
        ime = self.call("shell", "dumpsys", "input_method")
        if re.search(r"(?:mInputShown|mIsInputViewShown|isInputViewShown)=true", ime):
            self.call("shell", "input", "keyevent", "4")

    def route(self, path, **params):
        uri = "roommate-ledger:///" + path + ("?" + urlencode(params) if params else "")
        self.call(
            "shell",
            "am",
            "start",
            "-a",
            "android.intent.action.VIEW",
            "-d",
            shlex.quote(uri),
            PACKAGE,
        )
        time.sleep(1)

    def capture(self, name):
        (ARTIFACTS / ("android-workflow-" + name + ".png")).write_bytes(
            self.call("exec-out", "screencap", "-p", binary=True)
        )

    def login(self, account):
        self.wait("Username or email")
        self.enter("Username or email", account["email"])
        self.enter("Password", account["password"])
        self.tap("Sign in")
        self.wait("Current household")

    def logout(self):
        self.route("profile")
        self.tap("Sign out")
        self.wait("Username or email")
        # A protected deep link must not reopen the previous member's data.
        self.route("member-balances")
        self.wait("Username or email")


def run(api, device, fixture):
    for _ in range(90):
        try:
            if device.call("shell", "getprop", "sys.boot_completed").strip() == "1":
                break
        except subprocess.SubprocessError:
            pass  # ADB can be offline briefly during a cold emulator boot.
        time.sleep(2)
    else:
        raise AssertionError("Android did not finish booting")
    device.dump()
    for _ in range(3):
        if not device.locate("System UI isn't responding"):
            break
        close_app = device.locate("Close app")
        if close_app:
            device.tap_bounds(close_app)
            time.sleep(2)
            device.dump()
    device.call("shell", "input", "keyevent", "82")
    # The API 34 image's virtual Wi-Fi can shadow its working Ethernet route.
    device.call("shell", "svc", "wifi", "disable")
    device.call("shell", "svc", "data", "enable")
    time.sleep(5)
    device.call("shell", "wm", "size", "720x1800")
    device.call("shell", "wm", "density", "320")
    for setting in (
        "window_animation_scale",
        "transition_animation_scale",
        "animator_duration_scale",
    ):
        device.call("shell", "settings", "put", "global", setting, "0")
    # The headless QA image needs no Bluetooth; stop its boot-time ANR dialog
    # from obscuring the application while testing on a low-memory host.
    device.call("shell", "settings", "put", "global", "bluetooth_on", "0")
    try:
        bluetooth_installed = "package:" in device.call(
            "shell", "pm", "path", "com.google.android.bluetooth"
        )
    except subprocess.CalledProcessError:
        bluetooth_installed = False
    if bluetooth_installed:
        device.call(
            "shell", "pm", "disable-user", "--user", "0", "com.google.android.bluetooth"
        )
        device.call("shell", "am", "force-stop", "com.google.android.bluetooth")
    apk = ARTIFACTS / "RoomMate-Ledger-QA.apk"
    with zipfile.ZipFile(apk) as archive:
        assert any(
            b"http://10.0.2.2:8100/api/v1" in archive.read(name)
            for name in archive.namelist()
            if name.startswith("assets/") and not name.endswith("/")
        ), "Refuse an APK without the isolated QA API address"
    device.call("install", "-r", str(apk))
    device.call("install", "-r", str(ARTIFACTS / "upi-fixture/upi-test-bank.apk"))
    device.call("shell", "pm", "clear", PACKAGE)
    device.call(
        "shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "1"
    )
    device.call(
        "shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1"
    )
    receiver, payer, third, _ = fixture["people"]
    receiver_token, payer_token = api.login(receiver), api.login(payer)
    room_id = fixture["room"]["id"]
    root = f"rooms/{room_id}"

    print("Android QA: receiver creates the request", flush=True)
    device.login(receiver)
    device.route("request-money", roomId=room_id, memberId=payer["id"])
    device.wait("Request amount (₹)")
    device.enter("Request amount (₹)", "50")
    device.enter("Reason or note (optional)", "QA match")
    device.capture("01-request-money")
    device.tap("Send request")
    device.wait("Request details")
    request = api.call("GET", root + "/payment-requests", receiver_token)["items"][0]
    assert request["amount_paise"] == 5000
    device.capture("03-request-details")
    device.logout()
    print("Android QA: payer receives request and opens generic UPI", flush=True)
    device.login(payer)
    device.route("incoming-requests", roomId=room_id)
    device.wait("Received requests")
    device.capture("02-incoming-requests")
    device.tap("Open request " + request["id"])
    device.tap("Accept request")
    device.tap("Pay up to ₹50.00")
    device.wait("Prepare UPI payment")
    device.tap("Prepare UPI payment")
    device.wait("Open UPI apps")
    attempt = api.call("GET", root + "/payment-attempts", payer_token)["items"][0]
    assert (
        attempt["payment_request_id"] == request["id"]
        and attempt["amount_paise"] == 5000
    )
    device.capture("04-upi-handoff")
    device.tap("Open UPI apps")
    device.wait("UPI test handoff")
    device.wait("Amount: 50.00")
    device.wait("UPI: qa-receiver@bank")
    device.wait("Reference: " + attempt["reference"])
    assert (
        api.call("GET", root + f"/payment-requests/{request['id']}", payer_token)[
            "payer_position"
        ]["net_paise"]
        == -8450
    )
    device.tap("Return to RoomMate")
    device.wait("Payment verification")
    print("Android QA: sender submits UTR, balance must remain unchanged", flush=True)
    device.enter("UTR / transaction reference", "QA8450PAY5000")
    device.tap("Submit UTR for verification")
    device.wait("Awaiting recipient confirmation. The balance has not changed.")
    detail = api.call("GET", root + f"/payment-requests/{request['id']}", payer_token)
    assert (
        detail["paid_paise"] == 0
        and detail["pending_paise"] == 5000
        and detail["payer_position"]["net_paise"] == -8450
    )
    settlement = detail["settlements"][0]
    device.capture("05-payment-verification")
    device.logout()
    print("Android QA: receiver confirms exact receipt", flush=True)
    device.login(receiver)
    device.route("payment-verification", roomId=room_id, settlementId=settlement["id"])
    device.tap("Confirm money received")
    device.tap("Confirm receipt")
    device.wait("Settlement confirmed")
    device.capture("06-settlement-success")
    final = api.call("GET", root + f"/payment-requests/{request['id']}", receiver_token)
    assert (
        final["paid_paise"] == 5000
        and final["status"] == "completed"
        and final["payer_position"]["net_paise"] == -3450
    )
    balances = api.call("GET", root + "/balances", receiver_token)["items"]
    assert (
        next(x["net_paise"] for x in balances if x["user_id"] == third["id"]) == -8450
    )
    device.logout()
    print("Android QA: payer checks updated balance and history", flush=True)
    device.login(payer)
    device.route("member-balances", roomId=room_id)
    device.wait("You owe ₹34.50")
    device.capture("07-member-wise-balance")
    device.tap("Settlement history")
    device.wait("Confirmed by recipient")
    device.capture("08-settlement-history")
    history = api.call("GET", root + "/payment-history", payer_token)
    assert history["total"] == 1
    device.call("shell", "input", "keyevent", "4")
    device.wait("Member-wise balance")
    report = {
        "status": "passed",
        "screens": 8,
        "before_paise": 8450,
        "pending_paise": 8450,
        "after_paise": 3450,
        "payment_paise": 5000,
        "other_member_paise": 8450,
        "upi_handler": "emulator-only no-transfer fixture",
        "bank_transfer_tested": False,
        "logout_and_protected_deep_link": "passed for both participants",
        "apk_sha256": hashlib.sha256(apk.read_bytes()).hexdigest(),
    }
    (ARTIFACTS / "android-workflow-results.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )
    print(json.dumps(report), flush=True)


def run_direct(api, device, fixture):
    """Continue after the eight-screen test, with the payer still signed in."""
    core = json.loads((ARTIFACTS / "android-workflow-results.json").read_text("utf-8"))
    assert core["status"] == "passed"
    receiver, payer, third, _ = fixture["people"]
    receiver_token, payer_token = api.login(receiver), api.login(payer)
    root = f"rooms/{fixture['room']['id']}"
    room_id = fixture["room"]["id"]

    def position():
        items = api.call("GET", root + "/balances", payer_token)["items"]
        assert (
            next(x["net_paise"] for x in items if x["user_id"] == third["id"]) == -8450
        )
        return next(x["net_paise"] for x in items if x["user_id"] == payer["id"])

    def prepare():
        device.route("upi-handoff", roomId=room_id, toUserId=receiver["id"])
        device.wait("Payment amount (₹)")
        device.enter("Payment amount (₹)", "10")
        device.tap("Prepare UPI payment")
        device.wait("Open UPI apps")
        attempt = api.call("GET", root + "/payment-attempts", payer_token)["items"][0]
        assert attempt["amount_paise"] == 1000 and not attempt.get("payment_request_id")
        return attempt

    assert position() == -3450, "Run the core workflow on a fresh fixture first"
    print("Android QA: direct UPI cancellation and sender-reported failure", flush=True)
    cancelled = prepare()
    device.tap("Cancel this attempt")
    device.wait("Cancelled")
    assert (
        api.call("GET", root + f"/payment-attempts/{cancelled['id']}", payer_token)[
            "effective_status"
        ]
        == "cancelled"
    )
    device.capture("09-direct-cancelled")
    failed = prepare()
    device.tap("Already paid? Enter UTR")
    device.enter("Failure reason (only if no money was transferred)", "QA no transfer")
    device.tap("Report failed payment")
    device.tap("Failure reported by sender", press=False)
    device.wait("Failure reported by sender")
    assert (
        api.call("GET", root + f"/payment-attempts/{failed['id']}", receiver_token)[
            "effective_status"
        ]
        == "failed"
    )
    assert position() == -3450
    device.capture("10-direct-failed")

    print(
        "Android QA: direct UPI intent, duplicate UTR and recipient review", flush=True
    )
    direct = prepare()
    device.tap("Open UPI apps")
    device.wait("UPI test handoff")
    device.wait("Amount: 10.00")
    device.wait("Reference: " + direct["reference"])
    device.tap("Return to RoomMate")
    device.wait("Payment verification")
    device.enter("UTR / transaction reference", "QA8450PAY5000")
    device.tap("Submit UTR for verification")
    device.wait("A record with these details already exists")
    assert not api.call("GET", root + f"/payment-attempts/{direct['id']}", payer_token)[
        "settlement"
    ]
    device.capture("11-duplicate-utr-blocked")
    device.enter("UTR / transaction reference", "QADIRECT1000")
    device.tap("Submit UTR for verification")
    device.wait("Awaiting recipient confirmation. The balance has not changed.")
    payment = api.call("GET", root + f"/payment-attempts/{direct['id']}", payer_token)[
        "settlement"
    ]
    assert payment["status"] == "pending" and not payment.get("payment_request_id")
    assert position() == -3450
    device.logout()
    device.login(receiver)
    device.route("payment-verification", roomId=room_id, settlementId=payment["id"])
    for _ in range(3):
        device.call("shell", "input", "swipe", "500", "1500", "500", "500", "400")
    device.tap("Confirm money received")
    for _ in range(3):
        device.call("shell", "input", "swipe", "500", "1500", "500", "500", "400")
    device.tap("Confirm receipt")
    device.wait("Settlement confirmed")
    assert position() == -2450
    device.capture("12-direct-confirmed")

    print("Android QA: two-party correction through both members' screens", flush=True)
    device.tap("View settlement record")
    for _ in range(3):
        device.call("shell", "input", "swipe", "500", "1500", "500", "500", "400")
    device.enter("Reason to request a correction", "QA correction review")
    device.tap("Request settlement reversal")
    device.tap("A reversal is awaiting the other member.", contains=True, press=False)
    device.wait("A reversal is awaiting the other member.", contains=True)
    requested = api.call("GET", root + f"/settlements/{payment['id']}", receiver_token)
    assert requested["reversal"]["status"] == "requested" and position() == -2450
    device.logout()
    device.login(payer)
    device.route("payment-verification", roomId=room_id, settlementId=payment["id"])
    for _ in range(3):
        device.call("shell", "input", "swipe", "500", "1500", "500", "500", "400")
    device.tap("Approve reversal")
    device.tap_last("Approve reversal")
    for _ in range(15):
        final = api.call("GET", root + f"/settlements/{payment['id']}", payer_token)
        if final["status"] == "reversed":
            break
        time.sleep(1)
    assert (
        final["status"] == "reversed"
        and final["reversal_history"][0]["status"] == "confirmed"
    )
    assert position() == -3450
    requests = api.call("GET", root + "/payment-requests", payer_token)["items"]
    assert len(requests) == 1 and requests[0]["paid_paise"] == 5000
    device.route("settlement-history", roomId=room_id)
    device.tap("View payment " + payment["id"])
    device.wait("Reversed by both members")
    device.capture("13-direct-reversed")
    device.route("member-balances", roomId=room_id)
    device.wait("You owe ₹34.50")
    device.capture("14-direct-final-balance")
    report = {
        "status": "passed",
        "direct_payment_paise": 1000,
        "pending_debt_paise": 3450,
        "confirmed_debt_paise": 2450,
        "reversed_debt_paise": 3450,
        "cancelled_and_failed_attempts": "no balance change",
        "duplicate_utr": "blocked in Android UI",
        "original_request_paid_paise": 5000,
        "other_member_debt_paise": 8450,
        "bank_transfer_tested": False,
    }
    (ARTIFACTS / "android-direct-results.json").write_text(
        json.dumps(report, indent=2), encoding="utf-8"
    )
    print(json.dumps(report), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", default="http://127.0.0.1:8100/api/v1")
    parser.add_argument("--serial", default="emulator-5554")
    parser.add_argument("--seed-only", action="store_true")
    parser.add_argument("--direct-only", action="store_true")
    args = parser.parse_args()
    api = Api(args.api)
    if args.seed_only:
        seed(api)
    else:
        fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
        assert fixture["api"].rstrip("/") == args.api.rstrip("/")
        device = Android(args.serial)
        try:
            if args.direct_only:
                run_direct(api, device, fixture)
            else:
                run(api, device, fixture)
        except (AssertionError, subprocess.SubprocessError):
            try:
                device.capture("failure")
            except subprocess.SubprocessError:
                pass
            raise


if __name__ == "__main__":
    main()
