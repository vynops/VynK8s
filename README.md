<div align="center">

# VynK8s AI Platform

### AI-Powered Kubernetes Operations Platform

**Self-hosted · Open Source · Enterprise Ready**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-20+-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js&logoColor=white)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-CSS-38B2AC?logo=tailwind-css&logoColor=white)](https://tailwindcss.com)
[![Kubernetes](https://img.shields.io/badge/Kubernetes-326CE5?logo=kubernetes&logoColor=white)](https://kubernetes.io)
[![Playwright](https://img.shields.io/badge/Tested_with-Playwright-2EAD33?logo=playwright&logoColor=white)](apps/web/tests/e2e)
[![Live Demo](https://img.shields.io/badge/Live_Demo-k8s.vynops.online-6366f1)](https://k8s.vynops.online)

*Observe. Predict. Remediate. All from one intelligent dashboard.*

</div>

---

## Overview

VynK8s is the AI-powered Kubernetes operations product of the VynOps Suite.

VynK8s is a production-grade, self-hosted AIOps platform for Kubernetes. It unifies observability, incident management, cost intelligence, security posture, and autonomous remediation into a single AI-assisted interface — eliminating the need to switch between Prometheus dashboards, Grafana, kubectl, spreadsheets, and Slack during incidents.

Built on **Next.js 15 App Router** with a real-time custom WebSocket server, VynK8s connects directly to your Kubernetes cluster via `kubectl proxy` and your existing Prometheus/Loki/Jaeger stack — no agents, no sidecars, no vendor lock-in.

> **Design philosophy:** VynK8s does not replace your monitoring stack. It sits on top of it and adds intelligence.

---

## Screenshots

| Login | Operations Overview |
|---|---|
| <a href="screenshots/Screenshot%202026-09-07%20122230.png"><img src="screenshots/Screenshot%202026-09-07%20122230.png" width="100%" alt="VynK8s sign-in screen" /></a> | <a href="screenshots/Screenshot%202026-09-07%20122727.png"><img src="screenshots/Screenshot%202026-09-07%20122727.png" width="100%" alt="Operations overview with cluster health and AI insights" /></a> |
| Observability Metrics | Kubernetes Pods |
| <a href="screenshots/Screenshot%202026-09-07%20122754.png"><img src="screenshots/Screenshot%202026-09-07%20122754.png" width="100%" alt="Observability metrics from Prometheus" /></a> | <a href="screenshots/Screenshot%202026-09-07%20122821.png"><img src="screenshots/Screenshot%202026-09-07%20122821.png" width="100%" alt="Kubernetes pod status and workload view" /></a> |
| Cluster Infrastructure | Service Topology |
| <a href="screenshots/Screenshot%202026-09-07%20122852.png"><img src="screenshots/Screenshot%202026-09-07%20122852.png" width="100%" alt="Cluster infrastructure resource overview" /></a> | <a href="screenshots/Screenshot%202026-09-07%20122927.png"><img src="screenshots/Screenshot%202026-09-07%20122927.png" width="100%" alt="Live Kubernetes service topology visualizer" /></a> |
| Prometheus Alerts | Incident Command Center |
| <a href="screenshots/Screenshot%202026-09-07%20122956.png"><img src="screenshots/Screenshot%202026-09-07%20122956.png" width="100%" alt="Prometheus alert management view" /></a> | <a href="screenshots/Screenshot%202026-09-07%20123022.png"><img src="screenshots/Screenshot%202026-09-07%20123022.png" width="100%" alt="Incident Command Center with SLA status" /></a> |
| Deployment History | AI Copilot |
| <a href="screenshots/Screenshot%202026-09-07%20123047.png"><img src="screenshots/Screenshot%202026-09-07%20123047.png" width="100%" alt="Kubernetes deployment history" /></a> | <a href="screenshots/Screenshot%202026-09-07%20123105.png"><img src="screenshots/Screenshot%202026-09-07%20123105.png" width="100%" alt="AI Copilot investigation workspace" /></a> |
| Autonomous Healing | Automation Studio |
| <a href="screenshots/Screenshot%202026-09-07%20123124.png"><img src="screenshots/Screenshot%202026-09-07%20123124.png" width="100%" alt="Kubernetes autonomous healing configuration" /></a> | <a href="screenshots/Screenshot%202026-09-07%20123142.png"><img src="screenshots/Screenshot%202026-09-07%20123142.png" width="100%" alt="Automation Studio remediation runbook" /></a> |
| Security Posture | FinOps |
| <a href="screenshots/Screenshot%202026-09-07%20123202.png"><img src="screenshots/Screenshot%202026-09-07%20123202.png" width="100%" alt="Kubernetes security posture and CIS benchmark" /></a> | <a href="screenshots/Screenshot%202026-09-07%20123220.png"><img src="screenshots/Screenshot%202026-09-07%20123220.png" width="100%" alt="FinOps cost and resource efficiency dashboard" /></a> |
| Analytics & SLA | Connected Data Sources |
| <a href="screenshots/Screenshot%202026-09-07%20123246.png"><img src="screenshots/Screenshot%202026-09-07%20123246.png" width="100%" alt="Analytics and SLA dashboard" /></a> | <a href="screenshots/Screenshot%202026-09-07%20123311.png"><img src="screenshots/Screenshot%202026-09-07%20123311.png" width="100%" alt="Kubernetes and Prometheus connection settings" /></a> |

---

## Table of Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Architecture](#architecture)
- [Requirements](#requirements)
- [Installation](#installation)
  - [Local Development](#local-development)
  - [Remote / Cloud Server](#remote--cloud-server)
  - [Production with PM2](#production-with-pm2)
- [Configuration](#configuration)
- [Adding Clusters](#adding-clusters)
- [AI Copilot](#ai-copilot)
- [Autonomous Operations](#autonomous-operations)
- [Notifications](#notifications)
- [Security](#security)
- [Project Structure](#project-structure)
- [API Reference](#api-reference)
- [Tech Stack](#tech-stack)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [License](#license)

---

## Features

### 🔭 Observability
- **Live metrics** — CPU, memory, disk, network from Prometheus with configurable time ranges (15m → 30d)
- **Log streaming** — Loki integration with label browser, live tail, and log-level filtering
- **Distributed tracing** — Jaeger trace viewer with service dependency maps
- **Grafana embeds** — Surface existing dashboards directly inside VynK8s

### 🚨 Incident Management
- **Auto-generated incidents** — Prometheus alerts grouped into incidents with SLA tracking and escalation levels
- **Blast radius analysis** — Affected services, dependent services, revenue impact estimation
- **Timeline** — Full audit trail from alert fire to resolution
- **Manual incidents** — Create, assign, and track non-alert incidents
- **SLA breach warnings** — Real-time countdown before SLA deadline
- **VynK8s naming** — Incident, alert and notification names (alert names such as `VynK8sWorkloadDown`, Slack/Teams/PagerDuty messages, the `X-VynK8s-Event` header) use the VynK8s name

### 🤖 AI Copilot
- **Conversational interface** — Ask in plain English: *"Why is my payments service slow?"*
- **Root cause analysis** — AI correlates metrics, logs, events, and alert history automatically
- **Runbook generation** — Produces step-by-step remediation with kubectl commands
- **kubectl command builder** — Describe what you want, get the command
- **Conversation history** — Full chat history with token usage tracking
- **Configurable AI provider and model** — Choose Groq, OpenAI, Google Gemini, Anthropic Claude, or a custom OpenAI-compatible endpoint. Groq was used for most testing but is not required.

### ⚡ Autonomous Operations
- **VynK8s Remediation Agent** — Monitors for issues, uses cluster evidence to propose fixes, and sends alerts with steps your team can run
- **Guarded execution** — Start with notifications only, require approval, or let VynK8s run eligible non-production fixes within policy
- **Audit trail** — Review remediation plans and their execution status in Autonomous Ops

### ☁️ Cloud & FinOps
- **Real cost model** — CPU, memory, storage costs derived from K8s resource requests (not estimated)
- **Per-namespace breakdown** — Cost share %, efficiency score, waste per namespace
- **Right-sizing recommendations** — kubectl-ready patches with risk level (low/medium/high)
- **Node health** — Per-node CPU/mem usage, pod capacity, headroom, uptime
- **Cost rate editor** — Configure $/core/hr, $/GiB/hr, $/GiB/mo to match your cloud contract

### 🔒 Security
- **Privileged container detection** — Flags containers running with `privileged: true`
- **Missing resource limits** — Identifies pods without CPU/memory limits
- **TLS certificate expiry** — Scans Ingress TLS certs and warns before expiry
- **RBAC analysis** — Overly broad ClusterRoleBindings and wildcard permissions
- **Container image scanner** — Flags pods running `latest` tag or deprecated images
- **API deprecation scanner** — Detects resources using deprecated/removed K8s API versions

### 🗺️ Topology & Dependencies
- **Service topology map** — Interactive graph of pod-to-pod connections via Cytoscape.js
- **Dependency map** — Which services call which, with latency and error rates
- **Network policies** — Visualise and validate NetworkPolicy coverage

### 🚀 Deployments
- **Deployment history** — Rollout timeline per deployment with replica status
- **Rollback** — One-click rollback to previous revision
- **Canary/rollout tracking** — Progress bars for rolling updates

### 📊 Analytics & Business KPIs
- **SLA compliance %** — Across all incidents over time
- **MTTR trending** — Mean time to resolution over 7d/30d
- **Alert volume** — Noise vs signal analysis
- **Business KPI overlays** — Map infrastructure events to business metrics

### 🔔 Notifications
- **Slack** — Rich block kit messages with severity routing
- **Email / SMTP** — Alert emails with HTML templates
- **Configurable routing** — critical → Slack, warning → Slack, info → Slack
- **30-minute cooldown** — Deduplication prevents alert fatigue
- **On-call schedules** — Built-in on-call rotation management

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Browser (React 19)                       │
│  Dashboard · Incidents · AI Copilot · K8s Browser · FinOps      │
└────────────────────────────┬────────────────────────────────────┘
                             │ HTTP / WebSocket
┌────────────────────────────▼────────────────────────────────────┐
│                  Next.js 15 App Router                          │
│  server.mjs (custom Node.js — adds WebSocket for pod exec)      │
│                                                                 │
│  /api/k8s/*      → kubectl proxy → Kubernetes API               │
│  /api/ai/*       → Configured AI provider                       │
│  /api/incidents  → Prometheus ALERTS query                      │
│  /api/cloud/*    → K8s + Prometheus resource/cost queries       │
│  /api/settings/* → data/*.json (disk-backed store)              │
└──────┬──────────────┬───────────────┬────────────────┬──────────┘
       │              │               │                │
  kubectl proxy   Prometheus       AI provider     data/*.json
  (K8s API)      /Alertmanager    (AI models)     (clusters, users,
                 /Loki/Jaeger                      incidents, oncall)
                 /Grafana
```

**Key design decisions:**
- No database — all persistent state in JSON files on disk (simple, portable, backup-friendly)
- No agents — connects to standard K8s and Prometheus APIs only
- Cluster headers — `x-k8s-url`, `x-prom-url` etc. route each request to the correct cluster
- Auth — NextAuth v5 with bcrypt-hashed passwords stored in `data/users.json`

---

## Requirements

| Requirement | Version | Notes |
|-------------|---------|-------|
| Node.js | **20+** | Install via [nvm](https://github.com/nvm-sh/nvm) |
| npm | **10+** | Bundled with Node 20 |
| kubectl | any | Configured and pointing at your cluster |
| Kubernetes | 1.24+ | k3s, k3d, EKS, GKE, AKS, OKE all tested |
| Prometheus | 2.x+ | Required for metrics, alerts, cost data |

**Optional integrations** (app works without them, features degrade gracefully):

| Service | Feature unlocked |
|---------|-----------------|
| Configured AI provider | AI Copilot and AI-generated remediation plans |
| Loki | Log streaming and search |
| Jaeger | Distributed tracing |
| Grafana | Embedded dashboards |
| Alertmanager | Alert silencing/inhibition |
| Slack | Push notifications |
| SMTP | Email alerts |

---

## Installation

### Local Development

```bash
# 1. Clone
git clone https://github.com/YOUR-USERNAME/vynk8s.git
cd vynk8s

# 2. Install all workspace dependencies
npm install

# 3. Install creates apps/web/.env.local with a generated AUTH_SECRET and bootstraps the first admin if no user store exists.
# Do not copy .env.local.example over it; that would replace the generated secret.
```

The initial admin defaults to `admin@vynk8s.local` and the temporary password is `changeme`. No password or `.env.local` setup is required. Keep the installation on a trusted network until the first-login password change is complete.

```bash
# 4. Start kubectl proxy (in a separate terminal, when connecting to a cluster)
kubectl proxy --port=8001

# 5. Start VynK8s
npm run dev
# → http://localhost:4030
```

Install creates the super-admin in `apps/web/data/users.json` and its bcrypt password hash in `apps/web/data/passwords.json`. On first login, the app requires the super-admin to replace `changeme` with a password of at least 8 characters before granting access. Setup never overwrites a non-empty user store; existing installs are left untouched.

**Super-admin and user blocking:** On a fresh install, the first admin is the super-admin. To designate an existing admin on an existing install, run from the repository root:
```bash
node apps/web/scripts/designate-super-admin.mjs <existing-admin-email>
```
The command only marks one existing active admin; it does not create an account or promote a non-admin. Only that super-admin can block or unblock users in **Settings → Users**. The API enforces the permission, protects the super-admin account, and records block/unblock actions in the audit log. Blocking takes effect on the user's next request; unblocked users must sign in again.

Add the optional `GROQ_API_KEY` to `apps/web/.env.local` to enable the AI Copilot. Later users can be added in **Settings → Users**.

**Optional local demo mode:** Set `DEMO_USERS_ENABLED=true` and unique `DEMO_ADMIN_PASSWORD`, `DEMO_OPERATOR_PASSWORD`, and `DEMO_VIEWER_PASSWORD` values in `.env.local`. Demo users are disabled in production and are not created in `users.json`.

---

### Remote / Cloud Server

When running on a remote VM accessed by its public IP:

```bash
# In apps/web/.env.local on the server:
AUTH_SECRET=<same strong secret as generated above>
NEXTAUTH_URL=http://YOUR-SERVER-IP:4030
ALLOWED_DEV_ORIGINS=YOUR-SERVER-IP
GROQ_API_KEY=gsk_...
K8S_API_URL=http://127.0.0.1:8001
PROMETHEUS_URL=http://127.0.0.1:9090
```

Start kubectl proxy with access from all local interfaces:
```bash
kubectl proxy --port=8001 --address=127.0.0.1 &
```

```bash
npm run dev
# → http://YOUR-SERVER-IP:4030

```

> **Port conflict:** Default port is 4030. If it is taken, set `PORT=<other port>` in `.env.local` and update `NEXTAUTH_URL` to match.

---

### Production with PM2

VynK8s uses a **custom Node.js server** (`server.mjs`) that adds WebSocket support for interactive pod terminal (`kubectl exec`). You must use this server — not `next start` — in production too.

```bash
# Install PM2 globally
npm install -g pm2

# Start VynK8s (from the apps/web directory)
cd vynk8s/apps/web
pm2 start server.mjs --name vynk8s --node-args="--max-old-space-size=1536"

# Save process list and enable auto-start on reboot
pm2 save
pm2 startup     # run the command it prints

# Useful PM2 commands
pm2 status      # view running processes
pm2 logs vynk8s # tail logs
pm2 restart vynk8s   # restart after config changes
pm2 stop vynk8s      # stop
```

### Version and release checks

Settings → About displays the Git commit and commit date recorded when the app
was built. Publishing a GitHub release runs the release-package workflow, which
attaches `vynk8s-source.tar.gz` containing `apps/web/release-version.json`, a
separate `vynk8s-manifest.json`, and SHA-256 checksums. The manifest includes
hashes of packaged files. Checksums detect corruption; they are not independent
signatures of the release.
Clients can build that package without installing Git. Use the attached package,
not GitHub's automatically generated source archive, which lacks this metadata.
The workflow must exist on the default branch and the released source must
include support for the manifest.

The manifest records the release commit, but does not verify subsequent local
file changes. A Git checkout without a manifest reports tracked modifications
at build time. Without either valid metadata or a Git checkout, the installed
commit is unavailable and is not inferred from GitHub.

After verifying that a release is compatible with existing client data, the
publisher can include the exact line `VYNK8S_DATA_COMPATIBLE: true` in its
release notes. Unmarked releases, dependency/package changes and migration
changes are flagged for separate maintenance. A publisher confirmation is not
a cryptographic signature and does not guarantee data compatibility.

The app checks the latest published GitHub release and, when the installed
commit is known and comparable, shows its changed-file list. The check requires
outbound access to GitHub's public API; unavailable releases, API failures,
diverged history and oversized comparisons are reported rather than treated as
up to date. Checking is read-only. Super-admins on manifest-based installations
can verify the changed files without changing them. Behind a reverse proxy,
`AUTH_URL` or `NEXTAUTH_URL` must match the public application origin.

The experimental installer is disabled by default. It requires a manifest-based
build running as the `vynk8s` PM2 fork process (started either directly with
server.mjs, or via `npm run start`, provided `package.json`'s `start` script is
exactly `node server.mjs`), a private `apps/web/data` directory on the same
filesystem as `.next`, and the service environment variable
`VYNK8S_UPDATES_ENABLED=true`. On Windows, the administrator must also
restrict the data directory's NTFS permissions to the service account and
administrators and confirm that affected application files do not rely on
individual NTFS ACLs (replacement files inherit their parent directory's ACL).
Only then set `VYNK8S_UPDATES_WINDOWS_ACL_CONFIRMED=true`. Do not enable it on
client installations until end-to-end recovery has been tested on the target
platform.

After verification and explicit super-admin approval, a separate PM2 worker
revalidates the release, backs up the affected files and build, updates only
changed files, builds, restarts and checks the running process and commit.
Failures trigger rollback when it is safe; an interrupted or uncertain operation
retains its lock and requires manual review. Backups and status are kept under
`apps/web/data/.vynk8s-updater`. They are not automatically deleted.
The `Update integration` GitHub Actions workflow can run an isolated Linux
actual-app update and build-failure rollback test. This exact scenario (real
file replacement, build, PM2 restart, health check, and rollback after an
injected build failure) has been verified end-to-end on Linux, using an
isolated PM2 instance and a throwaway `/tmp` copy of the application; client
data, configuration and the running production process were not affected.

---

## Configuration

All configuration lives in `apps/web/.env.local`. Copy from `.env.local.example` to get started.

### Authentication

| Variable | Required | Description |
|----------|----------|-------------|
| `AUTH_SECRET` | ✅ | Session encryption key. Generate: `openssl rand -base64 32` |
| `NEXTAUTH_URL` | ✅ | Full URL the app is accessed from. Must match exactly (including port). |

### AI

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GROQ_API_KEY` | ❌ | — | Fallback API key for Groq. Not required when another provider is configured. |
| `GROQ_MODEL` | ❌ | `meta-llama/llama-4-scout-17b-16e-instruct` | Fallback Groq model. See [Groq models](https://console.groq.com/docs/models) |

### Kubernetes & Observability

> These are **last-resort fallbacks** only. The preferred method is to register clusters via **Settings → Clusters** in the UI.

| Variable | Default | Description |
|----------|---------|-------------|
| `K8S_API_URL` | `http://127.0.0.1:8001` | kubectl proxy address |
| `PROMETHEUS_URL` | `http://127.0.0.1:9090` | Prometheus base URL |
| `ALERTMANAGER_URL` | — | Alertmanager URL |
| `LOKI_URL` | — | Loki base URL |
| `JAEGER_QUERY_URL` | `http://127.0.0.1:16686` | Jaeger query URL |
| `GRAFANA_URL` | — | Grafana base URL |
| `K8S_TIMEOUT_MS` | `15000` | API request timeout in ms. Increase to 25000+ for VPN/remote clusters |

**Proxied service URLs** (when services are not directly exposed):
```env
# Route through kubectl proxy — no extra firewall rules needed
ALERTMANAGER_URL=http://127.0.0.1:8001/api/v1/namespaces/monitoring/services/monitoring-kube-prometheus-alertmanager:9093/proxy
LOKI_URL=http://127.0.0.1:8001/api/v1/namespaces/monitoring/services/loki:3100/proxy
GRAFANA_URL=http://127.0.0.1:8001/api/v1/namespaces/monitoring/services/monitoring-grafana:80/proxy
```

### Notifications

| Variable | Description |
|----------|-------------|
| `SLACK_WEBHOOK_URL` | Incoming webhook URL from [Slack API](https://api.slack.com/messaging/webhooks) |
| `SMTP_HOST` | SMTP hostname, e.g. `smtp.gmail.com` |
| `SMTP_PORT` | SMTP port, e.g. `587` |
| `SMTP_USER` | SMTP username / email address |
| `SMTP_PASS` | SMTP password or [Gmail app password](https://myaccount.google.com/apppasswords) |
| `SMTP_FROM` | Sender address, e.g. `VynK8s <alerts@company.com>` |

Fine-tune notification behaviour via **Settings → Notifications** in the UI (saved to `config.runtime.json`).

### Advanced

| Variable | Description |
|----------|-------------|
| `PORT` | HTTP port (default: `4030`) |
| `ALLOWED_DEV_ORIGINS` | Comma-separated IPs/hostnames allowed to access the dev server remotely. Leave unset for local development. |
| `CRON_SECRET` | Secret for internal cron jobs. Auto-generated at startup if not set. |

---

## Upgrading from VynOps

This product was renamed from VynOps to VynK8s. Apply these breaking renames when upgrading an existing install:

- Environment variables: `VYNOPS_*` → `VYNK8S_*` (e.g. `VYNK8S_UPDATES_ENABLED`)
- PM2 process: `vynops` → `vynk8s` (`pm2 delete vynops`, then start it as `vynk8s`)
- Default port: `3030` → `4030` (or keep your own `PORT`; update `NEXTAUTH_URL`, reverse proxy and firewall)
- Prometheus alert rules: alert names `VynOps*` → `VynK8s*`. Re-apply `deploy/vynk8s-fast-detection.rules.yaml` to the cluster and update any Alertmanager routes matching `alertname=~"VynOps.*"`
- Repository/release source: `vynops/VynOps` → `vynops/VynK8s`; release assets are now `vynk8s-source.tar.gz`, `vynk8s-manifest.json` and `vynk8s-sha256.txt`
- Browser-local settings are migrated automatically; users must sign in again once

---

## Adding Clusters

VynK8s supports multiple Kubernetes clusters. Cluster configuration is stored in `apps/web/data/clusters.json` and managed through the UI — no restart required.

**Via the UI (recommended):**
1. Open **Settings → Clusters**
2. Click **Add Cluster**
3. Enter a name and the `kubectl proxy` URL for that cluster
4. Click **Test Connection** to verify reachability
5. Optionally configure Prometheus, Loki, Jaeger, Grafana, and Alertmanager URLs per cluster
6. Click **Set Default** to make it the active cluster on page load

**Request routing:**
Each API request carries cluster-specific headers (`x-k8s-url`, `x-prom-url`, `x-loki-url`, etc.) set by the frontend based on the active cluster. This means switching clusters in the header dropdown immediately reroutes all API calls — no page refresh needed.

**Fallback order** (per request):
1. Request header (`x-k8s-url` etc.)
2. `isDefault: true` cluster in `data/clusters.json`
3. Environment variable (`K8S_API_URL` etc.)

---

## AI Copilot

The AI Copilot provides a conversational interface to your cluster. Groq was used for most testing, but you can choose Groq, OpenAI, Google Gemini, Anthropic Claude, or a custom OpenAI-compatible endpoint. Model availability and capabilities depend on the provider and endpoint.

**What it can do:**
- Answer questions about your cluster state in plain English
- Perform root cause analysis by correlating metrics, logs, and events
- Generate and explain kubectl commands
- Produce step-by-step remediation runbooks
- Silence Prometheus alerts
- Scale deployments
- Trigger autonomous remediation workflows

In **Settings → AI Provider**, choose your provider, enter the model ID and API key (if required), and save. For a custom endpoint, also enter its base URL. Saved settings apply to the next request without a restart.

---

## Autonomous Operations

The **VynK8s Remediation Agent** is VynK8s's built-in agentic workflow for Kubernetes remediation. Unlike the conversational **AI Copilot**, it runs in the background. When it detects a supported issue, it uses available cluster evidence to explain the problem and recommend a fix. Alerts can include the likely cause, impact, and exact steps your team can run. The AI model is configurable; VynK8s, not the model, decides what may execute.

In **Autonomous Ops > Autonomy Guardrails**, admins can choose an autonomy level for production and non-production:

- `notify` (default): VynK8s alerts and suggests steps; your team runs any fixes.
- `approve`: An authorized operator or admin can review a plan and select **Approve & Execute**.
- `auto-safe`: VynK8s can run eligible fixes automatically in non-production, subject to the action allowlist, rate limits, and emergency stop.

Production is determined by the cluster's **Environment** in **Settings > Clusters**. Missing or unrecognized environments are treated as production. Production fixes run by the agent always require admin approval.

---

## Notifications

VynK8s sends notifications automatically when critical events occur. Notification messages (Slack, Teams, PagerDuty), alert names such as `VynK8sWorkloadDown`, and the `X-VynK8s-Event` header use the VynK8s name.

**Notification events:**
| Event | Default channels | Cooldown |
|-------|-----------------|---------|
| Auto-heal (deployment restarted) | Slack | None |
| Critical incidents (health < 60) | Slack | 30 min |
| Deployment failures | Slack | 30 min |
| Node not ready | Slack | 30 min |
| High restart rate | Slack | 30 min |
| Disk > 80% | Slack | 30 min |
| SLA at risk | Slack | 30 min |

**Configure routing** via Settings → Notifications:
```json
{
  "alert_routing": {
    "critical": ["slack"],
    "warning": ["slack"],
    "info": ["slack"]
  },
  "notify_cooldown_minutes": 30
}
```

## Security

### Authentication
- Session-based auth via NextAuth v5 with JWT
- Passwords hashed with bcrypt (10 salt rounds)
- User accounts stored in `data/users.json` — excluded by `.gitignore` when untracked; verify it is not already tracked before publishing
- `AUTH_SECRET` must be a cryptographically random 32-byte base64 string

### Role-based access
| Role | Capabilities |
|------|-------------|
| `admin` | Full access — manage users, clusters, settings |
| `operator` | Operational access — view data, create/acknowledge/resolve incidents, run automation, mute alerts, and perform permitted Kubernetes actions; no user management or admin-only audit access |
| `viewer` | Read-only — dashboards, metrics, incidents (no actions) |

### Data security
- `apps/web/data/` is ignored by default, with selected bootstrap/example files explicitly allowlisted in `.gitignore`; verify their contents are synthetic and non-sensitive before committing
- `config.runtime.json` (Slack webhook, AI provider key, SMTP password) is gitignored
- `.env.local` is gitignored

### Network security
- All K8s API calls go through `kubectl proxy` — no cluster credentials are stored in the app
- `kubectl proxy` should bind to `127.0.0.1` only (not `0.0.0.0`) in production
- Run VynK8s behind a reverse proxy (nginx/Caddy) with TLS in production
- The custom server (`npm run dev` / `npm start`) records the connection's socket IP for audit events, including direct local access (`127.0.0.1` or `::1`). By default, loopback peers (`127.0.0.1,::1`, i.e. a local nginx) are trusted to supply `X-Real-IP`, so configure the proxy to overwrite it (`proxy_set_header X-Real-IP $remote_addr;`). For a remote proxy, set `VYNK8S_TRUSTED_PROXIES` to its comma-separated exact connection IP addresses (this replaces the default). Only trusted proxy peers can supply this header; other clients' headers are overwritten with their socket IP. Restart the custom server after changing this setting. Keep the app port inaccessible directly in production; older entries cannot be backfilled, and background-generated entries have no request IP. `dev:next` bypasses this custom-server capture.

### Content Security
- AI requests go to the configured provider endpoint. Slack and Teams webhooks are also configurable.
- No telemetry, no usage tracking, no phone-home

---

## Project Structure

```
vynk8s/
├── apps/
│   └── web/                          # Next.js 15 application
│       ├── src/
│       │   ├── app/
│       │   │   ├── (dashboard)/      # All UI pages (client components)
│       │   │   │   ├── ai-copilot/   # AI chat interface
│       │   │   │   ├── analytics/    # SLA/MTTR analytics
│       │   │   │   ├── automation/   # Automation rules
│       │   │   │   ├── autonomous/   # Autonomous ops plans
│       │   │   │   ├── business/     # Business KPIs
│       │   │   │   ├── cloud/        # Cloud/FinOps (cost + nodes)
│       │   │   │   ├── deployments/  # Deployment management
│       │   │   │   ├── incidents/    # Incident list + detail
│       │   │   │   ├── infrastructure/ # Node/cluster overview
│       │   │   │   ├── kubernetes/   # Full K8s resource browser
│       │   │   │   ├── observability/ # Metrics, logs, traces
│       │   │   │   ├── security/     # Security posture
│       │   │   │   ├── settings/     # All settings pages
│       │   │   │   └── topology/     # Service topology map
│       │   │   ├── api/              # All API routes (server-side)
│       │   │   │   ├── ai/           # Chat, insights, usage
│       │   │   │   ├── autonomous/   # Loop, plan, history
│       │   │   │   ├── cloud/        # Cost overview
│       │   │   │   ├── incidents/    # Incident CRUD + escalation
│       │   │   │   ├── k8s/          # K8s proxy (40+ endpoints)
│       │   │   │   ├── observability/ # Metrics, logs, traces
│       │   │   │   ├── prometheus/   # Direct Prometheus queries
│       │   │   │   └── settings/     # Clusters, users, config, oncall
│       │   │   └── login/            # Login page
│       │   ├── components/
│       │   │   ├── shell/            # TopHeader, LeftNav, RightAISidebar
│       │   │   ├── charts/           # Recharts wrappers
│       │   │   ├── k8s/              # K8s-specific components
│       │   │   └── providers/        # Auth, query, theme providers
│       │   ├── lib/
│       │   │   ├── cluster.ts        # Per-request cluster URL resolver
│       │   │   ├── auth.ts           # NextAuth config
│       │   │   ├── notify.ts         # Slack/PagerDuty/Email helpers
│       │   │   └── utils.ts          # cn(), formatCurrency(), etc.
│       │   ├── store/
│       │   │   └── index.ts          # Zustand global state
│       │   └── types/                # Shared TypeScript types
│       ├── data/                     # Runtime data (gitignored except seeds)
│       │   ├── clusters.json         # Registered K8s clusters
│       │   ├── users.json            # User accounts (hashed passwords)
│       │   ├── incidents-manual.json # Manually created incidents
│       │   └── oncall.json           # On-call schedules
│       ├── tests/
│       │   └── e2e/                  # Playwright end-to-end test suites
│       │       ├── 01-auth.spec.ts
│       │       ├── 02-dashboard.spec.ts
│       │       ├── 03-observability.spec.ts
│       │       ├── 04-infrastructure.spec.ts
│       │       ├── 05-kubernetes.spec.ts
│       │       ├── 06-incidents.spec.ts
│       │       ├── 07-deployments.spec.ts
│       │       ├── 08-ai-copilot.spec.ts
│       │       ├── 09-security-automation-cloud.spec.ts
│       │       ├── 10-navigation.spec.ts
│       │       └── helpers/auth.ts   # Login fixtures
│       ├── smoke-check.mjs           # Pre-deploy API health check (65 endpoints)
│       └── playwright.config.ts      # Playwright test runner config
│       ├── server.mjs                # Custom Node.js server (WebSocket for exec)
│       ├── next.config.ts            # Next.js configuration
│       └── .env.local                # Secrets (never committed)
├── .gitignore
├── .gitattributes                    # LF line endings enforcement
├── .env.local.example                # Environment variable template
├── turbo.json                        # Turbo monorepo config
├── package.json                      # Root workspace package
├── README.md                         # This file
├── LINUX_MIGRATION.md                # Windows → Linux migration guide
└── GITHUB_PUSH_GUIDE.md              # GitHub setup and cross-platform guide
```

---

## API Reference

VynK8s exposes a REST API under `/api/`. All endpoints require authentication (session cookie).

### Cluster routing headers
Every API request can be routed to a specific cluster by including these headers:

| Header | Description |
|--------|-------------|
| `x-k8s-url` | Kubernetes API URL (kubectl proxy) |
| `x-prom-url` | Prometheus base URL |
| `x-loki-url` | Loki base URL |
| `x-jaeger-url` | Jaeger query URL |
| `x-grafana-url` | Grafana base URL |
| `x-alertmanager-url` | Alertmanager URL |

### Key endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/ai/insights` | AI-generated cluster insights from live K8s + Prometheus data |
| `POST` | `/api/ai/chat` | AI Copilot chat (streaming) |
| `GET` | `/api/incidents` | List all incidents (auto from Prometheus + manual) |
| `GET` | `/api/cloud/overview` | Cost, node, storage, and optimization data |
| `GET` | `/api/k8s/pods` | All pods across all namespaces |
| `GET` | `/api/k8s/nodes` | Node list with status and resource usage |
| `GET` | `/api/k8s/deployments` | Deployments with replica status |
| `GET` | `/api/k8s/logs` | Pod/container logs |
| `WS` | `/api/k8s/exec` | WebSocket exec into a container |
| `GET` | `/api/settings/clusters` | List registered clusters |
| `POST` | `/api/settings/clusters` | Add a cluster |
| `PATCH` | `/api/settings/clusters?setDefault=1` | Set default cluster |
| `GET` | `/api/observability/metrics` | Prometheus metrics for charts |
| `GET` | `/api/security` | Security posture scan results |
| `POST` | `/api/autonomous/loop` | Trigger autonomous remediation check |

---

## Tech Stack

| Category | Technology | Version |
|----------|-----------|---------|
| Framework | Next.js | 15 (App Router) |
| Language | TypeScript | 5.5 |
| UI Library | React | 19 |
| Styling | Tailwind CSS | 3.4 |
| Animation | Framer Motion | 11 |
| State management | Zustand | 5 |
| Data fetching | TanStack Query | 5 |
| Auth | NextAuth / @auth/core | v5 |
| AI SDK | AI SDK with configurable provider | 4.x |
| Charts | Recharts | 2.x |
| Graph / topology | Cytoscape.js | 3.x |
| Flow diagrams | React Flow | 11 |
| Icons | Lucide React | 0.468 |
| Component primitives | Radix UI | latest |
| Validation | Zod | 3.x |
| Testing | Vitest | 4.x |
| Build system | Turbo (monorepo) | 2.x |
| Custom server | Node.js + ws | 20+ |

---

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| API routes returning 404 | Stale Windows `.next` cache on Linux | `rm -rf .next && npm run dev` |
| Login fails / auth error | `AUTH_SECRET` not set or `NEXTAUTH_URL` wrong | Check both in `.env.local` |
| "No cluster" in header | No cluster registered | Settings → Clusters → Add Cluster |
| Prometheus data missing | kubectl proxy not running | `kubectl proxy --port=8001 &` |
| Pod terminal (exec) doesn't work | Using `next dev` instead of `npm run dev` | Always use `npm run dev` — it uses `server.mjs` |
| Port 4030 already in use | Another process on port 4030 | `lsof -i :4030` to find it, or set `PORT=<other port>` in `.env.local` |
| `NEXTAUTH_URL` mismatch | Accessing via different IP/port than configured | Update `NEXTAUTH_URL` to match your actual access URL |
| Loki "not configured" | Active cluster has empty `lokiUrl` | Edit cluster in Settings → Clusters, set Loki URL |
| AI Copilot not responding | Groq key missing or invalid | Check `GROQ_API_KEY` in `.env.local` |
| Claude rejects `temperature` | AI SDK v4 injects a default temperature even when omitted by the caller | Use the shared Anthropic model wrapper, which removes temperature after SDK defaults for chat and autonomous planning |
| Copilot correlation returns 401 | Server-side diagnostic calls lack the requesting user's session | Deploy the request-scoped chat fix that forwards session cookies and selected-cluster headers to local diagnostic endpoints |
| Slow responses on VPN | Default 15s timeout too short | Set `K8S_TIMEOUT_MS=25000` in `.env.local` |
| Low memory / OOM during build | Node.js heap too small | Already handled: `--max-old-space-size=1536` in `npm run dev` |
| `EACCES` on `data/` writes | Linux file permissions | `chmod 755 apps/web/data` |
| `sharp` native module errors | Platform mismatch (Windows → Linux) | `npm install` on the Linux machine (rebuilds natively) |

---

## Contributing

Contributions are welcome.

```bash
# Fork and clone
git clone https://github.com/YOUR-USERNAME/vynk8s.git
cd vynk8s
npm install

# Create a feature branch
git checkout -b feature/your-feature-name

# Make changes, then typecheck and lint
npm run type-check
npm run lint

# Run tests
npm test

# Commit and push
git add .
git commit -m "feat: describe your change"
git push origin feature/your-feature-name
```

Then open a Pull Request.

**Before submitting:**
- [ ] TypeScript compiles with no errors (`npm run type-check`)
- [ ] No new hardcoded credentials, IPs, or absolute paths
- [ ] New env vars documented in `.env.local.example`
- [ ] Sensitive data gitignored

---

## Part of the VynOps Suite

| Product | Purpose | Repo |
|---|---|---|
| **VynK8s** | Kubernetes operations platform | [vynops/VynK8s](https://github.com/vynops/VynK8s) |
| **VynAI** | Ollama fleet manager and AI gateway | [vynops/VynAI](https://github.com/vynops/VynAI) |
| **VynCost** | Cloud cost visibility | [vynops/VynCost](https://github.com/vynops/VynCost) |
| **VynDB** | Database operations | [vynops/VynDB](https://github.com/vynops/VynDB) |
| **VynDC** | Data center management | [vynops/VynDC](https://github.com/vynops/VynDC) |
| **VynCICD** | CI/CD pipeline management | [vynops/VynCICD](https://github.com/vynops/VynCICD) |
| **VynHana** | SAP HANA Database management | [vynops/VynHANA](https://github.com/vynops/VynHANA) |
| **VynSAP** | SAP ERP management | [vynops/VynSAP](https://github.com/vynops/VynSAP) |

---
## License

MIT License — see [LICENSE](LICENSE) for details.

---

<div align="center">
  <sub>Built with ❤️ for platform engineers who are tired of switching between 12 tabs during an incident.</sub>
</div>
