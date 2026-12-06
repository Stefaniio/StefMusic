# Sample memory of a process tree (host + all descendants, e.g. WebView2).
# Usage:
#   powershell -ExecutionPolicy Bypass -File tools\measure-memory.ps1 -Exe <exe> -Seconds 15 -Label tauri
#   ... -EnvName STEF_WEBVIEW_DIR -EnvValue <dir>  sets an env var for the child before launch.
param(
    [Parameter(Mandatory = $true)][string]$Exe,
    [int]$Seconds = 15,
    [string]$Label = "app",
    [string]$WorkDir = "",
    [string]$EnvName = "",
    [string]$EnvValue = "",
    [string]$Csv = ""
)

$ErrorActionPreference = "Stop"
$exePath = (Resolve-Path $Exe).Path
if (-not $WorkDir) { $WorkDir = Split-Path $exePath -Parent }

function Get-Tree([int]$rootId) {
    $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name, CommandLine
    $byParent = @{}
    foreach ($p in $all) {
        if (-not $byParent.ContainsKey([int]$p.ParentProcessId)) {
            $byParent[[int]$p.ParentProcessId] = @()
        }
        $byParent[[int]$p.ParentProcessId] += $p
    }
    $ids = New-Object System.Collections.Generic.List[int]
    $queue = New-Object System.Collections.Generic.Queue[int]
    $queue.Enqueue($rootId)
    while ($queue.Count -gt 0) {
        $id = $queue.Dequeue()
        if ($ids.Contains($id)) { continue }
        $ids.Add($id)
        if ($byParent.ContainsKey($id)) {
            foreach ($c in $byParent[$id]) { $queue.Enqueue([int]$c.ProcessId) }
        }
    }
    return $ids
}

function Get-Sample([int]$rootId) {
    $ids = Get-Tree $rootId
    $rows = @()
    foreach ($id in $ids) {
        $p = Get-Process -Id $id -ErrorAction SilentlyContinue
        if ($null -eq $p) { continue }
        $rows += [pscustomobject]@{
            PID    = $id
            Name   = $p.ProcessName
            PrivMB = [math]::Round($p.PrivateMemorySize64 / 1MB, 1)
            WorkMB = [math]::Round($p.WorkingSet64 / 1MB, 1)
        }
    }
    return $rows
}

if ($EnvName) { Set-Item -Path "Env:$EnvName" -Value $EnvValue }

$proc = Start-Process -FilePath $exePath -WorkingDirectory $WorkDir -PassThru
Write-Host "[$Label] started pid=$($proc.Id) exe=$exePath"

$peakPriv = 0.0
$peakWork = 0.0
$samples = @()
for ($i = 0; $i -lt $Seconds; $i++) {
    Start-Sleep -Seconds 1
    if ($proc.HasExited) {
        Write-Host "[$Label] process exited early"
        break
    }
    $rows = Get-Sample $proc.Id
    if ($rows.Count -eq 0) { continue }
    $priv = [math]::Round(($rows | Measure-Object PrivMB -Sum).Sum, 1)
    $work = [math]::Round(($rows | Measure-Object WorkMB -Sum).Sum, 1)
    if ($priv -gt $peakPriv) { $peakPriv = $priv }
    if ($work -gt $peakWork) { $peakWork = $work }
    $samples += [pscustomobject]@{ T = $i + 1; Processes = $rows.Count; PrivMB = $priv; WorkMB = $work }
}

$final = Get-Sample $proc.Id
Write-Host ""
Write-Host "[$Label] timeline (sum of process tree):"
$samples | Format-Table -AutoSize | Out-String | Write-Host
Write-Host "[$Label] final per-process:"
$final | Sort-Object PrivMB -Descending | Format-Table -AutoSize | Out-String | Write-Host
$finalPriv = [math]::Round(($final | Measure-Object PrivMB -Sum).Sum, 1)
$finalWork = [math]::Round(($final | Measure-Object WorkMB -Sum).Sum, 1)
Write-Host ("[$Label] PEAK private={0}MB working={1}MB | FINAL private={2}MB working={3}MB | processes={4}" -f `
        $peakPriv, $peakWork, $finalPriv, $finalWork, @($final).Count)

if ($Csv) {
    $out = $samples | Select-Object @{n = "Label"; e = { $Label } }, *
    $out | Export-Csv -Path $Csv -NoTypeInformation -Encoding utf8
}

# Kill the whole tree. taskkill /T is more reliable than Stop-Process for WebView2 children.
if (-not $proc.HasExited) {
    taskkill.exe /PID $proc.Id /T /F 2>$null | Out-Null
}
Start-Sleep -Milliseconds 800
$left = Get-Process -Id $proc.Id -ErrorAction SilentlyContinue
if ($left) {
    Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
    Write-Host "[$Label] warn: root process still alive, forced stop"
}
if ($EnvName) { Remove-Item -Path "Env:$EnvName" -ErrorAction SilentlyContinue }
Write-Host "[$Label] stopped"
