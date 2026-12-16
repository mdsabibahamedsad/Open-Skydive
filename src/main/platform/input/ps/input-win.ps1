$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Threading;

public static class OpenSkydiveInput {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public KEYBDINPUT ki; }

  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern void mouse_event(uint dwFlags, uint dx, uint dy, uint dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint uCode, uint uMapType);
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);

  const uint LEFTDOWN = 0x0002, LEFTUP = 0x0004, RIGHTDOWN = 0x0008, RIGHTUP = 0x0010, WHEEL = 0x0800;

  // Smooth move: SetCursorPos in small steps over roughly ms milliseconds.
  public static void Move(int x, int y, int ms) {
    POINT p; GetCursorPos(out p);
    if (ms <= 0) { SetCursorPos(x, y); return; }
    int steps = Math.Max(1, Math.Min(120, ms / 10));
    for (int i = 1; i <= steps; i++) {
      SetCursorPos(p.X + (x - p.X) * i / steps, p.Y + (y - p.Y) * i / steps);
      Thread.Sleep(10);
    }
    SetCursorPos(x, y);
  }

  public static void Click(bool right, int count) {
    for (int i = 0; i < count; i++) {
      if (right) { mouse_event(RIGHTDOWN, 0, 0, 0, UIntPtr.Zero); mouse_event(RIGHTUP, 0, 0, 0, UIntPtr.Zero); }
      else { mouse_event(LEFTDOWN, 0, 0, 0, UIntPtr.Zero); mouse_event(LEFTUP, 0, 0, 0, UIntPtr.Zero); }
      Thread.Sleep(60);
    }
  }

  public static void Drag(int x, int y, int x2, int y2, int ms) {
    Move(x, y, ms);
    Thread.Sleep(50);
    mouse_event(LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
    Thread.Sleep(80);
    Move(x2, y2, Math.Max(150, ms));
    Thread.Sleep(80);
    mouse_event(LEFTUP, 0, 0, 0, UIntPtr.Zero);
  }

  static void PressUnicode(char c) {
    INPUT[] a = new INPUT[2];
    a[0].type = 1; a[0].ki.wScan = c; a[0].ki.dwFlags = 0x0004;
    a[1].type = 1; a[1].ki.wScan = c; a[1].ki.dwFlags = 0x0006;
    SendInput(2, a, Marshal.SizeOf(typeof(INPUT)));
    Thread.Sleep(6);
  }

  public static void TypeText(string s) {
    foreach (char c in s) {
      if (c == '\r') continue;
      if (c == '\n') { Press(0x0D); Thread.Sleep(60); continue; }
      if (c == '\t') { Press(0x09); continue; }
      PressUnicode(c);
    }
  }

  public static void KeyDown(byte vk) { keybd_event(vk, (byte)MapVirtualKey(vk, 0), 0, UIntPtr.Zero); }
  public static void KeyUp(byte vk) { keybd_event(vk, (byte)MapVirtualKey(vk, 0), 2, UIntPtr.Zero); }
  public static void Press(byte vk) { KeyDown(vk); Thread.Sleep(25); KeyUp(vk); Thread.Sleep(15); }

  // Positive delta scrolls up (wheel away). Callers pass dy * 120 and this negates
  // it so a positive dy action (scroll down) sends a negative wheel delta.
  public static void Scroll(int delta) { mouse_event(WHEEL, 0, 0, unchecked((uint)delta), UIntPtr.Zero); }
}
"@

$vk = @{
  'ENTER' = 0x0D; 'RETURN' = 0x0D; 'TAB' = 0x09; 'ESC' = 0x1B; 'ESCAPE' = 0x1B;
  'BACKSPACE' = 0x08; 'DELETE' = 0x2E; 'DEL' = 0x2E; 'SPACE' = 0x20;
  'UP' = 0x26; 'DOWN' = 0x28; 'LEFT' = 0x25; 'RIGHT' = 0x27;
  'HOME' = 0x24; 'END' = 0x23; 'PAGEUP' = 0x21; 'PAGEDOWN' = 0x22;
  'CTRL' = 0x11; 'CONTROL' = 0x11; 'ALT' = 0x12; 'SHIFT' = 0x10; 'WIN' = 0x5B; 'CMD' = 0x5B; 'META' = 0x5B;
  'F1' = 0x70; 'F2' = 0x71; 'F3' = 0x72; 'F4' = 0x73; 'F5' = 0x74; 'F6' = 0x75;
  'F7' = 0x76; 'F8' = 0x77; 'F9' = 0x78; 'F10' = 0x79; 'F11' = 0x7A; 'F12' = 0x7B;
  '.' = 0xBE; ',' = 0xBC; '/' = 0xBF; '\' = 0xDC; '-' = 0xBD; '=' = 0xBB;
  ';' = 0xBA; "'" = 0xDE; '[' = 0xDB; ']' = 0xDD; '`' = 0xC0; '+' = 0xBB
}

function Get-Vk([string]$k) {
  $key = $k.Trim().ToUpperInvariant()
  if ($script:vk.ContainsKey($key)) { return [byte]$script:vk[$key] }
  if ($key.Length -eq 1) {
    $c = [int][char]$key
    if ($c -ge 48 -and $c -le 57) { return [byte]$c }
    if ($c -ge 65 -and $c -le 90) { return [byte]$c }
  }
  throw "Unknown key: $key"
}

[Console]::Out.WriteLine('ready')
[Console]::Out.Flush()

while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    $a = $line | ConvertFrom-Json
    switch ($a.type) {
      'ping' { }
      'move' { [OpenSkydiveInput]::Move([int]$a.x, [int]$a.y, [int]$a.ms) }
      'click' {
        [OpenSkydiveInput]::Move([int]$a.x, [int]$a.y, [int]$a.ms)
        [OpenSkydiveInput]::Click([bool]$a.right, [int]$a.count)
      }
      'drag' { [OpenSkydiveInput]::Drag([int]$a.x, [int]$a.y, [int]$a.x2, [int]$a.y2, [int]$a.ms) }
      'type' { [OpenSkydiveInput]::TypeText([string]$a.text) }
      # dy > 0 means scroll down. Wheel up is positive, so negate here.
      'scroll' { [OpenSkydiveInput]::Scroll(-[int]$a.dy * 120) }
      'key' {
        $keys = ([string]$a.keys).ToUpperInvariant() -split '\+'
        $codes = @()
        foreach ($k in $keys) { if ($k.Trim().Length -gt 0) { $codes += Get-Vk $k } }
        if ($codes.Count -gt 0) {
          for ($i = 0; $i -lt $codes.Count - 1; $i++) {
            [OpenSkydiveInput]::KeyDown($codes[$i])
            Start-Sleep -Milliseconds 15
          }
          [OpenSkydiveInput]::Press($codes[$codes.Count - 1])
          for ($i = $codes.Count - 2; $i -ge 0; $i--) {
            [OpenSkydiveInput]::KeyUp($codes[$i])
          }
        }
      }
      default { throw "Unknown input action: $($a.type)" }
    }
    [Console]::Out.WriteLine('ok')
    [Console]::Out.Flush()
  } catch {
    [Console]::Out.WriteLine('err ' + $_.Exception.Message)
    [Console]::Out.Flush()
  }
}
