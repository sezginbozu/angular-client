# Soci-all-ize

An Angular workspace for shared-interest text messaging. It includes
account creation and sign-in, interest profiles, discovery, direct and group
conversations, live messages, replies, editing and deletion, unread markers,
and paginated history.

## Audio and video calls

Open **Calls**, choose an existing direct or group conversation, and
select **Join call**. Other members join the same conversation from their own
accounts. A group call admits up to 32 participants, and fullscreen fits
everyone in an equal-tile gallery. You can mute your microphone
or leave the call at any time. Your camera starts off. Select **Turn camera
on** when you want to share video. Turning it off stops camera capture and
keeps the audio call connected.

To call someone you share interests with, choose **Video call** next to their
name in **Discover**. This opens **Calls** with your direct conversation selected.

Use localhost for development and HTTPS for deployment so the browser can
access the microphone and camera. The Spring Boot backend must include
`LiveAudioConfiguration.java` and forward WebSocket upgrades for
`/api/chat/audio/socket` through the same origin as the app. Calls use
peer-to-peer WebRTC. Set `app.chat.audio.ice-servers` to a JSON array of
WebRTC ICE server entries for connections across networks. Include a TURN
relay with browser-usable credentials for networks that block direct paths.
Run signaling for each room on a single Spring Boot instance.

### Test on Android over Wi-Fi

