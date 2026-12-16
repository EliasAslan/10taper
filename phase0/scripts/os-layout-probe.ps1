# Phase 0 — read-only probe of the installed Windows keyboard layout, driven by
# PHYSICAL scan code.
#
# Why scan codes: the product reads KeyboardEvent.code, which Chromium derives
# from the scan code. A virtual-key driven probe (MapVirtualKeyEx(vk) -> scan)
# answers "what does this VK produce", which is not the same question as "what
# does this physical key produce". This script therefore enumerates scan codes
# and resolves each to its VK with MAPVK_VSC_TO_VK_EX.
#
# It sends NO input and never touches the foreground window, so it is safe to
# run while the user is working.
#
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File phase0/scripts/os-layout-probe.ps1

Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public class ProbeResult
{
    public int Result;
    public uint Vk;
    public string Pending;
    public string Committed;
}

public static class LayoutProbe
{
    [DllImport("user32.dll")] private static extern IntPtr GetKeyboardLayout(uint idThread);
    [DllImport("user32.dll")] private static extern uint MapVirtualKeyEx(uint uCode, uint uMapType, IntPtr dwhkl);
    [DllImport("user32.dll")] private static extern int ToUnicodeEx(uint wVirtKey, uint wScanCode, byte[] lpKeyState,
        StringBuilder pwszBuff, int cchBuff, uint wFlags, IntPtr dwhkl);
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();

    private const byte Down = 0x80;
    private const uint ScToVkEx = 3;   // MAPVK_VSC_TO_VK_EX
    private const uint VkToSc = 0;     // MAPVK_VK_TO_VSC

    private static byte[] State(bool shift, bool altgr)
    {
        byte[] state = new byte[256];
        if (shift) state[0x10] = Down;                         // VK_SHIFT
        if (altgr) { state[0x11] = Down; state[0x12] = Down; }  // VK_CONTROL + VK_MENU
        return state;
    }

    // Return the real characters. The JSON writer uses UTF-8, so escaping here
    // would turn U+005E into the six-character text "\u005E" and corrupt every
    // downstream comparison.
    private static string Escape(string value)
    {
        return value;
    }

    private static void Translate(uint vk, uint sc, bool shift, bool altgr, IntPtr layout,
        out int result, out string text)
    {
        StringBuilder buffer = new StringBuilder(16);
        result = ToUnicodeEx(vk, sc, State(shift, altgr), buffer, buffer.Capacity, 0, layout);
        text = buffer.ToString();
    }

    // Clears any pending dead key so the next probe is independent. The output
    // of this call is intentionally discarded.
    private static void Flush(IntPtr layout)
    {
        int result;
        string text;
        Translate(0x20, MapVirtualKeyEx(0x20, VkToSc, layout), false, false, layout,
            out result, out text);
    }

    public static IntPtr CurrentLayout()
    {
        return GetKeyboardLayout(GetCurrentThreadId());
    }

    public static uint VkForScan(uint scan)
    {
        return MapVirtualKeyEx(scan, ScToVkEx, CurrentLayout());
    }

    // result > 0: produced characters. result == 0: nothing. result < 0: dead key
    // whose pending accent is in Pending; Committed holds the standalone
    // character produced by flushing the dead key with Space.
    public static ProbeResult ProbeScan(uint scan, bool shift, bool altgr)
    {
        IntPtr layout = CurrentLayout();
        uint vk = MapVirtualKeyEx(scan, ScToVkEx, layout);

        int result;
        string text;
        Translate(vk, scan, shift, altgr, layout, out result, out text);

        ProbeResult probe = new ProbeResult();
        probe.Result = result;
        probe.Vk = vk;

        if (result < 0)
        {
            int flushResult;
            string flushed;
            Translate(0x20, MapVirtualKeyEx(0x20, VkToSc, layout), false, false, layout, out flushResult, out flushed);
            probe.Pending = Escape(text);
            probe.Committed = Escape(flushed);
        }
        else
        {
            probe.Pending = Escape(text);
            probe.Committed = Escape(text);
            Flush(layout);
        }

        return probe;
    }
}
"@

