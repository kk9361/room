# Mobile profile photos, room chat, and notifications

- Passwords can be 6–128 characters for registration, password changes, and resets. Existing passwords continue to work.
- Profile photos are cropped and compressed to a small JPEG, stored with the user record in MongoDB, and shown only to signed-in household members.
- Room chat is persisted in MongoDB, limited to active members, and refreshes on a five-second interval. New messages create in-app notifications and Expo push messages for enabled devices.
- Android asks for notification permission after the first successful sign-in. A denied permission does not block ledger use; Android system settings can re-enable it.

## Push delivery setup

Push tokens require a linked Expo/EAS project and valid Android FCM v1 credentials for that project. The project ID is public configuration, not a secret. After linking the mobile app, set `EXPO_PUBLIC_EAS_PROJECT_ID` in the local build environment or the EAS build environment. Configure the Android FCM v1 service-account credentials using EAS credentials. Do not put the service-account JSON or private keys in the repository or `EXPO_PUBLIC_*` variables.

Deploy the FastAPI source with the existing Render service before using chat, profile-photo upload, push-token registration, or six-character passwords against production. The currently published backend must include the `/rooms/{room_id}/chat`, `/users/me/avatar`, and `/notifications/push-token` routes.
