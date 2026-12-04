# react-native-voip-sdk SDK

## Panoramica

Questa sezione descrive le funzionalità disponibili nell'SDK mobile `react-native-voip-sdk`, utilizzato per integrare la gestione delle chiamate VoIP nei dispositivi mobili (Android e iOS). L'SDK consente di inizializzare il servizio VoIP, effettuare e terminare chiamate, gestire il routing audio, silenziare l'audio e supporta le chiamate in arrivo anche quando l'app è in background o chiusa.

## Setup Iniziale

### Wrapping dell'app con il Provider

Per accedere alle funzionalità dello SDK, è necessario avvolgere l'intera applicazione con il `VoipSdkProvider`.

```typescript
import { Stack } from "expo-router";
import VoipSdkProvider from "react-native-voip-sdk";

export default function RootLayout() {
  return (
    <VoipSdkProvider>
      <Stack>
        <Stack.Screen name="index" />
      </Stack>
    </VoipSdkProvider>
  );
}
```

**Nota:** Posizionare `VoipSdkProvider` al livello più alto possibile (root) per garantire il corretto funzionamento del servizio VoIP.

### Gestione Notifiche in Background (Android)

Per ricevere notifiche VoIP quando l'app è chiusa o terminata su Android, è fondamentale registrare il gestore dei messaggi in background. Aggiungere questo codice nell'entry point principale dell'app (di solito `index.js` o `AppEntry.js`):

```javascript
import { backgroundMessageHandler } from 'react-native-voip-sdk';

backgroundMessageHandler();
```

**Importante:** Questa chiamata è obbligatoria su Android per garantire la ricezione corretta delle chiamate VoIP quando l'app è terminata.

## Inizializzazione

Per avviare il servizio VoIP è necessario chiamare:

```javascript
callService.initiateCallService(jwtToken);
```

Il token viene salvato localmente per consentire una registrazione automatica anche dopo riavvii o notifiche push.

## Funzioni Esportate

L'hook `useCallService()` fornisce accesso ai seguenti metodi:

| Metodo | Descrizione |
|--------|-------------|
| `initiateCallService(jwtToken: string)` | Inizializza e registra il servizio VoIP con il token JWT. Deve essere chiamato una sola volta. |
| `startCall(handle: string, name?: string)` | Avvia una chiamata VoIP verso il numero specificato. Il parametro `name` è opzionale. |
| `endCall()` | Termina la chiamata attiva. |
| `toggleMuteCall()` | Attiva/disattiva il microfono durante una chiamata. |
| `getAudioRoutes()` | Restituisce la lista dei percorsi audio disponibili (es. vivavoce, auricolare, bluetooth). |
| `setAudioRoute(route: string)` | Imposta il percorso audio da utilizzare per la chiamata. |
| `setPermissionsPrompts(prompts: PromptsType)` | Personalizza i messaggi di avviso mostrati all'utente per permessi e errori di chiamata. |
| `stopCallService()` | Termina il servizio VoIP e rimuove le credenziali salvate. |

## Stati Esposti

| Variabile | Tipo | Descrizione |
|-----------|------|-------------|
| `callState` | `Call[]` | Lista delle chiamate attive gestite dallo SDK. Ogni oggetto `Call` contiene tutte le informazioni necessarie sullo stato della chiamata. |
| `pendingCall` | `Call` o `PendingCall` | Rappresenta una chiamata in attesa di connessione SIP, ma che ha già un uuid. Utile per mostrare all'utente che una chiamata è in corso di attivazione, oppure per gestire casi in cui la connessione al server SIP è lenta o non ancora stabilita. |
| `callServiceSipInitFailed` | `boolean` | Indica se la fase di inizializzazione SIP ha fallito. Utile per mostrare feedback di errore all'utente. |

## Personalizzazione dei Prompts

L'SDK permette di personalizzare i messaggi di avviso mostrati all'utente tramite la funzione `setPermissionsPrompts()`. Questo consente di adattare i testi e i pulsanti degli alert in base alla lingua o alle esigenze dell'applicazione.

### Tipi di Prompt Disponibili