# Scan code -> KeyboardEvent.code, for the printable keys of an ISO keyboard.
$codeForScan = @{
    0x02 = 'Digit1'; 0x03 = 'Digit2'; 0x04 = 'Digit3'; 0x05 = 'Digit4'
    0x06 = 'Digit5'; 0x07 = 'Digit6'; 0x08 = 'Digit7'; 0x09 = 'Digit8'
    0x0A = 'Digit9'; 0x0B = 'Digit0'; 0x0C = 'Minus';  0x0D = 'Equal'
    0x10 = 'KeyQ'; 0x11 = 'KeyW'; 0x12 = 'KeyE'; 0x13 = 'KeyR'; 0x14 = 'KeyT'
    # Chromium names keys by US physical position: scan 0x15 is KeyY, scan 0x2C
    # is KeyZ. The Swiss legends are the opposite (0x15 prints z, 0x2C prints y).
    0x15 = 'KeyY'; 0x16 = 'KeyU'; 0x17 = 'KeyI'; 0x18 = 'KeyO'; 0x19 = 'KeyP'
    0x1A = 'BracketLeft'; 0x1B = 'BracketRight'
    0x1E = 'KeyA'; 0x1F = 'KeyS'; 0x20 = 'KeyD'; 0x21 = 'KeyF'; 0x22 = 'KeyG'
    0x23 = 'KeyH'; 0x24 = 'KeyJ'; 0x25 = 'KeyK'; 0x26 = 'KeyL'
    0x27 = 'Semicolon'; 0x28 = 'Quote'; 0x29 = 'Backquote'
    0x2B = 'Backslash'
    0x2C = 'KeyZ'; 0x2D = 'KeyX'; 0x2E = 'KeyC'; 0x2F = 'KeyV'; 0x30 = 'KeyB'
    0x31 = 'KeyN'; 0x32 = 'KeyM'; 0x33 = 'Comma'; 0x34 = 'Period'; 0x35 = 'Slash'
    0x39 = 'Space'; 0x56 = 'IntlBackslash'
}

$states = @(
    @{ Name = 'base';  Shift = $false; AltGr = $false },
    @{ Name = 'shift'; Shift = $true;  AltGr = $false },
    @{ Name = 'altgr'; Shift = $false; AltGr = $true  }
)

$rows = @()
foreach ($scan in ($codeForScan.Keys | Sort-Object)) {
    $vk = [LayoutProbe]::VkForScan([uint32]$scan)
    foreach ($state in $states) {
        $probe = [LayoutProbe]::ProbeScan([uint32]$scan, $state.Shift, $state.AltGr)
        if ($probe.Result -eq 0) { continue }

        $rows += [PSCustomObject]@{
            scanHex   = ('0x{0:X2}' -f $scan)
            code      = $codeForScan[$scan]
            vk        = ('0x{0:X2}' -f $probe.Vk)
            layer     = $state.Name
            result    = $probe.Result
            dead      = ($probe.Result -lt 0)
            pending   = $probe.Pending
            committed = $probe.Committed
        }
    }
}

# Only the characters Phase 0 must capture are interesting for review.
$wanted = [char[]]@('[', ']', '{', '}', '@', '|', '\', '^', '`', '~', [char]0x00B4, [char]0x00A8)
$wantedStrings = $wanted | ForEach-Object { [string]$_ }

$rows | Where-Object { $wantedStrings -contains $_.committed } |
    Format-Table scanHex, code, vk, layer, dead, pending, committed -AutoSize

$layoutHandle = [LayoutProbe]::CurrentLayout()

$payload = [PSCustomObject]@{
    probedAt     = (Get-Date).ToString('o')
    layoutHandle = ('0x{0:X8}' -f $layoutHandle.ToInt64())
    layout       = 'Swiss German (KBDSG, 00000807)'
    method       = 'ToUnicodeEx over scan codes (MAPVK_VSC_TO_VK_EX); read-only, no input sent'
    mappings     = $rows
}

$outDir = Join-Path $PSScriptRoot '..\results'
if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir | Out-Null }
$outFile = Join-Path $outDir 'os-layout-probe.json'
$json = $payload | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText($outFile, $json, (New-Object System.Text.UTF8Encoding($false)))

Write-Output ""
Write-Output ("Layout handle: " + $payload.layoutHandle)
Write-Output ("Total mappings captured: " + $rows.Count)
Write-Output ("Wrote: " + (Resolve-Path $outFile))
