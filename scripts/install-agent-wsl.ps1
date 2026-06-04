param(
    [string]$TargetPath = ".",
    [string]$Distro = "",
    [switch]$SkipPiCheck
)

$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$scriptPath = (wsl.exe wslpath -a (Join-Path $repoRoot "scripts/install-agent.sh")).Trim()
if ([System.IO.Path]::IsPathRooted($TargetPath)) {
    $targetFullPath = [System.IO.Path]::GetFullPath($TargetPath)
} else {
    $targetFullPath = [System.IO.Path]::GetFullPath((Join-Path (Get-Location) $TargetPath))
}
$targetWslPath = (wsl.exe wslpath -a "$targetFullPath").Trim()

$envPrefix = ""
if ($SkipPiCheck) {
    $envPrefix = "SKIP_PI_CHECK=1 "
}

if ($Distro -eq "") {
    wsl.exe bash -lc "$envPrefix bash '$scriptPath' '$targetWslPath'"
} else {
    wsl.exe -d "$Distro" bash -lc "$envPrefix bash '$scriptPath' '$targetWslPath'"
}