L'oggetto `PromptsType` consente di personalizzare tre tipi di messaggi:

1. **initialPermissions** - Mostrato quando vengono richiesti i permessi iniziali per le chiamate
2. **callFailed** - Mostrato quando una chiamata fallisce
3. **phoneAccountsPermissions** - Mostrato quando sono necessari i permessi per accedere agli account telefonici

### Struttura PromptsType

```typescript
type PromptsType = {
  initialPermissions: {
    title: string;
    body: string;
    buttons: {
      cancel: string;
      ok: string;
    };
  };
  callFailed: {
    title: string;
    body: string;
    buttons: {
      ok: string;
    };
  };
  phoneAccountsPermissions: {
    title: string;
    body: string;
    buttons: {
      cancel: string;
      ok: string;
    };
  };
};
```

### Valori Predefiniti

Se non viene chiamato `setPermissionsPrompts()`, l'SDK utilizza i seguenti valori predefiniti in italiano:

```typescript
const defaultPrompts = {
  initialPermissions: {
    title: 'Permesso richiesto',
    body: `Per effettuare o ricevere chiamate tramite l'app, è necessario autorizzare i permessi richiesti in seguito.
Concedendo l'autorizzazione potrai utilizzare tutte le funzioni di chiamata senza interruzioni.`,
    buttons: {
      cancel: 'Annulla',
      ok: 'OK'
    }
  },
  callFailed: {
    title: 'Chiamata fallita',
    body: 'La chiamata non è stata completata. Si prega di riprovare.',
    buttons: {
      ok: 'OK'
    }
  },
  phoneAccountsPermissions: {
    title: 'Permesso richiesto',
    body: 'Questa applicazione necessita di accedere ai tuoi account telefonici',
    buttons: {
      cancel: 'Annulla',
      ok: 'OK'
    }
  }
};
```

### Esempio di Personalizzazione

```typescript
import { useCallService } from "react-native-voip-sdk";

const Component = () => {
  const callService = useCallService();

  // Personalizza i prompts con testi in inglese
  const customPrompts = {
    initialPermissions: {
      title: 'Permission Required',
      body: 'To make or receive calls through the app, you need to authorize the following permissions.\nBy granting authorization, you will be able to use all calling features without interruptions.',
      buttons: {
        cancel: 'Cancel',
        ok: 'OK'
      }
    },
    callFailed: {
      title: 'Call Failed',
      body: 'The call was not completed. Please try again.',
      buttons: {
        ok: 'OK'
      }
    },
    phoneAccountsPermissions: {
      title: 'Permission Required',
      body: 'This application needs to access your phone accounts',
      buttons: {
        cancel: 'Cancel',
        ok: 'OK'
      }
    }
  };

  // Imposta i prompts personalizzati
  callService.setPermissionsPrompts(customPrompts);

  return (
    // ... il resto del componente
  );
};
```

**Nota:** È consigliabile chiamare `setPermissionsPrompts()` all'avvio dell'app, prima di inizializzare il servizio VoIP, per garantire che i messaggi personalizzati siano disponibili fin dall'inizio.

## Example

### Codice di esempio

```typescript
import { Button, Platform, Text, View } from "react-native";
import { useCallService } from "react-native-voip-sdk";

const jwtToken = Platform.OS === 'android'
  ? "TOKEN_ANDROID"
  : "TOKEN_IOS";

const Component = () => {
  const callService = useCallService();

  return (
    <View>
      <Text>VoIP SDK Demo</Text>
      <Button
        title="Inizializza Servizio"
        onPress={() => callService.initiateCallService(jwtToken)}
      />
      <Button
        title="Avvia Chiamata"
        onPress={() => callService.startCall("123456789")}
      />
      <Button
        title="Termina Chiamata"
        onPress={() => callService.endCall()}
      />
      <Button
        title="Mute / Unmute"
        onPress={() => callService.toggleMuteCall()}
      />
    </View>
  );
};
```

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
- `v1.0.1-svoolaz.1` is the tag Svoolaz uses for the self-managed line.
- The `v1.0.1` branch is a temporary backup of `self-managed` and will be
  deleted: don't use it.
