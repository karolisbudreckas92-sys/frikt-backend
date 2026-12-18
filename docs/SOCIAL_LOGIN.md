# Sign in with Apple / Google + simpler sign-up

Goal: signing up and logging in with **one tap**, like Sendit or NGL.
The backend is already done (branch `claude/social-login`). Two parts are left: **settings in Apple/Google (Karolis)** and **the buttons in the app (Emergent)**.

Everyone starts with a generated nickname (e.g. `Willow482`) and can change it in **Profile → Edit profile** (already exists).

---

## 1. Backend (done)

| Method | Route | Body | Response |
|---|---|---|---|
| POST | `/api/auth/apple` | `{ "identity_token": "<identityToken from Apple>" }` | Same as `/auth/login`: `{ access_token, token_type, user }` |
| POST | `/api/auth/google` | `{ "id_token": "<idToken from Google>" }` | Same as `/auth/login` |

- Verifies the Apple/Google signature, the expiry date, and that the token belongs to **our** app.
- If the person already has an account with that same email (verified by Apple/Google), it **links** to it. No duplicate accounts.
- If it's new: it creates the account with a nickname. The real name is not requested.
- Errors (show `detail`): 401 invalid token, 400 no verified email, 403 suspended account, 503 sign-in not configured yet.
- `/api/auth/register` no longer requires `name`: only `email` + `password`.
- Accounts created with Apple/Google have no password. If someone tries to log in with a password, they get a clear message ("This account uses Apple sign-in…").

Railway variables:
- `APPLE_AUDIENCES` (optional; default `com.frikt.app`, the iOS bundle id).
- `GOOGLE_CLIENT_IDS`: comma-separated Google OAuth client ids. **Required for Google.** See step 2.

---

## 2. Settings (Karolis)

### Apple
1. In **developer.apple.com → Certificates, Identifiers & Profiles → Identifiers**, open `com.frikt.app` and turn on **Sign In with Apple**. EAS can also turn it on by itself during the build if `usesAppleSignIn` is in `app.json`.
2. Nothing else needs to be done in Railway: the default value already matches.

### Google
In **console.cloud.google.com** (a project for Frikt):
1. **OAuth consent screen**: type *External*, name "Frikt", support email and the privacy URL `https://frikt.com/privacy`.
2. **Credentials → Create credentials → OAuth client ID**, three times:
   - **Web application** (name "Frikt web"). Its id is the `webClientId` the app uses.
   - **iOS**, with bundle id `com.frikt.app`.
   - **Android**, with package `au.path.gro` and the **SHA-1** of the signing certificate. Add two Android clients: the SHA-1 from **Google Play Console → App integrity → App signing key certificate** and the one from **EAS** (`eas credentials` → Android → keystore).
3. In **Railway → frikt-backend → Variables**, add:
   `GOOGLE_CLIENT_IDS = <web client id>,<ios client id>`
   (the ids end in `.apps.googleusercontent.com`).

---

## 3. App (Emergent)

**Libraries** (they need a new native build):
- `expo-apple-authentication`. In `app.json`: `"ios": { "usesAppleSignIn": true }` and the `expo-apple-authentication` plugin.
- `@react-native-google-signin/google-signin`, with its config plugin in `app.json` (`iosUrlScheme` = the reversed iOS client id).

**Login and sign-up screens:**
1. At the top, the big buttons:
   - **"Continue with Apple"**, on iOS only (`AppleAuthentication.AppleAuthenticationButton`). Request the `EMAIL` scope. Send `credential.identityToken` to `POST /api/auth/apple`.
   - **"Continue with Google"** (iOS and Android). `GoogleSignin.configure({ webClientId, iosClientId })`, then `GoogleSignin.signIn()`. Send `idToken` to `POST /api/auth/google`.
   - With the response, do the same as with a normal login: store the token and the user in `AuthContext`, the same as `login()`.
2. Below, "or continue with email": email + password.
3. **Sign-up: remove the "Your name" field.** Send only `email` + `password` to `/api/auth/register`.
4. If the user cancels the Apple/Google window, show nothing (it's not an error).
5. Apple rule: if Google login exists, **Apple login has to exist on iOS** and look just as prominent.

**Profile:** the name can already be changed in *Edit profile*. Optionally, the first time, show a hint: "Your name is Willow482. You can change it here."

**Account without a password** (Apple/Google): on the "Change password" screen, if the backend returns 400 with "uses Apple or Google sign-in", show that message.

---

## 4. Turning on Google in the app (once the Google ids exist)

The Google button **only shows up when it's configured**. Until then the app only shows Apple (iOS) and email, and there's no risk of the app closing.

To turn it on:
1. In `frontend/app.json`, `iosUrlScheme` must be the **"iOS URL scheme"** that Google Cloud shows for the iOS client (`com.googleusercontent.apps.<numbers>-<letters>`). Done: it holds the real one now. It is not a secret (it ends up in the app's `Info.plist`). A build with a placeholder in it is rejected by Apple (ITMS-90158).
2. In **expo.dev → Frikt project → Environment variables** (for the `production` environment), add:
   - `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` = the Web client id
   - `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` = the iOS client id
3. In Railway, `GOOGLE_CLIENT_IDS` = `<web client id>,<ios client id>` (step 2).
4. New EAS build (these are native settings: an OTA update isn't enough).
