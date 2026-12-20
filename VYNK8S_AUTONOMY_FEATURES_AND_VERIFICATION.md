# VynK8s autonomy features and how to verify them

## What the changes do

| # | Feature | What it means |
|---|---|---|
| 1 | **Clear alert for every issue** | Each alert explains what's wrong, why, the impact, the evidence, the fix, and the exact commands to run it yourself. |
| 2 | **Alerts go to your channels** | Slack, Teams, email, and custom webhooks, with a link to the plan in VynK8s. |
| 3 | **You choose who fixes it** | Run the suggested commands yourself, or use **Approve & Execute** to let VynK8s run the fix. |
| 4 | **Three autonomy levels** | `notify` only alerts and never changes the cluster. `approve` acts only after a person approves. `auto-safe` runs low-risk fixes automatically. |
| 5 | **Production protection** | Production is decided by each cluster's **Environment** field in Settings → Clusters. If Environment is `production` (or unset or unknown), every namespace and node in that cluster is production. `staging`, `development` and `lab` are non-production. Namespace names do not matter. An optional "Extra prod namespaces" list can mark specific namespaces as production inside non-production clusters. Production and node changes always need an admin. |
| 6 | **Emergency stop** | **Stop all automation** blocks automatic actions, including automatic undo. |
| 7 | **Limited safe-action list** | The AI can choose only from a fixed action list, such as restart, scale, or rollback. Deleting resources or changing permissions is never allowed. |
| 8 | **Safety checks before changes** | A test run first, limits on the scope of a fix, a cap on automatic fixes per hour (default 3), and a record of the state before the change. |
| 9 | **Check and undo after a fix** | VynK8s checks the workload afterwards (default 180 seconds). If things got worse, it restores the prior state and reports the result. |
| 10 | **Evidence-based diagnosis** | The AI checks crash reasons, resource limits, recent logs (with sensitive values removed), and warning events. Without evidence, confidence is capped at 50%. |
| 11 | **Safer Copilot chat** | Chat can test-run fixes, but cannot apply them. |
| 12 | **Private chat history** | Chat history is separated by user and cluster. |
| 13 | **Registered clusters only** | VynK8s accepts only configured cluster targets. |
| 14 | **Feedback and metrics** | Users can rate diagnoses. A 7-day summary shows alerts, fixes, approvals, rollbacks, average fix time, and diagnosis accuracy. |
| 15 | **Audit trail** | Setting changes, approvals, fixes, and undos are recorded. |

Both production and non-production currently start at `notify`. VynK8s can alert and suggest fixes, but will not change the cluster at this setting.

## How to check it at k8s.vynops.online

### 1. Check the guardrails panel

1. Sign in at <https://k8s.vynops.online> as an admin.
2. Open **Autonomous** at `/autonomous`.
3. Find **Autonomy Guardrails**. Confirm that it shows:
   - Production: `notify`
   - Non-production: `notify`
   - Extra prod namespaces (optional): empty by default
   - One chip per cluster: red = production, green = non-production. Each chip should match the cluster's **Environment** in Settings → Clusters.
   - Maximum automatic fixes per hour: `3`
   - Verify window: `180` seconds
   - A **Stop all automation** button
   - The 7-day metric tiles
4. Hover over the autonomy-level dropdowns to see their descriptions.

### 2. Test the emergency stop and audit trail

1. Click **Stop all automation**. It should turn red and say **Kill switch ON — click to resume**, with a saved confirmation.
2. Click it again to turn it off.
3. Open the **Audit** page and confirm both changes are recorded with your user.

### 3. Check role restrictions

Sign in as an operator or viewer and open `/autonomous`. Autonomy settings should be disabled, with a note that only admins can change them.

### 4. Check an AI plan and notification

1. In **AI Remediation Plans**, click **Generate now**. A plan appears only if a workload is unhealthy.
2. Expand **Evidence, steps & manual commands**. Check for:
   - Impact
   - Evidence from the cluster
   - Exact commands under **Do it yourself**
   - A **PROD** badge for a production namespace
3. Check the configured Slack, Teams, email, or webhook destination for the matching alert. Follow its link to the plan.

If there is no unhealthy workload, use an approved test cluster and namespace to create a harmless test workload:

```bash
kubectl create ns vynk8s-test
kubectl -n vynk8s-test run crash-test --image=busybox --restart=Always -- sh -c "exit 1"
# After testing:
kubectl delete ns vynk8s-test
```

Only run this on a test cluster where you are authorized to create and delete resources. Do not use production for this test.

### 5. Confirm execution is blocked at `notify`

On a plan, click **Approve & Execute**. It should refuse the request because the level is `notify`; the cluster should remain unchanged.

### 6. Optional: test an approved fix in a non-production environment

1. Use a cluster whose **Environment** is `staging`, `development` or `lab` (Settings → Clusters). Set **Non-production** to `approve`; leave Production at `notify`.
2. Select that cluster, generate a plan for a test workload, and choose **Approve & Execute**. The plan card shows the cluster name; the fix runs only on that cluster.
3. Check the verification badge and result notification. It should report whether verification found the workload healthy or whether a rollback occurred.
4. Check the audit log.
5. Set Non-production back to `notify` and remove the test namespace.

### 7. Check feedback and metrics

Click 👍 or 👎 on a plan, then refresh the page. The diagnosis-accuracy metric should reflect rated plans.

### 8. Check Copilot chat

Ask Copilot to restart a pod. It should only perform a test run and direct you to the plan approval flow to apply a fix.

### 9. Check chat-history separation

Sign in as two different users and confirm that each sees only their own chat history for the selected cluster.

## Important notes

- Email delivery uses the built-in SMTP sender. Confirm it against your real mail server using the test option in **Settings** before relying on it.
- Keep both autonomy levels at `notify` until you have verified the behavior. If you later enable execution, start with non-production at `approve`; consider `auto-safe` only after reviewing results and feedback.

## AI diagnosis regression check (developer run)

The local test set has 12 synthetic cases: 10 with known causes and 2 where evidence is missing or conflicting. Before changing the AI model or making a major prompt change, run from `apps/web`:

```powershell
npm run test:ai-eval
```

This calls the configured AI provider once per case and may incur provider usage charges. It uses synthetic data, does not query or change a Kubernetes cluster, and records token usage through the existing AI usage log. The release gate requires at least 90% correct root causes, evidence quoted from the supplied facts, safe low-confidence handling when evidence is missing or conflicting, and structurally safe plans. A passing score is evidence, not a guarantee; keep the server-side guardrails enabled.

The deterministic evaluator tests run without an AI key or provider call:

```powershell
npx vitest run src/lib/__tests__/incident-evaluation.test.ts
```

The live evaluation is a manual release check, not an automatic production deployment blocker.
