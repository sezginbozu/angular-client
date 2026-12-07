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
