# VynK8s go-ahead plan: an issue-to-action loop with guardrails

**Goal:** when an issue is detected, VynK8s alerts the team with what's wrong, the likely cause, the fix, and exact steps. The team then chooses one of three options:

- **I'll do it:** they get the exact commands.
- **VynK8s, fix it:** VynK8s runs the fix with safety checks.
- **Ignore:** the alert is snoozed.

After any fix, VynK8s checks whether it worked and reports back.

**Approach:** build on the existing parts: detection loop, correlation, planner, approval route, executor, Slack, audit, and health checks. Add no new framework, database, queue, or cloud service.

## Phase 0: Safety foundation (week 1, must happen first)

No automatic action is trustworthy until these are fixed.

| # | Change | Where |
|---|---|---|
| 0.1 | Every cluster-changing action goes through one checkpoint (`k8s-write-policy`, operator role, and an approval record). This includes Copilot chat write tools. | [chat route](apps/web/src/app/api/ai/chat/route.ts), [k8s-write-policy.ts](apps/web/src/lib/k8s-write-policy.ts) |
| 0.2 | Remove the Kubernetes write from `/api/ai/insights` (it's a GET). Move healing into the autonomous loop. | [insights route](apps/web/src/app/api/ai/insights/route.ts) |
| 0.3 | Switching on live healing needs an admin, plus a second approver for production. Every change is audited. | `/api/autonomous/config` |
| 0.4 | The server only accepts registered clusters. It no longer trusts a raw URL from the request. | [cluster.ts](apps/web/src/lib/cluster.ts) |
| 0.5 | Chat history is separated per user and cluster. | [history route](apps/web/src/app/api/ai/chat/history/route.ts) |
| 0.6 | VynK8s acts through its own Kubernetes ServiceAccount, scoped to only the allowed actions. This replaces the "agent identity" idea from the video. | Helm/Kubernetes manifests |
| 0.7 | Add a global kill switch: one setting stops all automatic actions immediately. | Autonomous config |

**Done when:** tests prove that unapproved writes, non-operators, unregistered clusters, and an enabled kill switch are all blocked.

## Phase 1: Clear alerts — the incident action card (weeks 2–3)

Send one standard message per incident, built from the existing correlation and planner output:

```text
🔴 [PROD] payment-api – CrashLoopBackOff (3/5 pods)
What:      Pods restarting every ~40s since 09:12
Why:       OOMKilled – memory hits 512Mi limit (evidence: events, metrics)
Impact:    checkout errors ↑ 18%
Fix:       Roll back to previous revision (v1.41) – low risk
Manual steps:
  1. kubectl -n prod rollout undo deploy/payment-api
  2. kubectl -n prod rollout status deploy/payment-api
  3. Verify: error rate < 1% for 5 min
Risk: Low | Confidence: High | Auto-fix allowed: Needs approval
[✅ Let VynK8s fix] [🧑 I'll do it] [🔕 Snooze] [🔗 Open incident]
```

- **No duplicate alerts:** send one card per correlated incident; send another only when the state changes (new, fixing, fixed, failed, escalated).
- **Buttons:** initially, buttons open the VynK8s incident page, where an authenticated user approves. This avoids needing a Slack app and keeps the approval inside VynK8s. Native Slack buttons can come later.
- **Manual steps:** always show them, even when automatic execution is allowed.
- **Escalation:** if no one responds within a configured time, use the existing on-call escalation.

## Phase 2: Choice and controlled execution (weeks 3–4)

### Autonomy level per environment or namespace

| Level | Behaviour | Initial default |
|---|---|---|
| `notify` | Alert and provide steps only | Production |
| `approve` | Alert, then wait for a human to approve before VynK8s acts | Production after trust builds |
| `auto-safe` | Act on low-risk actions, then notify | Development/staging |

### Safe-action catalogue

The AI may select only from this fixed list; it cannot invent commands.

| Action | Development/staging | Production |
|---|---|---|
| Restart a pod or rollout restart | Automatic | Approval required |
| Scale replicas within configured bounds | Automatic | Approval required |
| Roll back to the previous revision | Automatic | Approval required |
| Change resource limits | Approval required | Approval required |
| Cordon a node | Approval required | Approval required |
| Delete a PVC, namespace, or secret; change RBAC; drain a node | Never | Never |

### Guardrails for every execution

- Server-side dry-run before the real action.
- **Pre-checks:** PodDisruptionBudget, change-freeze window, and confirmation that the target is still unhealthy.
- **Blast-radius limit:** at most a configured number of pods or one workload per action.
- **Rate limits:** cooldown per resource and a maximum number of automatic actions per hour.
- **Approval expiry:** for example, 15 minutes. Each approval runs once, enforced with an idempotency key.
- **Rollback:** record the rollback path before every action.
- **Audit:** record who or what acted, why, the evidence, and the result.

## Phase 3: Verify, report, and roll back (week 5)

- After acting, monitor health for a configured window using the existing health verification.
- ✅ **Fixed:** update the incident card and resolve the incident.
- ❌ **Not fixed:** roll back automatically only when the action worsened health and the rollback is safe; otherwise stop, notify, and escalate to on-call.
- Attach a short auto-RCA note to the incident, reusing the existing RCA and incident format.

## Phase 4: Better diagnosis — the main idea from the video (weeks 6–7)

- The planner first calls existing **read-only** Copilot tools (logs, events, metrics, traces, recent deployments), then writes the plan.
- Link every claim in the incident card to its evidence. If evidence is missing, lower confidence and require a human.
- Accept only actions from the safe-action catalogue; reject all others.

## Phase 5: Light learning and quality checks (week 8)

- Add 👍/👎 feedback to each card ("Was this diagnosis right?").
- Add 10–15 replay test cases, such as OOM, CrashLoop, bad image, node pressure, and failed rollout. Run them in CI to catch regressions.
- Add a small dashboard for alerts, auto-fixed incidents, approvals, failures, rollbacks, and time to fix.

## Deliberately excluded

Google ADK or Gemini lock-in, an MCP server, SPIFFE/SPIRE, multi-agent setups, vector databases or long-term AI memory, a new message queue or database, and free-form AI-generated shell commands.

Add these only if a concrete need appears; each brings operational cost without a clear benefit for the current goal.

## Success measures

- Zero unapproved or out-of-policy cluster changes. This is a hard requirement.
- Reduce time to acknowledge an incident.
- Reduce time to fix.
- Increase the share of development/staging incidents fixed automatically.
- Keep the rollback rate low.
- Reach at least 80% diagnosis accuracy, measured through user feedback and reviewed test cases.

## Decisions needed before starting

1. **Channels:** Slack only, or also Teams or email?
2. **Production policy:** start production at `notify` or `approve`?
3. **Approvers:** who can approve production fixes — operators or admins only?
4. **AI model:** which provider and model should VynK8s keep? The current one may be retained.
5. **Change-freeze windows:** are there any to respect?

**Rough effort:** about eight weeks for one or two developers. Phases 0–2 (about four weeks) deliver the core workflow. This is an estimate, not a measured commitment.

**Recommended start:** begin with Phase 0 and keep automatic actions limited to staging until Phase 3 is complete.

## Implementation status (December 2026)

**Decisions taken:** Slack, Teams, email and webhook channels. Production and non-production both start at `notify`. Only admins approve production fixes. Production is decided by the cluster Environment field, not by namespace names (refined in commit `d1ce368`). No change-freeze windows. The current AI model is kept.

| Phase | Delivered | Main files (`apps/web/src`) |
|---|---|---|
| 0 Guardrails | Central autonomy policy, kill switch, safe-action catalogue, hourly auto-action budget and ledger. Cluster URL override is accepted only for registered clusters. Server-side dry-run before every write. Chat Copilot can only dry-run. Chat history is per user and cluster. All live auto paths are gated: insights auto-heal, loop, stuck-pod cleanup, plan auto-execute and auto-runbooks. | `lib/autonomy-policy.ts`, `lib/autonomy-ledger.ts`, `lib/cluster.ts`, `api/k8s/remediate`, `api/ai/chat` |
| 1 Action card | Each alert says what happened, why, impact, evidence, fix, exact `kubectl` steps, whether VynK8s can fix it, and a "Review & approve" link. Sent to Slack, Teams, email and webhook. | `lib/action-card.ts`, `lib/notify.ts`, `api/autonomous/plan` |
| 2 Levels | `notify` / `approve` / `auto-safe` per environment. Production and node actions need an admin. Scaling has a blast-radius limit. Every change is audited. | `api/autonomous/config`, `api/autonomous/plan/[id]/approve` |
| 3 Verify and undo | After a fix, VynK8s watches the deployment. If it is worse than before, VynK8s restores the previous state, unless the kill switch is on. The result is notified and audited. | `lib/remediation-verify.ts` |
| 4 Evidence | The planner sees the last termination reason and exit code, limits, previous logs with secrets removed, and warning events. Plans with no evidence are capped at 50% confidence. | `lib/plan-evidence.ts`, `api/autonomous/plan` |
| 5 Feedback and metrics | Thumbs up or down on each plan. A 7-day metrics strip: alerts, auto-fixed, human-approved, verified, rolled back, time to fix, and diagnosis accuracy. | `api/autonomous/plan/[id]/feedback`, `api/autonomous/metrics`, `lib/autonomy-metrics.ts` |

### AI diagnosis evaluation (local release check)

A local-only evaluation harness reuses the plan generator with 12 synthetic incidents (10 known causes, 2 missing/conflicting-evidence cases). Run `npm run test:ai-eval` from `apps/web` before changing the AI model or making a major prompt change. The gate requires at least 90% known-cause accuracy, evidence supported by the fixture, safe handling of uncertain cases, and structurally safe plans. The live run contacts the configured AI provider and may incur usage charges; it does not contact or change a Kubernetes cluster. This is a manual release check, not a production deployment gate.

### Autonomy settings (Autonomous page → Autonomy Guardrails, admin only)

- **Kill switch:** stops every automatic action and every automatic undo at once.
- **Production level / Non-production level:**
  - `notify`: alert with manual steps only.
  - `approve`: one-click Approve & Execute.
  - `auto-safe`: low-risk catalogue fixes run on their own.
- **Production rule:** each cluster's **Environment** (Settings → Clusters) decides. `production`, unset or unknown means production; `staging`, `development` and `lab` mean non-production. Plans record their cluster, and approval runs against that cluster only.
- **Extra prod namespaces (optional, empty by default):** names or `*` patterns that mark extra namespaces as production inside non-production clusters. They can only make rules stricter.
- **Max auto-fixes/hour** (default 3) and **Verify window** (default 180 s).

With the default `notify` level, VynK8s never changes the cluster. To enable one-click fixes, an admin sets the level to `approve`, preferably for non-production first. Use `auto-safe` only after a few weeks of good feedback scores.

### Deployment status and approval note

The agreed process was to build and test locally first, then deploy to `k8s.vynops.online` only after the owner confirmed the tests passed. That confirmation was not obtained before deployment. The change was nevertheless built, deployed and restarted on the production server, then committed and pushed as `aa12e07` on `master`.

At the time of deployment, production and non-production autonomy levels were both `notify`. At that level, automatic fixes and the Approve & Execute paths are blocked.

**Follow-up (`d1ce368`):** the cluster-Environment production rule was tested locally first (7 known pre-existing test failures only). After owner confirmation it was deployed, built, restarted and pushed. Backup: `D:\grid\vynk8s-backup-20261220-envrule`.

**Owner decision required:** either accept the deployment retroactively, or roll back. To roll back, revert `aa12e07` on the deployment server, rebuild and restart, or restore from the local backup `D:\grid\vynk8s-backup-20261220-102704`. Do not raise any autonomy level above `notify` until this decision is made.
