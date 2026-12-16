# Runs the setup on a Windows runner and takes a picture of every page, in English and
# Kurdish: welcome, location, installing, finished, already installed, update, newer
# version, uninstall and removed. Used by the Build workflow on pull requests so the
# setup's look can be checked without a Windows PC.
#   ./scripts/setup-shots.ps1 -Setup path\to\KEU_x.y.z_x64-setup.exe -Out shots
param([Parameter(Mandatory)] [string]$Setup, [string]$Out = 'shots')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class W {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
"@
[W]::SetProcessDPIAware() | Out-Null
New-Item -ItemType Directory -Force $Out | Out-Null
$key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\KEU'

function Find-Setup {
  for ($i = 0; $i -lt 60; $i++) {
    $p = Get-Process | Where-Object { $_.MainWindowTitle -match 'KEU' -and $_.ProcessName -notmatch 'keu-desktop' } | Select-Object -First 1
    if ($p) { return $p }
    Start-Sleep -Milliseconds 250
  }
  throw 'The setup window did not appear'
}
function Shot([string]$name, [int]$wait = 900) {
  Start-Sleep -Milliseconds $wait
  $h = (Find-Setup).MainWindowHandle
  $r = New-Object W+RECT
  [W]::GetWindowRect($h, [ref]$r) | Out-Null
  $w = $r.R - $r.L; $hh = $r.B - $r.T
  $bmp = New-Object System.Drawing.Bitmap $w, $hh
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $dc = $g.GetHdc(); [W]::PrintWindow($h, $dc, 2) | Out-Null; $g.ReleaseHdc($dc)
  $bmp.Save((Join-Path $Out "$name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose()
  Write-Host "$name ${w}x$hh"
}
function Keys([string]$k) {
  [W]::SetForegroundWindow((Find-Setup).MainWindowHandle) | Out-Null
  Start-Sleep -Milliseconds 300
  [System.Windows.Forms.SendKeys]::SendWait($k)
}
function Close-All {
  Start-Sleep -Milliseconds 500
  Get-Process | Where-Object { $_.MainWindowTitle -match 'KEU' -or $_.ProcessName -match '^(keu-desktop|Au_)' } | Stop-Process -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 1
}
function Step([string]$what, [scriptblock]$do) {
  try { & $do } catch { Write-Host "::warning::$what failed: $_"; Close-All }
}

foreach ($lang in @(@{ id = 1033; n = 'en' }, @{ id = 1170; n = 'ku' })) {
  $n = $lang.n; $arg = "/LANG=$($lang.id)"
  Step "$n install" {
    Start-Process $Setup $arg
    Shot "$n-01-welcome"; Keys '{ENTER}'
    Shot "$n-02-location"; Keys '{ENTER}'
    Shot "$n-03-installing" 150
    Shot "$n-04-finished" 4000; Keys '{ENTER}'
    Close-All
  }
  $version = (Get-ItemProperty $key -ErrorAction SilentlyContinue).DisplayVersion
  Step "$n already installed" { Start-Process $Setup $arg; Shot "$n-05-already-installed"; Close-All }
  Step "$n update" { Set-ItemProperty $key DisplayVersion '0.1.0'; Start-Process $Setup $arg; Shot "$n-06-update"; Close-All }
  Step "$n newer" { Set-ItemProperty $key DisplayVersion '9.0.0'; Start-Process $Setup $arg; Shot "$n-08-newer-installed"; Close-All }
  if ($version) { Set-ItemProperty $key DisplayVersion $version }
  Step "$n uninstall" {
    $un = ((Get-ItemProperty $key).UninstallString).Trim('"')
    Start-Process $un
    Shot "$n-07-uninstall"; Keys '{ENTER}'
    Shot "$n-09-removed" 4000; Keys '{ENTER}'
    Close-All
  }
}
Get-ChildItem $Out
