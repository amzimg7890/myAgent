param(
    [string]$TargetPath = ".",
    [string]$Distro = "",
    [switch]$SkipPiCheck
)

& (Join-Path $PSScriptRoot "install-agent-wsl.ps1") `
    -TargetPath $TargetPath `
    -Distro $Distro `
    -SkipPiCheck:$SkipPiCheck
