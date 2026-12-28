param(
  [Parameter(Mandatory = $true)][string]$ServerIp,
  [Parameter(Mandatory = $true)][string]$KeyPath,
  [string]$User = "ubuntu",
  [switch]$IncludeSettings
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $KeyPath)) {
  throw "SSH key not found: $KeyPath"
}

# ssh/scp/tar failures do not stop PowerShell by themselves
function Assert-Ok($What) { if ($LASTEXITCODE -ne 0) { throw "$What failed (exit $LASTEXITCODE)" } }

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$Stage = Join-Path $env:TEMP ("vexel-upload-" + [guid]::NewGuid().ToString("N"))
$Archive = Join-Path $env:TEMP ("vexel-code-" + [guid]::NewGuid().ToString("N") + ".tar.gz")

Write-Host "==> Packing Vexel code (excluding node_modules, .git, dist)..."
tar -czf $Archive `
  --exclude="node_modules" `
  --exclude=".git" `
  --exclude="dist" `
  --exclude="*.log" `
  -C $RepoRoot .
Assert-Ok "Packing"

Write-Host "==> Uploading Vexel to ${User}@${ServerIp}:~/vexel ..."
ssh -i $KeyPath -o StrictHostKeyChecking=accept-new "${User}@${ServerIp}" "[ -d ~/.clipnaut ] && [ ! -e ~/.vexel ] && ln -s .clipnaut ~/.vexel; mkdir -p ~/vexel ~/.vexel"
Assert-Ok "Connecting to Oracle"
scp -i $KeyPath $Archive "${User}@${ServerIp}:~/vexel-code.tar.gz"
Assert-Ok "Upload"
ssh -i $KeyPath "${User}@${ServerIp}" "tar -xzf ~/vexel-code.tar.gz -C ~/vexel && rm -f ~/vexel-code.tar.gz && sed -i 's/\r$//' ~/vexel/deploy/oracle/setup.sh ~/vexel/deploy/oracle/voice-bridge.py && chmod +x ~/vexel/deploy/oracle/setup.sh ~/vexel/deploy/oracle/voice-bridge.py"
Assert-Ok "Unpacking on Oracle"
Remove-Item -Force $Archive -ErrorAction SilentlyContinue

if ($IncludeSettings) {
  $LocalData = ".vidiq-clone", ".clipnaut", ".vexel" | ForEach-Object { Join-Path $env:USERPROFILE $_ } | Where-Object { Test-Path $_ } | Select-Object -First 1
  if ($LocalData) {
    Write-Host "==> Copying Vexel settings & automations (JSON configs only, no big video files) from $LocalData ..."
    $JsonFiles = Get-ChildItem -Path $LocalData -File -Filter "*.json" | Where-Object { $_.Name -ne "remote.json" }
    foreach ($f in $JsonFiles) {
      scp -i $KeyPath $f.FullName "${User}@${ServerIp}:~/.vexel/$($f.Name)"
      Assert-Ok "Copying $($f.Name)"
    }
    Write-Host "    Copied $($JsonFiles.Count) config files (API keys, YouTube tokens, Telegram, automations)."
  } else {
    Write-Warning "No local Vexel data folder found to copy."
  }
}

Write-Host ""
Write-Host "Done! Now SSH into Oracle and run the installer:"
Write-Host "  ssh -i `"$KeyPath`" ${User}@${ServerIp}"
Write-Host "  bash ~/vexel/deploy/oracle/setup.sh"
