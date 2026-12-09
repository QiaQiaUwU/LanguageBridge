# 创建 / 修复 LanguageBridge 桌面和开始菜单图标。每一步都打印出来，失败时能看到原因。
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$vbs  = Join-Path $root 'LanguageBridge.vbs'
$ico  = Join-Path $root 'public\icon.ico'
$wsh  = New-Object -ComObject WScript.Shell
Write-Host "项目位置：$root"
if (-not (Test-Path $vbs)) { Write-Host "[失败] 找不到 $vbs ，请确认覆盖包已完整解压到这个文件夹" -ForegroundColor Red; exit 1 }

$targets = @(
  @{ Name = '桌面';     Dir = [Environment]::GetFolderPath('Desktop') },
  @{ Name = '开始菜单'; Dir = [Environment]::GetFolderPath('Programs') }
)
foreach ($t in $targets) {
  $dir = $t.Dir
  Write-Host ""
  Write-Host "[$($t.Name)] $dir"
  # 清掉指向本项目、目标已不存在的旧图标（比如指向 start_silent.vbs 的）
  Get-ChildItem -LiteralPath $dir -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $lk = $wsh.CreateShortcut($_.FullName)
      $arg = ($lk.Arguments -replace '"', '').Trim()
      $dead = ($arg.StartsWith($root, 'OrdinalIgnoreCase') -and -not (Test-Path -LiteralPath $arg)) -or
              ($lk.TargetPath.StartsWith($root, 'OrdinalIgnoreCase') -and -not (Test-Path -LiteralPath $lk.TargetPath))
      if ($dead) { Remove-Item -LiteralPath $_.FullName -Force; Write-Host "  删除失效图标：$($_.Name)" }
    } catch { }
  }
  $lnk = Join-Path $dir 'LanguageBridge.lnk'
  try {
    $s = $wsh.CreateShortcut($lnk)
    $s.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
    $s.Arguments = '"' + $vbs + '"'
    $s.WorkingDirectory = $root
    $s.Description = 'LanguageBridge'
    if (Test-Path $ico) { $s.IconLocation = "$ico,0" }
    $s.Save()
    if (Test-Path -LiteralPath $lnk) { Write-Host "  已创建：$lnk" -ForegroundColor Green }
    else { Write-Host "  [失败] 保存后文件不存在（可能被安全软件拦截）" -ForegroundColor Red }
  } catch {
    Write-Host "  [失败] $($_.Exception.Message)" -ForegroundColor Red
  }
}
