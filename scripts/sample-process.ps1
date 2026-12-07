param([int]$TargetProcessId, [int]$IntervalMs = 400)
while ($true) {
  $benchmarkProcess = Get-Process -Id $TargetProcessId -ErrorAction SilentlyContinue
  if ($null -eq $benchmarkProcess) { break }
  @{ rssMiB = $benchmarkProcess.WorkingSet64 / 1MB } | ConvertTo-Json -Compress
  Start-Sleep -Milliseconds $IntervalMs
}
