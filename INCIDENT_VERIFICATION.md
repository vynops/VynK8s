# Incident management verification

Date: 2026-10-07. Target: VynK8s. Initial verification was read-only;
deployment subsequently completed with explicit user authorization.
No production settings, environment files or on-call contacts were changed.
No synthetic test messages were sent; the restarted worker processed real incidents.

## Deployment results

- Installed 17 scoped runtime/package/verification files with SHA-256 and
  `vynk8s:vynk8s` ownership verification. The full project was not copied.
- App-user dependency installation, all 26 isolated checks, TypeScript, server
  syntax and production build passed on Node 20.20.2.
- PM2 restarted, saved and remained online without additional restarts.
- Two natural minute-based incident cycles completed without a browser. Prometheus
  was healthy; creation, recovery, escalation and worker events appeared in audit
  history. Six incidents were stored after the observed cycles.
- Slack accepted real lifecycle and escalation messages. Human receipt remains
  unverified. Teams returned HTTP 401; two lifecycle deliveries remained pending,
  so the worker correctly reported degraded notification health (`ok: false`).
- Login returned HTTP 200; unauthenticated incident and worker requests returned
  HTTP 401. Protected configuration and the root manifest remained unchanged.
- Temporary server staging was removed and all 17 final hashes reconfirmed.
- A deployment-runner quoting error occurred before any install/build gate ran;
  read-only diagnosis confirmed zero gate logs. The invocation was corrected and
  all actual gates then passed. No failed installation/build was retried.

## Local results

- 26 isolated checks passed across incident creation and workflow suites.
- TypeScript, custom-server syntax and optimized production build passed.
- Tests use temporary storage, synthetic contacts and mocked transports; they do
  not modify runtime settings/data or contact real notification destinations.
- Covered creation, assignment, notes, resolution/reopening, trusted session
  actors, authorization, input validation, SLA history, rotation/override,
  automatic/manual escalation, delivery failures, channel retry deduplication,
  persisted reload, source outages, webhook failures and the actual server timer.

Run from the repository root:

```powershell
node apps/web/scripts/verify-incidents.mjs --build
```

## Implemented behavior

- Production `npm start` uses the custom server; development explicitly uses
  `--dev`. The incident timer first runs after 10 seconds, then every minute,
  independently of browsers and the autonomous-healing setting.
- An exact cron endpoint requires the process's `CRON_SECRET`; ordinary incident
  mutations require an operator session. Client-supplied actors are not trusted.
- Automatic incidents, recovery/reopening, SLA events and user actions retain
  timeline history. Audit and notification logs record correlated incident IDs.
- Incident storage and heartbeat replacement are atomic, with bounded retries
  for transient Windows rename contention. Read/write failures are not silently
  treated as successful persistence.
- Slack, Teams and generic-webhook incident delivery record outcomes. Transient
  failures receive up to three transport attempts; pending incidents retry on
  later cycles without resending to previously successful channels.
- Escalation uses Slack, on-call rotation/override or explicit level contacts.
  Failed delivery does not advance the level. Per-incident locks prevent
  overlapping escalation and notification sends within the server process.
- Incoming Alertmanager payloads are validated. When `ALERTMANAGER_SECRET` is
  configured, matching bearer or `x-alertmanager-secret` authorization is required.
  Transport failure returns a non-success HTTP status so the sender can retry.
- The server writes `data/incident-worker.json` with completion time, source
  health, pending deliveries and escalation failures. Stale completion time or
  `ok: false` indicates that background processing needs attention.

## Pre-deployment findings

- PM2 was online in single-instance fork mode, running `npm start`.
- Its deployed start script uses `next start`, bypassing the custom server.
  Therefore its autonomous timer is also bypassed, and no independent incident
  timer is deployed. Browser-independent incident processing is not confirmed.
- One registered default cluster was configured. Prometheus answered successfully
  with five firing alerts; Alertmanager also answered successfully.
- Alertmanager's reported configuration did not reference `/api/alerts/webhook`.
- Slack was configured and auto-escalation enabled. The primary schedule had four
  members and three levels, but no member had a valid Slack user ID for mentions.
- Five stored automatic incidents had history; four were resolved. The sampled
  notification log's newest entry was 2026-09-11 and contained health/SLA events,
  not incident lifecycle delivery evidence. Sampled global audit actions did not
  establish incident lifecycle auditing.
- Unauthenticated incident API requests returned HTTP 401.

## Remaining gates and limits

Deployment and fresh background/audit evidence are complete. Full delivery
acceptance remains blocked by the Teams HTTP 401 response. Repairing that
integration, Alertmanager receiver wiring and valid Slack member IDs requires
authorized configuration. Slack API acceptance does not prove human receipt or
paging; no synthetic recipient test or authenticated browser workflow was performed.

The worker polls the default cluster, not every registered cluster. File-backed
storage and process-local locks require one persistent server process; this is
not a multi-instance/serverless implementation. Delivery is at-least-once: a
crash or ambiguous transport timeout can still duplicate an external message.
Email and PagerDuty delivery were not implemented or verified by this change.
JSONL audit history is not tamper-evident, immutable or retention-managed;
these checks do not certify compliance with a specific standard.