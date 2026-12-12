# Hosted prototype

This Compose setup serves the Angular build and proxies Spring Boot through
one Caddy HTTPS origin. PostgreSQL is reachable only by other services on
the Compose network. The hosted prototype enables text messaging and keeps
peer-to-peer calling and OpenAI integration disabled.

## Launch on a VPS

Place `angular-client` and `spring-boot-api` next to each other. Point the
domain's DNS record at the VPS and allow inbound TCP 80 and 443. With Docker
Engine and Compose installed, run the following from `angular-client/deploy`.

```sh
cp .env.example .env
chmod 600 .env
```

Set `APP_DOMAIN` to the DNS name without a scheme or path and
`DB_PASSWORD` to a strong generated password. Keep `.env` private. Then run:

```sh
docker compose up -d --build
docker compose logs --tail=100 backend web
```

From a phone and a desktop, open the HTTPS domain. Create two test accounts,
accept the privacy notice, select a shared interest, and confirm that
messages sent from either device appear live on the other.

## Text retention

The app filters messages older than seven days from the inbox, history, and
search. A scheduled database job clears expired message bodies in batches.
Message IDs, sender IDs, timestamps, and reply references remain so retries
and read cursors can continue to work. The job starts when the updated backend
starts, so use a fresh prototype database for the first launch.

For an existing database with managed migrations, apply the backend's
`db/chat-prototype-privacy.sql` before starting the updated backend. Fresh
prototype installations create the schema using the backend's existing
Hibernate settings. Apply the migration to add the optional cleanup index
once the schema exists.

Database snapshots, WAL archives, or backups containing message bodies
can outlive the application window. Exclude message content from long-lived
backups and logs. This configuration adds no full-database backup job.

## Live media

Local development retains its existing peer-to-peer WebRTC configuration.
The hosted prototype disables it because it does not route the media bytes
through Soci-all-ize. A server-side WebRTC relay and separate consent for
live interest analysis are still required before enabling that flow.
