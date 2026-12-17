<#
.SYNOPSIS
    Builds and validates a clean Chrome Web Store (.zip) release package.
#>
[CmdletBinding()]
param(
    [string]$OutputDir = ""
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$ManifestPath = Join-Path $RepoRoot "manifest.json"

if (-not (Test-Path -LiteralPath $ManifestPath -PathType Leaf)) {
    throw "manifest.json not found at $ManifestPath"
}

try {
    $ManifestRaw = Get-Content -LiteralPath $ManifestPath -Raw -Encoding UTF8
    $Manifest = $ManifestRaw | ConvertFrom-Json
}
catch {
    throw "manifest.json is not valid JSON: $_"
}

foreach ($requiredField in @("manifest_version", "name", "version")) {
    if (-not ($Manifest.PSObject.Properties.Name -contains $requiredField) -or [string]::IsNullOrWhiteSpace([string]$Manifest.$requiredField)) {
        throw "manifest.json is missing required field: $requiredField"
    }
}

# Collect all files referenced directly by manifest.json
$ManifestReferencedFiles = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)

if ($Manifest.PSObject.Properties.Name -contains "background" -and $Manifest.background.service_worker) {
    [void]$ManifestReferencedFiles.Add(($Manifest.background.service_worker -replace '\\', '/'))
}
if ($Manifest.PSObject.Properties.Name -contains "action") {
    if ($Manifest.action.default_popup) {
        [void]$ManifestReferencedFiles.Add(($Manifest.action.default_popup -replace '\\', '/'))
    }
    if ($Manifest.action.PSObject.Properties.Name -contains "default_icon" -and $Manifest.action.default_icon) {
        foreach ($prop in $Manifest.action.default_icon.PSObject.Properties) {
            [void]$ManifestReferencedFiles.Add(([string]$prop.Value -replace '\\', '/'))
        }
    }
}
if ($Manifest.PSObject.Properties.Name -contains "options_ui" -and $Manifest.options_ui.page) {
    [void]$ManifestReferencedFiles.Add(($Manifest.options_ui.page -replace '\\', '/'))
}
if ($Manifest.PSObject.Properties.Name -contains "icons" -and $Manifest.icons) {
    foreach ($prop in $Manifest.icons.PSObject.Properties) {
        [void]$ManifestReferencedFiles.Add(([string]$prop.Value -replace '\\', '/'))
    }
}
if ($Manifest.PSObject.Properties.Name -contains "content_scripts" -and $Manifest.content_scripts) {
    foreach ($cs in $Manifest.content_scripts) {
        if ($cs.PSObject.Properties.Name -contains "js" -and $cs.js) {
            foreach ($jsFile in $cs.js) {
                [void]$ManifestReferencedFiles.Add(([string]$jsFile -replace '\\', '/'))
            }
        }
        if ($cs.PSObject.Properties.Name -contains "css" -and $cs.css) {
            foreach ($cssFile in $cs.css) {
                [void]$ManifestReferencedFiles.Add(([string]$cssFile -replace '\\', '/'))
            }
        }
    }
}

# Explicit runtime files (zero-build MV3 extension)
$RuntimeFiles = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
[void]$RuntimeFiles.Add("manifest.json")
foreach ($refFile in $ManifestReferencedFiles) {
    [void]$RuntimeFiles.Add($refFile)
}
foreach ($extraFile in @("popup.js", "options.js", "lib/tts-core.js", "lib/tts-core.mjs", "lib/mistral-voices.js")) {
    [void]$RuntimeFiles.Add($extraFile)
}

if ([string]::IsNullOrWhiteSpace($OutputDir)) {
    $OutputDir = Join-Path $RepoRoot "dist"
}
if (-not (Test-Path -LiteralPath $OutputDir)) {
    New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
}

$Version = [string]$Manifest.version
$ZipName = "twrctrl-radio-tts-$Version.zip"
$ZipPath = Join-Path $OutputDir $ZipName
if (Test-Path -LiteralPath $ZipPath) {
    Remove-Item -LiteralPath $ZipPath -Force
}

$TempStage = Join-Path ([System.IO.Path]::GetTempPath()) ("twrctrl-tts-stage-" + [System.Guid]::NewGuid().ToString("N"))

try {
    New-Item -ItemType Directory -Path $TempStage -Force | Out-Null

    foreach ($relPath in $RuntimeFiles) {
        $src = Join-Path $RepoRoot ($relPath -replace '/', '\')
        if (-not (Test-Path -LiteralPath $src -PathType Leaf)) {
            throw "Required runtime file missing on disk: $relPath"
        }
        $dst = Join-Path $TempStage ($relPath -replace '/', '\')
        $dstDir = Split-Path -Parent $dst
        if (-not (Test-Path -LiteralPath $dstDir)) {
            New-Item -ItemType Directory -Path $dstDir -Force | Out-Null
        }
        Copy-Item -LiteralPath $src -Destination $dst -Force
    }

    [System.IO.Compression.ZipFile]::CreateFromDirectory($TempStage, $ZipPath, [System.IO.Compression.CompressionLevel]::Optimal, $false)

    # Validate the generated .zip archive
    $Archive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
    try {
        $ZipEntries = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
        foreach ($entry in $Archive.Entries) {
            if (-not [string]::IsNullOrEmpty($entry.Name)) {
                [void]$ZipEntries.Add(($entry.FullName -replace '\\', '/'))
            }
        }

        if (-not $ZipEntries.Contains("manifest.json")) {
            throw "Archive validation failed: manifest.json missing from zip"
        }

        # Validate manifest.json inside the zip
        $ManifestEntry = $Archive.Entries | Where-Object { ($_.FullName -replace '\\', '/') -eq "manifest.json" } | Select-Object -First 1
        $Reader = [System.IO.StreamReader]::new($ManifestEntry.Open(), [System.Text.Encoding]::UTF8)
        try {
            $null = ($Reader.ReadToEnd() | ConvertFrom-Json)
        }
        finally {
            $Reader.Dispose()
        }

        # Verify all manifest-referenced files are inside the zip
        foreach ($refFile in $ManifestReferencedFiles) {
            if (-not $ZipEntries.Contains($refFile)) {
                throw "Archive validation failed: manifest-referenced file '$refFile' missing from zip"
            }
        }

        # Verify no forbidden files/directories are inside the zip
        $ForbiddenPatterns = @(
            '(^|/)\.git(/|$)',
            '(^|/)config\.local\.js$',
            '(^|/)tests(/|$)',
            '(^|/)docs(/|$)',
            '(^|/)\.tickets(/|$)',
            '(^|/)scripts(/|$)',
            '(^|/)dist(/|$)'
        )
        foreach ($entryPath in $ZipEntries) {
            foreach ($pattern in $ForbiddenPatterns) {
                if ($entryPath -match $pattern) {
                    throw "Archive validation failed: forbidden path '$entryPath' found in zip"
                }
            }
        }

        Write-Host "Successfully built and validated CWS package: $ZipPath ($($ZipEntries.Count) files)"
    }
    finally {
        $Archive.Dispose()
    }
}
finally {
    if (Test-Path -LiteralPath $TempStage) {
        Remove-Item -LiteralPath $TempStage -Recurse -Force
    }
}