Connect the computer and phone to the same network. Use the computer's LAN
IPv4 address in place of `192.168.1.6` below. With
[mkcert](https://github.com/FiloSottile/mkcert) installed, run these commands
from the Angular repository in PowerShell.

```powershell
mkcert -install
New-Item -ItemType Directory -Force .angular | Out-Null
mkcert -cert-file .angular/lan-cert.pem -key-file .angular/lan-key.pem 192.168.1.6 localhost
npm run start:lan
```

Copy the public `rootCA.pem` from the directory printed by `mkcert -CAROOT`
to the phone and install it as a **CA certificate** in Android Settings. If
Android's file picker needs a certificate extension, rename the copy to
`rootCA.crt`. Keep `rootCA-key.pem` and `lan-key.pem` on the computer.

For simultaneous desktop and phone testing, set this Spring Boot environment
variable, replacing the example IP with the computer's LAN address.

```text
APP_CHAT_ALLOWED_ORIGIN=https://192.168.1.6:4200,https://localhost:4200,http://localhost:4200
```

An IntelliJ VM option named `-Dapp.chat.allowed-origin` takes precedence.
Remove that option if using the environment variable. Restart Spring Boot,
open `https://192.168.1.6:4200` on the phone and `https://localhost:4200` on
the computer, and check for certificate warnings. Sign in with two accounts
and confirm both headers show **Live** before joining a call.

## Start the app

For a single-server HTTPS prototype with PostgreSQL, see [the deployment
instructions](deploy/README.md).

Use Node.js 24 LTS. Start the [Spring Boot backend](https://github.com/sezginbozu/spring-boot-api/tree/master/soci-all-ize)
with PostgreSQL first. Follow its
[text messaging setup](https://github.com/sezginbozu/spring-boot-api/blob/master/soci-all-ize/TEXT-MESSAGING.md)
and listen on `127.0.0.1:8080`.

```cmd
npm ci
npm start
```

Open http://localhost:4200. Register two accounts in different browser
profiles, select at least one identical interest on both profiles, and use
**Discover** to start a conversation. Use **New group** in Discover to select
several matched users. Test that both browser sessions receive messages,
including edits and deletions.

`proxy.conf.json` forwards the chat API and WebSocket to Spring Boot.
For deployment, route `/api/chat/**` and `/ws/chat` to Spring Boot on the same
HTTPS origin as the built app. Serve `index.html` for frontend routes such as
`/messages` and `/sign-in`.

## Places in Discover

In **Profile**, optionally enter a current, past, upcoming, and wishlist city.
Enable **Show matching cities in Discover** to see city overlaps with people
who share an interest and have also opted in. Discover compares the same
category using case-insensitive city names.

**Use my location** asks the browser for permission, then sends rounded
coordinates to BigDataCloud to suggest a current city. **Suggest cities**
sends the text you enter to OpenAI and fills empty past, upcoming, and wishlist
fields. Review the fields and select **Save profile** to keep the changes.

**Pick on map** opens the in-app map. Search for a place or move the map,
choose an area radius, and select **Use this area**. **Save profile** stores
the area name, approximate center, and radius. Editing the name manually
clears its map selection. The map uses OpenStreetMap tiles and Photon search
without API keys. Those public services are best-effort and intended for
modest traffic. Area coordinates are private to the profile owner.

To switch map providers, override `AREA_MAP_RENDERER` and/or
`AREA_PLACE_SEARCH` in Angular's application providers. The renderer accepts
latitude and longitude and draws the selected radius. Search returns names
and coordinates. For a different tile server or Photon deployment, pass its
URL to `createLeafletRenderer` or `createPhotonSearch`. Set the tile provider's
required attribution when changing tile servers. The profile API uses the
same area format regardless of provider.

To enable AI suggestions, set `CHAT_AI_MODEL=openai` and `OPENAI_API_KEY` in
the Spring Boot process environment. Manual city entry works without AI. For
databases managed by migrations, apply `db/chat-profile-places.sql` and
`db/chat-profile-areas.sql` in the backend repository before starting the
updated backend.

## Build

```cmd
npm run build
```

## Project structure

The application shell in `src/main.ts` configures global providers and lazy-loads
the auth and workspace modules for `/sign-in` and `/messages`. The workspace
module uses the discover and thread modules. All four features use the shared
chat package for API access, types, and view helpers.

Each `projects/<name>` folder is a private npm workspace package with a
`package.json`, `tsconfig.lib.json`, and `src/public-api.ts`. The Angular app
compiles these packages from source. Run `npm run check:projects` to check all
packages with the Angular compiler.

To add a feature, create a package under `projects/`, export its Angular module
from `src/public-api.ts`, and list it in the consuming package's dependencies.
Import it by its `@soci-all-ize/<name>` package name. The shared TypeScript config
maps that name to its source entry point. Run `npm install` from the repository
root to update the workspace links and lockfile.

The locked Angular framework version is **21.2.27**, with CLI **21.2.32**
and MIT-licensed PrimeNG **21.1.10**. This keeps installation compatible with
PrimeNG's Angular peer requirements and requires no PrimeUI license key.

## Android downloads

Published GitHub Releases attach a signed `Soci-all-ize.apk` and its SHA-256
checksum after the **Android release** workflow completes. The app ID is
`com.sociallize.app`. Keep the same signing key for every release so Android
can upgrade installed copies. This workflow uses its run number as Android's
increasing version code.

Before publishing the first release, generate an Android release keystore with
Android Studio or `keytool` and back it up securely. In the repository's
**Settings → Secrets and variables → Actions**, add:

- `ANDROID_KEYSTORE_BASE64` — Base64 of the keystore file
- `ANDROID_KEYSTORE_PASSWORD` — keystore password
- `ANDROID_KEY_ALIAS` — signing key alias
- `ANDROID_KEY_PASSWORD` — signing key password

For a lightweight installation test, run **Actions → Android release → Run
workflow**. The run attaches a separately signed debug APK as an Actions
artifact. Android requires uninstalling that debug build before installing
the release-signed APK. Only the release-signed APK is attached to releases.

The Android app bundles Angular and uses the production Render chat API.
For local builds, use JDK 21 and Android SDK 36, run `npm run android:sync`,
then build the `assembleDebug` Gradle task from the `android` directory.

The live web app checks the latest stable GitHub release on page load and
shows the Android download prompt only after a signed APK has been attached.
An installed Android app skips the prompt when it already has that release.

## Google sign-in

The sign-in and registration screens share the same Google button. It appears when
the API returns a configured client ID from GET /api/chat/auth/google.

1. In Google Cloud configure the consent screen and create a Web application OAuth
   client. Add the exact web origins, including the development port and production
   HTTPS origin, under Authorized JavaScript origins. Add testers if in testing mode.
2. Set GOOGLE_CLIENT_ID on the Spring API to that web client ID. Apply the API's
   db/chat-google.sql migration before rollout. No client secret is needed.
3. For Android create Android OAuth clients in the same project for com.sociallize.app
   and each signing certificate SHA-1 (debug, release or Play App Signing as applicable).
   Run npm run android:sync and rebuild. Credential Manager uses the web client ID
   from the API as the audience.
4. Test a new account, accept the privacy notice, sign out, then sign in again
   and confirm the profile is preserved. Verify cancellation leaves password login
   usable. If the email belongs to a password account, use its original login.

### Troubleshooting local Google sign-in

Run Spring Boot from the API's soci-all-ize directory so Spring reads
config/application-default.properties with the default profile. An environment
variable named GOOGLE_CLIENT_ID overrides the public web ID there.

Open http://localhost:4200/api/chat/auth/google through the Angular dev server.
A working setup returns both clientId and nonce. If port 8080 is occupied,
start Spring with SERVER_PORT=18080 and run
`npm start -- --proxy-config proxy.18080.json` in this repository.
Reload http://localhost:4200/sign-in after Spring finishes starting.


## Media and translation

Profile includes a device-specific translation switch and preferred language and
country. Chat sends the translated draft through the server's usual text review.

Photos and videos up to 50 MB are transferred after the recipient confirms a
download. Keep the app open on the device that sent the file. Files are stored in
each participating browser's own storage and expire locally after seven days.
Android accepts public YouTube and Instagram links from its share menu. Supported
installed web apps register a Web Share Target, and any browser can paste a
supported link in the composer. Playback depends on the provider's embed policy.

Open a voice or video room from the conversation. The call gallery has a
32-participant cap. Device permissions and working internet ICE configuration
are required for calls between different networks.
