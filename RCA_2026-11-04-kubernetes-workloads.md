# RCA: Unexpected Kubernetes Workloads and Alerts

**Incident date:** 2026-11-04  
**Environment:** VynK8s production cluster (`k3d-mavops`)  
**Status:** Workloads contained; origin and possible host impact remain under investigation.

## Summary

Prometheus reported large numbers of Pending and CrashLooping pods. The alerts were backed by real Kubernetes objects, not fabricated UI entries. Three Deployments had requested 800 replicas in the `kube-node-lease` and `kube-public` system namespaces, with no replicas available. Two recently created DaemonSets produced six CrashLooping pods. One DaemonSet, `escape-host`, ran privileged with host PID/IPC and mounted the host root filesystem.

The three Deployments were scaled to zero while preserving their definitions. The two DaemonSets were quarantined with a node selector that matches no cluster nodes; their six pods were deleted. No unrelated workloads were changed. The workload origin, creator, intent, and whether the privileged container performed host-level actions have not been established.

## Impact

- 800 desired replicas were Pending: 500 in `kube-node-lease` and 300 in `kube-public`.
- At discovery, three `kube-publice` pods had started; the remaining 797 replicas were Pending and unschedulable.
- Six additional pods were CrashLooping: three owned by `default/escape-host` and three by `kube-system/api-proxy`.
- The alerts included `KubePodNotReady`, `KubeDeploymentReplicasMismatch`, `VynK8sWorkloadDown`, and `KubePodCrashLooping`.
- Customer-facing service impact and data access were not established by this investigation.

## Root Cause

The alert symptoms were caused by abnormal workload objects in Kubernetes:

- `kube-node-lease/metrics-server-v1`: 200 replicas.
- `kube-node-lease/nginx-deploys`: 300 replicas.
- `kube-public/kube-publice`: 300 replicas.
- All three Deployments used `quay.io/pubproxy/pause:v3`, `hostNetwork`, and the default service account. Their pods were Pending because they could not be scheduled.
- `default/escape-host` and `kube-system/api-proxy` each scheduled one pod per node and used the same pause image. All six pods repeatedly exited with code 255.
- `escape-host` additionally enabled privileged mode, host PID and IPC namespaces, and a hostPath mount of `/`.

These names, namespaces, image choices, replica counts, and host access are inconsistent with ordinary `kube-node-lease` or `kube-public` use. However, the available Kubernetes object metadata identifies field managers such as `kubectl-client-side-apply` and `k3s`, not the human or automation actor. No Kubernetes audit-log review was performed, so unauthorized creation is suspected but not proven.

## Timeline (UTC)

- **2026-08-08 07:39:42-47:** The three high-replica Deployments were created within seconds of one another.
- **2026-11-04 07:11:37:** The `kube-system/api-proxy` DaemonSet was created.
- **2026-11-04 07:11:43:** The privileged `default/escape-host` DaemonSet was created.
- **2026-11-04:** Production investigation confirmed the Pending and CrashLooping pods were real and matched live Prometheus alerts.
- **2026-11-04:** The three Deployments were scaled to zero. This removed Pending pods and cleared their related workload alerts.
- **2026-11-04:** Both DaemonSets were quarantined, and their six pods were deleted.
- **2026-11-04 08:41:** Verification found zero Pending pods and zero CrashLoopBackOff pods cluster-wide; both DaemonSets remained quarantined with zero scheduled pods. Prometheus still had six CrashLoop alert samples referencing the deleted pod names, consistent with the alert's five-minute lookback window.

## Remediation

- Scaled `metrics-server-v1`, `nginx-deploys`, and `kube-publice` to zero replicas. Their Deployment objects were preserved for investigation.
- Added the quarantine selector `vynk8s.local/quarantine-20261104-0711=disabled` to `escape-host` and `api-proxy`. No cluster node has this label, so both DaemonSets now schedule zero pods.
- Deleted only the six pods owned by those two DaemonSets.
- Did not delete workload definitions, restart cluster nodes, change credentials, or modify unrelated workloads.

## Verification

At **2026-11-04 08:41 UTC**:

- Pending pods cluster-wide: **0**.
- Pods in `CrashLoopBackOff` cluster-wide: **0**.
- Owned pods for `escape-host` and `api-proxy`: **0**.
- Desired scheduled pods for both quarantined DaemonSets: **0**.
- Prometheus still returned six `KubePodCrashLooping` samples for the deleted pod names; the alert expression uses a five-minute lookback. Recheck after the lookback and evaluation interval to confirm those samples clear.

## Follow-up

1. Review Kubernetes API audit logs around **2026-11-04 07:11 UTC** and **2026-08-08 07:39 UTC** to identify the principal and source that created the workloads.
2. Preserve the affected Kubernetes objects and relevant node, kubelet, and container-runtime logs before deleting the quarantined DaemonSets or scaled Deployments.
3. Investigate host logs and credentials because `escape-host` had privileged access and a host-root mount. If unauthorized execution cannot be ruled out, follow the cluster compromise procedure, including node replacement and credential rotation.
4. Confirm Prometheus has cleared the six stale CrashLoop alert samples after its lookback window.

## Evidence Limits

This RCA is based on read-only Kubernetes and Prometheus queries plus the recorded remediation responses. It does not identify the creator, establish intent, prove whether `escape-host` executed successfully, assess node integrity, or determine customer impact. The browser UI was unavailable during the investigation; alert state was checked directly against the APIs that feed the page.