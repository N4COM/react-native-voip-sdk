# react-native-voip-sdk

VoIP calling for React Native (Expo) apps on Android and iOS. The SDK
registers with a SIP server over WebSocket (JsSIP + WebRTC), shows calls in
the native phone UI (CallKit on iOS, ConnectionService and a full-screen
incoming-call screen on Android), and receives incoming calls through push
notifications while the app is in the background or killed.

The SDK is backend-agnostic: it never calls your API. Your app supplies the
SIP credentials and registers the push token with your backend through the
callbacks in [`VoipSdkConfig`](#starting-and-stopping-the-service).

This README describes the **self-managed** line (`1.x`). See
[Releases, tags and branches](#releases-tags-and-branches) for how the lines
and versions are organised.

## Installation

Add the SDK pinned to a release tag, never a branch:

```json
"react-native-voip-sdk": "github:N4COM/react-native-voip-sdk#v1.0.4"
```

Install the peer dependencies in the app:

| Package | Version |
|---|---|
| `react-native-webrtc` | `>=124.0.0` |
| `react-native-callkeep` | `github:N4COM/react-native-callkeep#v4.3.16-n4com.2` |
| `react-native-incoming-call` | `github:N4COM/react-native-incoming-call#v2.0.3-n4com.1` |
| `react-native-voip-push-notification` | `>=3.3.2` |
| `@react-native-firebase/app` | `>=21.7.1 <26.0.0` |
| `@react-native-firebase/messaging` | `>=21.7.1 <26.0.0` |
| `@react-native-async-storage/async-storage` | `>=1.0.0` |
| `react-native-background-timer` | `^2.4.1` |
| `react-native-incall-manager` | `>=4.2.0` |

`react-native-callkeep` and `react-native-incoming-call` must be the N4COM
forks listed above.

The app installs `react-native-webrtc` because it is a native module: only
one copy can be linked into the iOS and Android build. The SDK installs
`jssip` itself, since it is plain JavaScript, so the app does not need it.

If the app also uses `jssip` directly (for example to add its own listeners
to JsSIP's classes), it must share the SDK's copy, otherwise its code sees a
different JsSIP from the one handling the calls. Add `jssip` to the app and
point the SDK at it:

```json
"overrides": {
  "react-native-voip-sdk": {
    "jssip": "$jssip"
  }
}
```

## Native configuration (Expo)

The SDK ships a config plugin. Add it to `app.json`, together with the
plugins of its native dependencies:

```json
{
  "expo": {
    "ios": {
      "googleServicesFile": "./GoogleService-Info.plist",
      "infoPlist": {
        "NSMicrophoneUsageDescription": "…",
        "UIBackgroundModes": ["voip", "audio"]
      }
    },
    "android": {
      "googleServicesFile": "./google-services.json",
      "permissions": [
        "android.permission.RECORD_AUDIO",
        "android.permission.BLUETOOTH_CONNECT",
        "android.permission.POST_NOTIFICATIONS",
        "android.permission.READ_PHONE_STATE",
        "android.permission.READ_PHONE_NUMBERS",
        "android.permission.CALL_PHONE"
      ]
    },
    "plugins": [
      "react-native-voip-sdk",
      ["@config-plugins/react-native-webrtc", { "microphonePermission": "…" }],
      "@react-native-firebase/app",
      "@react-native-firebase/messaging"
    ]
  }
}
```

What the `react-native-voip-sdk` plugin changes at `expo prebuild`:

- **iOS**
  - Patches `AppDelegate` to register for PushKit VoIP pushes and report
    incoming calls to CallKit as soon as a push arrives (see
    [Push notifications](#push-notifications)).
  - Enables two WebRTC field trials that keep audio working after a call is
    put on hold and resumed (see [iOS implementation notes](#ios-implementation-notes)).
  - Adds `use_modular_headers!` to the Podfile, required by Firebase.
  - Sets the `aps-environment` entitlement to `development` when the app does
    not set it. This entitlement chooses which Apple push server the app
    registers with. You don't need to change it for releases: builds run from
    Xcode use the development (sandbox) server, and when an archive is exported
    for TestFlight or the App Store it is re-signed with `production`. The
    backend must send each push token to the matching APNs server, or the
    incoming-call push is silently dropped.
  - Applies the `react-native-callkeep` config plugin.
- **Android**
  - Registers callkeep's `VoiceConnectionService` (with
    `foregroundServiceType="microphone"`).
  - Registers the full-screen incoming-call activity
    (`com.incomingcall.UnlockScreenActivity`).
  - Adds the permissions those need, including `USE_FULL_SCREEN_INTENT`,
    `SYSTEM_ALERT_WINDOW`, `WAKE_LOCK`, `FOREGROUND_SERVICE` and
    `FOREGROUND_SERVICE_MICROPHONE`.
  - On React Native below 0.86 with the New Architecture, adds the
    `HeadlessJsTaskSupport` module that React Native leaves out there, so the
    push's background task can report it has finished. It writes two Kotlin
    files under `<android.package>.voipsdk` and registers them in
    `MainApplication.kt`. React Native 0.86 and later register the module
    themselves, so the plugin skips it there.

Never edit `ios/` or `android/` by hand: they are regenerated by
`npx expo prebuild --clean`. Changes belong in a config plugin.

## App entry point

Register the Android background message handler in the app's entry file
(`index.ts` / `index.js`), before `registerRootComponent`, so a push can
start the JS engine and show an incoming call while the app is killed:

```ts
// index.ts
import { registerRootComponent } from 'expo';
import { backgroundMessageHandler } from 'react-native-voip-sdk';

import App from './App';

backgroundMessageHandler(); // no-op on iOS

registerRootComponent(App);
```

The SDK registers the `react-native-webrtc` globals that JsSIP needs
(`registerGlobals()`) before it loads JsSIP, so the app doesn't have to.

## Provider

Wrap the whole app in the SDK's provider, as high in the tree as possible:

```tsx
import VoipSdkProvider from 'react-native-voip-sdk';

export default function App() {
  return (
    <VoipSdkProvider>
      <RootNavigator />
    </VoipSdkProvider>
  );
}
```

Components below it use the `useCallService()` hook. It returns `null`
outside the provider, so call its methods with `?.`:

```ts
const callService = useCallService();
callService?.startCall('+390212345678');
```

## Starting and stopping the service

Start the service once the user is signed in, and stop it when they sign out.

```ts
import { Platform } from 'react-native';
import { useCallService } from 'react-native-voip-sdk';

const callService = useCallService();

// After sign-in
let ownerId: string | undefined;

await callService?.startCallService({
  getSipCredentials: async () => {
    const res = await api.get('/users/me/webphone');
    ownerId = res.data.owner_id;
    return {
      id: res.data.id,
      userName: res.data.username,
      password: res.data.password,
      realm: res.data.realm,
      webSocket: res.data.websocket,
      displayName: res.data.displayName,
      displayNumber: res.data.displayNumber,
      ownerId: res.data.owner_id,
    };
  },
  onPushToken: async ({ token }) => {
    await api.post('/users/me/push/register', {
      push_token: token,
      device_type: Platform.OS === 'android' ? 'AndroidPush' : 'iOSPush',
    });
  },
  sipContactParams: () => ({
    'app-id': 'my-app',
    'pn-tok': ownerId ?? '',
    'pn-type': 'my-backend',
  }),
  sipOptions: {
    userAgent: 'MyApp 1.0.0',
    noAnswerTimeout: 180,
  },
  onSdkEvent: ({ name, properties }) => {
    console.log('voip', name, properties);
  },
});

// On sign-out
callService?.stopCallService();
```

### `VoipSdkConfig`

| Field | Required | Description |
|---|---|---|
| `getSipCredentials` | yes | Returns the SIP account (`SipCredentials`). Called by `startCallService()`. |
| `onPushToken` | no | Receives the device push token (FCM on Android, PushKit VoIP on iOS) so the app can register it with its backend. Called again after a sign-out / sign-in, even if the token is unchanged. |
| `sipContactParams` | no | Extra parameters added to the SIP `Contact` header, typically what the server needs to route push notifications to this device. |
| `sipOptions.userAgent` | no | Value of the SIP `User-Agent` header. JsSIP's default when omitted. |
| `sipOptions.noAnswerTimeout` | no | Seconds before an unanswered incoming call is rejected. JsSIP's default (60) when omitted. |
| `onSdkEvent` | no | Receives lifecycle events (`{ name, properties }`), for logging or analytics. Events that happen before `startCallService()` (Android cold start, iOS native UI) are not delivered. |

`SipCredentials`:

```ts
type SipCredentials = {
  id: string;
  userName: string;
  password: string;
  realm: string;
  webSocket: string;      // wss:// URL of the SIP server
  displayName?: string;
  displayNumber?: string;
  ownerId?: string;
};
```

The SDK saves the credentials, contact parameters and SIP options together,
so a process woken by a push can register without the app having started the
service.

### Lifecycle

- `startCallService(config)` asks for the microphone permission (Android),
  registers with the SIP server, and on Android fetches the FCM token.
- When the app goes to the background with no call in progress, the SDK
  disconnects from the SIP server. It reconnects when the app returns to the
  foreground. Incoming calls in between arrive by push.
- `stopCallService()` disconnects **and deletes the saved SIP credentials**,
  and forgets the delivered push token. Use it for sign-out: afterwards no
  calls can be received until `startCallService()` runs again.

## API reference

`useCallService()` returns these methods:

| Method | Description |
|---|---|
| `startCallService(config)` | Starts the service. See [above](#starting-and-stopping-the-service). |
| `stopCallService()` | Stops the service and deletes the saved credentials (sign-out). |
| `startCall(handle, name?, calldata?)` | Starts an outgoing call. Ignored while another call exists. `calldata` is passed to the SIP layer as extra call data. |
| `addCall(handle, name?, calldata?)` | Starts a second call. Only allowed while exactly one call is established; that call is put on hold. |
| `endCall()` | Ends the focused call. |
| `holdCall()` | Toggles hold on the focused call. |
| `swapCall()` | With two calls, holds the focused one and resumes the held one. |
| `blindTransferCall(targetNumber)` | Transfers the focused call to a number. |
| `attendedTransferCall(originCall, targetCall)` | Joins two calls by transferring one to the other. |
| `sendDTMF(tones)` | Sends DTMF tones on the focused call. |
| `toggleMuteCall()` | Mutes or unmutes the microphone. |
| `getAudioRoutes()` | Returns the available audio routes (`AudioRouteOption[]`), or `undefined` before the native phone is set up. |
| `setAudioRoute(route)` | Switches the focused call to the route with that name. |
| `addCallErrorListener(listener)` | Subscribes to call errors (`CallError`). Returns a function that unsubscribes. |
| `setSdkStrings(prompts)` | Sets the texts of the SDK's alerts and of the Android incoming-call screen. See [Customizing prompts](#customizing-prompts). |

And this state:

| State | Type | Description |
|---|---|---|
| `callState` | `Call[]` | The current calls. An ended call with an `endReason` stays for 2 seconds so the UI can show why it ended. |
| `pendingCall` | `PendingCall \| Call \| undefined` | A call that has a UUID but no SIP session yet: an incoming call announced by push while SIP connects, or an outgoing call waiting for SIP. |
| `sipStatus` | `SipStatus` | Registration state of the SIP connection. |
| `callServiceSipInitFailed` | `boolean` | `true` if the SIP service failed to start. Prefer `sipStatus`, which also says why. |

### Types

All types are exported from the package entry point:

```ts
import type { Call, PendingCall, SipStatus, CallError, AudioRouteOption } from 'react-native-voip-sdk';
```

```ts
type Call = {
  sessionId: string;
  callUUID: string;
  name: string;
  handle: string;
  isMuted: boolean;
  isHeld: boolean;
  callStatus: 'connecting' | 'ringing' | 'established' | 'ended' | 'peerConnection';
  callDirection: 'incoming' | 'outgoing';
  callType: 'audio' | 'video';
  timeStarted: number | null;
  audioRoute: 'PHONE' | 'SPEAKER' | 'HEADSET' | 'BLUETOOTH';
  endReason?: string;
};

type PendingCall = {
  callUUID: string;
  handle: string;
  name: string;
  isAnswered: boolean;
  callDirection: 'incoming' | 'outgoing';
};

type SipStatus = {
  state: 'idle' | 'connecting' | 'registered' | 'disconnected' | 'failed';
  reason?: 'NO_CREDENTIALS' | 'AUTH_FAILED' | 'SERVER_UNREACHABLE' | 'UNKNOWN'; // only when 'failed'
  detail?: string; // server response, e.g. '403 Forbidden', for logs and support
};

type CallError = {
  code: 'SIP_NOT_READY' | 'INCOMING_TIMEOUT' | 'INVALID_NUMBER' | 'MIC_PERMISSION_DENIED' | 'UNKNOWN';
  sipStatus?: SipStatus; // the SIP status at the time, for SIP_NOT_READY and INCOMING_TIMEOUT
};

type AudioRouteOption = {
  name: string; // pass this to setAudioRoute()
  type: string;
  selected?: boolean;
};
```

| Error code | When |
|---|---|
| `SIP_NOT_READY` | An outgoing call was started while SIP is disconnected or failed, or SIP did not come up while the call waited for it. |
| `INCOMING_TIMEOUT` | An incoming call was announced by push, but its SIP invitation never arrived. |
| `INVALID_NUMBER` | The SIP layer rejected the number. |
| `MIC_PERMISSION_DENIED` | The user refused the microphone permission. |
| `UNKNOWN` | Any other failure to start a call. |

## Push notifications

Incoming calls reach a backgrounded or killed app by push. The SDK obtains
the token and passes it to `onPushToken`; the app registers it with its
backend:

- **Android:** an FCM token from `@react-native-firebase/messaging`.
- **iOS:** a PushKit VoIP token from `react-native-voip-push-notification`.

The backend must send the payload in this shape (the format OneSignal uses):

**Android (FCM data message):** `data.custom` is a JSON **string** with the
call under `a`:

```json
{
  "data": {
    "custom": "{\"a\":{\"uuid\":\"…\",\"handle\":\"+390212345678\",\"callerName\":\"Mario Rossi\"}}"
  }
}
```

**iOS (PushKit VoIP push):** `uuid`, `handle` and `callerName` at the root of
the payload, or under `custom.a`:

```json
{ "uuid": "…", "handle": "+390212345678", "callerName": "Mario Rossi" }
```

On iOS the call is reported to CallKit natively, before JavaScript runs, as
Apple requires for VoIP pushes. A `uuid` that is not a valid UUID is turned
into one deterministically, so the same value always maps to the same call.
`handle` falls back to `callerName`, and `callerName` to `handle`.

## Customizing prompts

`setSdkStrings()` sets the texts of the SDK's alerts and of the Android
incoming-call screen, for example to match the app's language. Call it before
`startCallService()`, so the texts are in place from the start.

```ts
type PromptsType = {
  initialPermissions: {
    title: string;
    body: string;
    buttons: { cancel: string; ok: string };
  };
  callFailed: {
    title: string;
    body: string;
    buttons: { ok: string };
  };
  phoneAccountsPermissions: {
    title: string;
    body: string;
    buttons: { cancel: string; ok: string };
  };
  incomingCallScreen?: {
    info: string;
    accept: string;
    decline: string;
  };
};
```

| Prompt | Shown when |
|---|---|
| `initialPermissions` | The calling permissions are requested for the first time. |
| `callFailed` | A call fails. |
| `phoneAccountsPermissions` | Access to the phone accounts is needed (Android). |
| `incomingCallScreen` | Texts of the Android full-screen incoming-call screen. Optional: when omitted, the previous texts (or the defaults) stay. |

`incomingCallScreen` is stored on the device, so an incoming call that starts
the app from scratch still uses the last language set, even after
`stopCallService()`. Until the app calls `setSdkStrings()` for the first time,
the defaults are used. They are in Italian:

```ts
const defaultPrompts = {
  initialPermissions: {
    title: 'Permesso richiesto',
    body: `Per effettuare o ricevere chiamate tramite l'app, è necessario autorizzare i permessi richiesti in seguito.
Concedendo l'autorizzazione potrai utilizzare tutte le funzioni di chiamata senza interruzioni.`,
    buttons: { cancel: 'Annulla', ok: 'OK' },
  },
  callFailed: {
    title: 'Chiamata fallita',
    body: 'La chiamata non è stata completata. Si prega di riprovare.',
    buttons: { ok: 'OK' },
  },
  phoneAccountsPermissions: {
    title: 'Permesso richiesto',
    body: 'Questa applicazione necessita di accedere ai tuoi account telefonici',
    buttons: { cancel: 'Annulla', ok: 'OK' },
  },
  incomingCallScreen: {
    info: 'Chiamata in arrivo',
    accept: 'Accetta',
    decline: 'Rifiuta',
  },
};
```

Example, in English:

```ts
callService?.setSdkStrings({
  initialPermissions: {
    title: 'Permission required',
    body: 'To make and receive calls, the app needs the permissions requested next.',
    buttons: { cancel: 'Cancel', ok: 'OK' },
  },
  callFailed: {
    title: 'Call failed',
    body: 'The call could not be completed. Please try again.',
    buttons: { ok: 'OK' },
  },
  phoneAccountsPermissions: {
    title: 'Permission required',
    body: 'This app needs access to your phone accounts.',
    buttons: { cancel: 'Cancel', ok: 'OK' },
  },
  incomingCallScreen: {
    info: 'Incoming call',
    accept: 'Accept',
    decline: 'Decline',
  },
});
```

## iOS implementation notes

The iOS config plugin patches `AppDelegate.swift` to enable two WebRTC
*field trials* before React Native starts. Without this patch, **audio stops
in both directions the first time a call is resumed after being put on hold**
(hold/unhold through CallKit).

Two warnings for anyone working on the native layer:

- Don't edit `ios/` directly: the folder is generated and overwritten by
  `expo prebuild`. Changes go in the plugin.
- The `fieldTrials` dictionary **replaces** `react-native-webrtc`'s default,
  it doesn't extend it. When adding a trial, keep the existing keys.

Technical details, the reasoning behind the implementation and maintenance
notes: [`docs/ios-webrtc-field-trials.md`](docs/ios-webrtc-field-trials.md).

## Releases, tags and branches

Rules for maintaining the SDK. They make sure an app always installs exactly
the code it was tested with.

### Branches

| Branch | Contents |
|---|---|
| `main` | Latest finished and tested release of the general line (0.0.x). Default branch on GitHub. |
| `staging` | General line under test. Fast-forwarded into `main` once tests pass. |
| `self-managed` | Self-managed line (1.x), developed separately from the general line. |

Work branches (features, fixes) are deleted after they are merged.

### Releases

- A release is **only** an annotated tag `vX.Y.Z`, matching the `version`
  field in `package.json` at the tagged commit.
- The two lines use different version numbers (general `0.0.x`,
  self-managed `1.x`), so their tags never collide.
- A published tag is never moved or deleted: apps rely on it as a fixed
  reference.

Procedure:

```bash
# 1. update "version" in package.json and commit
# 2. create and publish the tag
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin vX.Y.Z
```

### Names to avoid

- **No branch named like a version** (e.g. `v0.0.22`). A branch moves with
  every commit, so an app that uses it can pick up untested code.
- **Never the same name for a branch and a tag**: git and npm can't tell which
  one is meant (`refname is ambiguous`).
- **No branch `x` while a branch `x/...` exists** (or the other way round): git
  can't create it.

### Using the SDK in apps

Apps always point at a tag, never a branch:

```json
"react-native-voip-sdk": "github:N4COM/react-native-voip-sdk#vX.Y.Z"
```

### Experiments that weren't merged

A branch that won't be merged but should be kept becomes a tag
`archive/<name>`, then the branch is deleted. To pick the work up again:

```bash
git switch -c <name> archive/<name>
```

### Historical tags

- Tags without a `v` (`0.0.10` … `0.0.22`, `1.0.0`) stay for compatibility;
  no new ones are created.
- `v0.0.6` … `v0.1.6` used to be branches and were converted to tags on the
  same commits. `0.0.10` and `0.0.17` point at different commits from
  `v0.0.10` and `v0.0.17`.
- `v1.0.1-svoolaz.1` is the first tag of the self-managed line, on version
  `1.0.1`. From `v1.0.2` on, self-managed tags follow the normal `vX.Y.Z` rule.
- The `v1.0.1` branch is a temporary backup of `self-managed` and will be
  deleted: don't use it.
