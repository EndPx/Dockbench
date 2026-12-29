$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '../backend')
try {
    go run .
    if ($LASTEXITCODE) { throw 'Dockbench API exited with an error.' }
} finally {
    Pop-Location
}
