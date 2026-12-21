param([string]$Cluster="aevum")
# Run against the disposable lab only.
$ErrorActionPreference = 'Stop'
if ((kubectl config current-context) -ne "kind-$Cluster") { throw 'Select the requested Kind cluster first' }
$before = (kubectl -n aeviternity get pods -l app=aeviternity -o json | ConvertFrom-Json).items
$ready = @($before | Where-Object { $_.status.containerStatuses[0].ready -and !$_.metadata.deletionTimestamp })
if ($ready.Count -lt 2) { throw 'Need two ready replicas' }
$victim = $ready[0].metadata.name
kubectl -n aeviternity get pods -l app=aeviternity
$job = Start-Job -ArgumentList $victim,$Cluster -ScriptBlock {
    param($pod,$Cluster)
    Start-Sleep -Seconds 2
    [DateTime]::UtcNow.ToString("HH:mm:ss 'UTC - deleting replica'")
    kubectl --context "kind-$Cluster" -n aeviternity delete pod $pod --wait=false
    if ($LASTEXITCODE) { throw 'Pod deletion failed' }
    Start-Sleep -Seconds 2
    kubectl --context "kind-$Cluster" -n aeviternity get pods -l app=aeviternity
}
# New TCP connection per sample. Do not retry errors or pin a port-forward to a pod.
$probe = @'
i=0
while [ "$i" -lt 24 ]; do
  date -u +%H:%M:%S | tr '\n' ' '
  curl -sS --max-time 2 -o /dev/null -w '%{http_code} %header{x-replica}\n' http://aeviternity/api/status
  sleep 0.5
  i=$((i+1))
done
'@
'UTC       HTTP   X-Replica   (GET http://aeviternity/api/status)'
kubectl -n aeviternity exec observer -- sh -c ($probe -replace "`r","") | Tee-Object -Variable results | ForEach-Object { Write-Host $_ }
Receive-Job $job -Wait -AutoRemoveJob
$ok = @($results | Where-Object { $_ -match '^\d\d:\d\d:\d\d 200 aeviternity-' }).Count
"$ok/24 successful requests"
if ($ok -ne 24) { throw 'Availability check failed' }
kubectl -n aeviternity wait --for=delete pod/$victim --timeout=45s
kubectl -n aeviternity rollout status deployment/aeviternity --timeout=90s
if ($LASTEXITCODE) { throw 'Deployment did not recover' }
