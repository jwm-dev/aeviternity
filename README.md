# Aeviternity

[![Verify and publish](https://github.com/jwm-dev/aeviternity/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jwm-dev/aeviternity/actions/workflows/ci.yml)
[Two-page report](REPORT.pdf) · [Milestones 01–17 and experiments 18–19](evidence/) · [Pull request](https://github.com/jwm-dev/aeviternity/pull/1) · [Public image](https://github.com/jwm-dev/aeviternity/pkgs/container/aeviternity)

Can a dispatch sent today keep a distant habitat alive centuries later? Aeviternity follows cosmic history into a hypothetical neighborhood of 104 stars. Two workers continue the experiment while the browser is closed. Two stateless HTTP replicas let observers send signals and recover their receipts.

![Live experiment showing a pending choice of source and destination](docs/observatory.png)

## Reproduce the lab

Use Windows x64, PowerShell 7.4 or later, Docker Desktop in Linux container mode and a free cluster name `aevum`. The release targets linux/amd64. Run the blocks from the repository root in the same PowerShell session. Allow internet access for the first pulls and package installs. The HTTP lab is unauthenticated. Keep access on loopback and use sample data.

| Tool | Version tested | When needed |
|---|---|---|
| Git, PowerShell | 2.52.0, 7.6.9 | Clone and run scripts |
| Docker Engine | 29.0.1 | Images and Kind |
| [Kind](https://github.com/kubernetes-sigs/kind/releases/tag/v0.30.0) | v0.30.0 | Single node, Kubernetes v1.34.0 |
| [kubectl](https://kubernetes.io/docs/tasks/tools/install-kubectl-windows/) | v1.34.1 | Deploy and inspect |
| Node.js and npm | 22.21.0 locally, 24.24.0 in CI and image | Source tests only |
| Redis, Trivy, curl | 7.4.7-alpine, 0.77.0, 8.17.0 | Container images |
| OpenTofu | 1.13.9 | Optional infrastructure exercise |

Install the tools on PATH. Rename the Kind Windows AMD64 download to `kind.exe`. The host does not need Node for deployment.

### 1. Clone and create a local cluster

~~~powershell
git clone https://github.com/jwm-dev/aeviternity.git
Set-Location aeviternity
docker version
kind version
kubectl version --client
$env:KUBECONFIG = Join-Path $PWD 'aevum.kubeconfig'
kind create cluster --name aevum --image kindest/node:v1.34.0 --kubeconfig "$env:KUBECONFIG" --wait 120s
kubectl config current-context
kubectl get nodes
kubectl get storageclass
~~~

Expect `kind-aevum`, one Ready node and a default standard StorageClass. In a fresh shell repeat the KUBECONFIG assignment. Keep that file private.

### 2. Create the Secret once per cluster

~~~powershell
kubectl apply -f k8s/namespace.yaml
./scripts/create-secret.ps1
kubectl -n aeviternity get secret redis-auth
~~~

The script checks the context, draws 32 random bytes in memory, then streams a Secret directly to kubectl. Redis mounts the configuration file and the Node processes receive the password by reference. Keep the existing Secret when redeploying. Never apply [the example](k8s/secret-template.yaml) or commit credentials, state or kubeconfig files. The ConfigMap holds only the datastore address and worker interval.

### 3. Load the public release

This SHA refers to the tested application release in [run 50447732010](https://github.com/jwm-dev/aeviternity/actions/runs/50447732010). Later commits with documentation and evidence also receive independent SHA tags.

~~~powershell
$image = 'ghcr.io/jwm-dev/aeviternity:0a4b474e4e8990c14708666bbe6b0665d003774f'
docker pull $image
docker tag $image aeviternity:1.0.1
kind load docker-image aeviternity:1.0.1 --name aevum
~~~

The local alias matches both Deployment manifests. To build from source instead, substitute the following for that block.

~~~powershell
docker build --provenance=false --sbom=false -t aeviternity:1.0.1 .
docker image ls aeviternity:1.0.1
kind load docker-image aeviternity:1.0.1 --name aevum
~~~

### 4. Deploy and verify

~~~powershell
kubectl apply -k k8s
foreach ($app in 'redis','engine','aeviternity') {
  kubectl -n aeviternity rollout status "deployment/$app" --timeout=120s
}
kubectl -n aeviternity get pods,deploy,svc,pvc,configmap
kubectl -n aeviternity port-forward --address 127.0.0.1 svc/aeviternity 18787:80
~~~

Expect two API pods, two engine pods, a Redis pod and a Bound 1 GiB PVC. Leave the terminal open and visit [the observatory](http://127.0.0.1:18787/). Check [/healthz](http://127.0.0.1:18787/healthz), [/ready](http://127.0.0.1:18787/ready) and [/api/status](http://127.0.0.1:18787/api/status). The first checkpoint takes several seconds. Stop forwarding with Ctrl+C before the drills.

### 5. Play and measure

* Drag to pan, scroll to zoom and press Space to hold the camera. The track reviews sampled history. Playback speed affects the camera only. Inspect a grazer or star, or use **Inspect** for the mechanism in view.
* **Relay a signal** goes to the live frontier. Pick a garden with sufficient energy. Select an empty destination to try founding a habitat, or an inhabited site to resupply. The map shows a proposed route. Transmit, then look under Recent signals. Try a short crossing first.
* A signal travels from the origin at light speed, rounded up to at least one ten-year step. An accepted launch costs about 5,617 PJ. Ships move at 0.005 c, within ten light-years. A garden can die before launch and a landing can fail. Choosing an occupied target restores up to 0.4 model water units if the carrier survives. The source list is a snapshot. Reopen the panel to refresh routes.
* Close the tab and come back. Use the **Live** count at the top to compare the last common year. Both worlds have the same starting conditions, weather sequence and autonomous policy. Only the shared world accepts interventions. Watch for changes in the number of living habitats. One comparison cannot prove that a strategy is generally better.
* Evidence [18](evidence/18-worker-recovery.png) shows a worker replacement. [19](evidence/19-paired-outcomes.png) shows a mission founded at tick 1,188 and a one-habitat difference at tick 1,206. Your results depend on dispatch timing.

### What the model can tell you

The continuous camera ties together several scales. The browser integrates a flat expansion model and uses an empirical star formation curve. Historical dates guide the lens. These calculations do not generate a particular galaxy or infer the date of life. A cellular automaton starts with six replicators. A separate 480-step island experiment models water, forage, births and deaths. Food availability feeds settlement budgets. A logistic learner predicts rain before each new label and passes its final weights to the first hypothetical habitat.

The field guide links the cosmology, history and consciousness sources. A sensory response or a successful prediction cannot establish sentience. The final flowering network represents interdependence. Neither consciousness nor universal expansion of life is a scripted win condition. Extinction is possible.

The Kubernetes workers compute the **future**. Each run starts by calculating 1,120 steps, then advances about one decade every two seconds. Redis holds a checkpoint of all active habitats, weights, reserves, sent routes and in-flight carriers. A random lease token fences stale commits. A barrier keeps the two runs within one step. The archive initially samples every eight steps and halves its sample count after 480 frames. The latest frame remains available separately. Recent signals roll off the display. Receipts are retained separately.

### 6. Test the application locally

Use a spare local Redis container for the integration test. Test keys have a fresh random prefix. No cluster is required.

~~~powershell
npm.cmd ci --ignore-scripts
docker run -d --name aev-test -p 127.0.0.1:16381:6379 redis:7.4.7-alpine
docker exec aev-test redis-cli ping
$env:TEST_REDIS_ADDR = '127.0.0.1:16381'
npm.cmd run lint
npm.cmd test
docker rm -f aev-test
Remove-Item Env:TEST_REDIS_ADDR
~~~

Expect PONG before running tests, eight passes and zero skips. Without TEST_REDIS_ADDR the Redis test skips. It checks competing claims, the clock barrier, an expired writer and a queued request. Other tests cover cooling, learning, recovery, energy, transit, browser parsing and unavailable storage.

To run without Kubernetes, start a new Redis container on a private Docker network and use the image from step 3.

~~~powershell
docker network create aev-demo
docker run -d --name aev-db --network aev-demo redis:7.4.7-alpine
docker run -d --name aev-sim --network aev-demo -e ROLE=worker -e REDIS_ADDR=aev-db:6379 aeviternity:1.0.1
docker run -d --name aev-web --network aev-demo -e REDIS_ADDR=aev-db:6379 -p 127.0.0.1:18182:8080 aeviternity:1.0.1
curl.exe -fsS http://127.0.0.1:18182/api/status
docker top aev-web -eo pid,uid,gid,args
~~~

Open [the local container](http://127.0.0.1:18182) after startup. This disposable example uses one worker for both runs. Remove only this demo with `docker rm -fv aev-web aev-sim aev-db` followed by `docker network rm aev-demo`.

## Recovery demonstration

Run on the lab cluster only. The observer uses a fresh TCP connection per request through ClusterIP. A port-forward can end when its selected pod goes away. The observer exits after an hour. Delete and reapply that pod if needed.

~~~powershell
kubectl apply -f k8s/client.yaml
kubectl -n aeviternity wait --for=condition=Ready pod/observer --timeout=90s
kubectl -n aeviternity get pvc
$record = kubectl -n aeviternity exec observer -- curl -fsS -H 'Content-Type: application/json' -d '{"from":63,"to":46}' http://aeviternity/api/signals | ConvertFrom-Json
$record
$uri = "http://aeviternity/api/signals/$($record.id)"
kubectl -n aeviternity exec observer -- curl -si $uri
./scripts/availability.ps1
kubectl -n aeviternity get deploy/aeviternity
kubectl -n aeviternity get pods
~~~

Keep the receipt. The API acknowledges a queued request even if the eventual launch fails. Expect 24 HTTP 200 responses and two available API replicas after the script deletes one. Now replace the single Redis pod. A brief outage is expected.

~~~powershell
kubectl -n aeviternity rollout restart deploy/redis
kubectl -n aeviternity rollout status deploy/redis --timeout=120s
kubectl -n aeviternity rollout status deploy/aeviternity --timeout=120s
kubectl -n aeviternity get pvc
kubectl -n aeviternity exec observer -- curl -si $uri
kubectl -n aeviternity logs -l app=aeviternity --prefix --tail=8
kubectl -n aeviternity describe pods -l app=aeviternity | Select-String 'Events:|Unhealthy|Started container'
docker exec aevum-control-plane crictl stats
~~~

The volume and receipt should match. The HTTP readiness probe returns 503 while Redis is unavailable. Look for a reconnect in the logs. Liveness remains independent. The node runtime supplies CPU and memory samples on Kind without metrics-server.

~~~powershell
$before = kubectl -n aeviternity exec observer -- curl -fsS http://aeviternity/api/status | ConvertFrom-Json
$before.living
kubectl -n aeviternity delete pod $before.living.worker
kubectl -n aeviternity rollout status deploy/engine --timeout=90s
Start-Sleep 12
kubectl -n aeviternity exec observer -- curl -fsS http://aeviternity/api/status
~~~

Expect a later tick and a different worker. If a load fails, check the context, the local alias and `kubectl -n aeviternity get events --sort-by=.lastTimestamp`. A Pending PVC needs a default StorageClass and a schedulable Redis pod. An unready API needs Redis and the same Secret in both tiers.

## Release controls

[Actions](.github/workflows/ci.yml) runs on PRs and pushes to main. Lint and the full test suite precede Docker build. Trivy exits 1 on critical findings. The main-only publish job has package write permission and pushes the scanned image archive tagged with the full Git SHA. Cluster deployment is manual. No cluster credentials enter CI.

The [gate drill](https://github.com/jwm-dev/aeviternity/actions/runs/50447066167) expected two founding habitats instead of one. Build and scan were skipped. The [patched PR](https://github.com/jwm-dev/aeviternity/actions/runs/50447625521) passed. Evidence 10–17 documents the initial 1.0.0 recovery run. The OS package update in 1.0.1 is reflected in the final build, local scan and worker test.

## Optional OpenTofu bonus

After step 2, use [infra/main.tf](infra/main.tf) and the included provider lock. The quota allows ten pods, two claims and 2 GiB of requested storage. Review the plan and confirm the apply.

~~~powershell
$env:TF_VAR_kubeconfig = $env:KUBECONFIG
tofu -chdir=infra init
tofu -chdir=infra validate
tofu -chdir=infra plan
tofu -chdir=infra apply
kubectl -n aeviternity get quota lab-budget
~~~

## Cleanup

Stop forwarding. If using OpenTofu, run `tofu -chdir=infra destroy` with the same kubeconfig variable and confirm removal of the quota. Deleting the cluster destroys its local data, including the PVC. Export any history first.

~~~powershell
kind delete cluster --name aevum --kubeconfig "$env:KUBECONFIG"
Remove-Item -LiteralPath ./aevum.kubeconfig -ErrorAction SilentlyContinue
Remove-Item Env:KUBECONFIG -ErrorAction SilentlyContinue
~~~
