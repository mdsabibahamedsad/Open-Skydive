Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class OpenSkydiveKeys {
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
}
"@

[Console]::Out.WriteLine('ready')
[Console]::Out.Flush()

$wasDown = $false
while ($true) {
  $state = [OpenSkydiveKeys]::GetAsyncKeyState(0x1B)
  $down = (($state -band 0x8000) -ne 0)
  if ($down -and -not $wasDown) {
    [Console]::Out.WriteLine('esc')
    [Console]::Out.Flush()
  }
  $wasDown = $down
  Start-Sleep -Milliseconds 30
}
