param(
    [Parameter(Mandatory)] [string] $Output,
    [string] $Ref = 'HEAD'
)

$ErrorActionPreference = 'Stop'
$commit = git rev-parse --verify "$Ref^{commit}"
if ($LASTEXITCODE -ne 0) { throw 'The candidate must be a committed revision.' }
if (Test-Path -LiteralPath $Output) { throw 'Choose a new output directory.' }

$files = git ls-tree -r --name-only $commit | Where-Object {
    $_ -in 'LICENSE', 'NOTICE' -or
    $_ -match '^backend/(?:[^/]+\.(?:go|mod|sum)|migrations/\d+\.sql)$' -or
    $_ -match '^frontend/(?:package\.json|pnpm-lock\.yaml|stellar-demo(?:-local)?\.mjs|stellar-demo\.html|stellar-(?:verify|assets)\.mjs)$' -or
    $_ -match '^docs/stellar-judge/(?:(?:RUN|SNAPSHOT|DORAHACKS|HARNESSES)\.md|replay\.html|(?:mockusdc|codex-multi|claude-multi)-(?:receipt|journal)\.json)$'
}
if ($LASTEXITCODE -ne 0 -or 'docs/stellar-judge/SNAPSHOT.md' -notin $files) {
    throw 'The candidate is missing its run guide.'
}
New-Item -ItemType Directory -Path $Output | Out-Null
$archive = Join-Path (Resolve-Path -LiteralPath $Output) 'source.zip'
git archive --format=zip "--output=$archive" $commit -- @files
if ($LASTEXITCODE -ne 0) { throw 'Could not export committed sources.' }
$source = Join-Path $Output 'source'
Expand-Archive -LiteralPath $archive -DestinationPath $source
Copy-Item -LiteralPath (Join-Path $source 'docs/stellar-judge/SNAPSHOT.md') -Destination (Join-Path $source 'README.md')
Set-Content -LiteralPath (Join-Path $Output 'source-revision.txt') -Value $commit -Encoding ascii
Get-ChildItem -LiteralPath $source -Recurse -File | ForEach-Object {
    $_.FullName.Substring((Resolve-Path -LiteralPath $source).Path.Length + 1)
} | Set-Content -LiteralPath (Join-Path $Output 'files.txt') -Encoding utf8

$cleanArchive = Join-Path (Resolve-Path -LiteralPath $Output) 'clean-snapshot.zip'
tar.exe -a -cf $cleanArchive -C $source .
if ($LASTEXITCODE -ne 0) { throw 'Could not package the review snapshot.' }
$hash = (Get-FileHash -LiteralPath $cleanArchive -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath (Join-Path $Output 'SHA256SUMS.txt') -Value "$hash  clean-snapshot.zip" -Encoding ascii
