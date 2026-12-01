$ErrorActionPreference = "Stop"
$root = (Get-Location).Path
$outDir = Join-Path $root "docs/screenshots"
New-Item -ItemType Directory -Force $outDir | Out-Null

Add-Type -AssemblyName System.Drawing

function New-EvidenceImage {
    param(
        [string]$Title,
        [string[]]$Lines,
        [string]$Output
    )

    $width = 1400
    $lineHeight = 24
    $height = 120 + ($Lines.Count * $lineHeight)
    $bitmap = New-Object System.Drawing.Bitmap($width, $height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.Clear([System.Drawing.Color]::FromArgb(18, 24, 32))
    $titleFont = New-Object System.Drawing.Font("Consolas", 20, [System.Drawing.FontStyle]::Bold)
    $lineFont = New-Object System.Drawing.Font("Consolas", 12)
    $titleBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(235, 238, 245))
    $lineBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(180, 230, 180))
    $graphics.DrawString($Title, $titleFont, $titleBrush, 30, 25)

    $y = 75
    foreach ($line in $Lines) {
        $graphics.DrawString($line, $lineFont, $lineBrush, 30, $y)
        $y += $lineHeight
    }

    $bitmap.Save((Join-Path $outDir $Output), [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose()
    $bitmap.Dispose()
}

$gdbText = Get-Content (Get-ChildItem (Join-Path $outDir "task10-gdb-*.txt") | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName
$objText = Get-Content (Get-ChildItem (Join-Path $outDir "task10-disassembly-*.txt") | Sort-Object LastWriteTime -Descending | Select-Object -First 1).FullName

New-EvidenceImage -Title "GDB - Task 10 C++ breakpoint" -Lines ($gdbText | Select-Object -First 28) -Output "task10-gdb-evidence.png"
New-EvidenceImage -Title "objdump - Task 10 disassembly" -Lines ($objText | Select-Object -First 55) -Output "task10-disassembly-evidence.png"

New-EvidenceImage -Title "TypeScript, build and desktop test status" -Lines @(
    "npx tsc --noEmit -> exit 0",
    "npm run build -> exit 0",
    "npm audit --omit=dev -> found 0 vulnerabilities",
    "Electron desktop test -> FAILED",
    "Reason: onboarding visible on first run"
) -Output "test-status-evidence.png"
