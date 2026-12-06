# Soci-all-ize

An Angular workspace for shared-interest text messaging. It includes
account creation and sign-in, interest profiles, discovery, direct and group
conversations, live messages, replies, editing and deletion, unread markers,
and paginated history.

## Start the app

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

## Build

```cmd
npm run build
```

The locked Angular framework version is **21.2.27**, with CLI **21.2.32**
and MIT-licensed PrimeNG **21.1.10**. This keeps installation compatible with
PrimeNG's Angular peer requirements and requires no PrimeUI license key.
