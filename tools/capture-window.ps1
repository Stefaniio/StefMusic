Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WinCap {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint f);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr ctx);
    public static int[] Rect(IntPtr h) {
        RECT r; GetWindowRect(h, out r);
        return new int[] { r.L, r.T, r.R - r.L, r.B - r.T };
    }
}
"@

# 关键：声明 DPI 感知，否则拿到的是被系统虚拟化后的窗口尺寸，截图会错位
try { [WinCap]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null } catch {}
try { [WinCap]::SetProcessDpiAwarenessContext([IntPtr](-3)) | Out-Null } catch {}

$out = $args[0]
$p = Get-Process stefmusic -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $p) { "no process"; exit 1 }
$h = $p.MainWindowHandle
if ($h -eq 0) { "no hwnd"; exit 1 }

[WinCap]::ShowWindow($h, 5) | Out-Null
[WinCap]::SetForegroundWindow($h) | Out-Null
Start-Sleep -Milliseconds 700

$r = [WinCap]::Rect($h)
$w = $r[2]; $ht = $r[3]
if ($w -le 0 -or $ht -le 0) { "bad size $w x $ht"; exit 1 }

$bmp = New-Object System.Drawing.Bitmap($w, $ht)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$hdc = $g.GetHdc()
$ok = [WinCap]::PrintWindow($h, $hdc, 2)
$g.ReleaseHdc($hdc)
$g.Dispose()
$bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
"captured ${w}x${ht} printwindow=$ok -> $out"
