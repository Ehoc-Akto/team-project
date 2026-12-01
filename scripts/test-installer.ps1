param([string]$Installer, [string]$Output)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Drawing
$proc = Start-Process -FilePath $Installer -PassThru
try {
  $comboCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::ComboBox)
  $stages = @()
  $done = $false
  $deadline = (Get-Date).AddSeconds(45)
  while ((Get-Date) -lt $deadline -and !$done) {
    $window = $null
    $windows = [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    foreach ($candidate in $windows) {
      if ($candidate.Current.ProcessId -eq $proc.Id -and $candidate.Current.ClassName -eq '#32770' -and $candidate.Current.Name) { $window = $candidate; break }
    }
    if (!$window) { Start-Sleep -Milliseconds 400; continue }
    $children = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
    $names = @($children | ForEach-Object { $_.Current.Name } | Where-Object { $_ })
    $pageText = $names -join ' | '
    $stages += ,$names
    $names | Set-Content -Encoding UTF8 ($Output + '.stages.txt')
    if ($pageText -match 'Добро пожаловать|специализация|Настройка Byte AI') {
      throw 'Installer still shows welcome/preferences page'
    }
    $combos = $window.FindAll([System.Windows.Automation.TreeScope]::Descendants, $comboCondition)
    if ($combos.Count -ge 4) { throw 'Installer still shows preferences page' }
    if ($pageText -match 'Копирование файлов|Установка завершена|Завершение работы мастера|Completing') {
      throw 'Installer progressed past the first page; test must never install'
    }
    Start-Sleep -Milliseconds 400
    $rect = $window.Current.BoundingRectangle
    $bitmap = New-Object System.Drawing.Bitmap([int]$rect.Width, [int]$rect.Height)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.CopyFromScreen([int]$rect.X, [int]$rect.Y, 0, 0, $bitmap.Size)
    $bitmap.Save($Output, [System.Drawing.Imaging.ImageFormat]::Png)
    $graphics.Dispose()
    $bitmap.Dispose()
    @{ stages = $stages; screenshot = $Output; installed = $false } | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 ($Output + '.json')
    Write-Output 'PASS: installer first page has no welcome/preferences; no buttons clicked, installation not started'
    $done = $true
  }
  if (!$done) { throw 'Installer window not reached' }
} finally {
  if ($stages) { $stages | Set-Content -Encoding UTF8 ($Output + '.stages.txt') }
  if (!$proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  Get-Process | Where-Object { $_.Path -like '*installer-output*' } | Stop-Process -Force -ErrorAction SilentlyContinue
}