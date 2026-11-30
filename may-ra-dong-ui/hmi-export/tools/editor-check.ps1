param([long]$WindowHandle,[string]$OutputPrefix,[switch]$Compile,[string]$Action)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName Accessibility
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies @('Accessibility','System.Console','System.Collections') -IgnoreWarnings @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Collections.Generic;
using Accessibility;
public static class NextionCheck {
[StructLayout(LayoutKind.Sequential)] public struct RECT {public int Left,Top,Right,Bottom;}
public delegate bool EnumProc(IntPtr h, IntPtr p);
[DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h,EnumProc f,IntPtr p);
[DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder b,int n);
[DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,uint m,IntPtr w,StringBuilder b);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h,IntPtr d,int f);
[DllImport("oleacc.dll")] static extern int AccessibleObjectFromWindow(IntPtr h,uint id,ref Guid g,[MarshalAs(UnmanagedType.Interface)]out object o);
public static IntPtr[] Handles(IntPtr h){var result=new List<IntPtr>(); EnumChildWindows(h,(a,b)=>{result.Add(a);return true;},IntPtr.Zero);return result.ToArray();}
public static string Class(IntPtr h){var b=new StringBuilder(1000);GetClassName(h,b,b.Capacity);return b.ToString();}
public static string Text(IntPtr h){var b=new StringBuilder(500000);SendMessage(h,13,(IntPtr)b.Capacity,b);return b.ToString();}
public static bool Invoke(IntPtr h,string name){Guid g=new Guid("618736E0-3C3D-11CF-810C-00AA00389B71");object o;try{AccessibleObjectFromWindow(h,0xFFFFFFFC,ref g,out o);return Walk((IAccessible)o,name,0);}catch{return false;}}
static bool Walk(IAccessible a,string name,int d){if(a==null||d>10)return false;for(int i=0;i<=a.accChildCount;i++){try{if(a.get_accName(i)==name){a.accDoDefaultAction(i);return true;}if(i>0){var x=a.get_accChild(i);if(x is IAccessible && Walk((IAccessible)x,name,d+1))return true;}}catch{}}return false;}
}
"@
$h=[IntPtr]$WindowHandle
$children=[NextionCheck]::Handles($h)
if($Action){ $found=[NextionCheck]::Invoke($h,$Action); if(-not $found){foreach($child in $children){if([NextionCheck]::Invoke($child,$Action)){$found=$true;break}}}; Write-Output ($Action+': '+$found); Start-Sleep -Seconds 1 }
if($Compile){
 $invoked=[NextionCheck]::Invoke($h,'Compile')
 if(-not $invoked){foreach($child in $children){if([NextionCheck]::Invoke($child,'Compile')){$invoked=$true;break}}}
 "Compile invoked: $invoked"
 if(-not $invoked){throw 'Compile button not found'}
 Start-Sleep -Seconds 4
}
$log=@()
foreach($child in $children){
 $cls=[NextionCheck]::Class($child)
 if($cls -like '*RichEdit*'){$log += [NextionCheck]::Text($child)}
}
$log | Set-Content -LiteralPath ($OutputPrefix+'.log') -Encoding utf8
$rect=[NextionCheck+RECT]::new()
[NextionCheck]::GetWindowRect($h,[ref]$rect) | Out-Null
$bmp=[Drawing.Bitmap]::new($rect.Right-$rect.Left,$rect.Bottom-$rect.Top)
$graphics=[Drawing.Graphics]::FromImage($bmp)
$dc=$graphics.GetHdc()
[NextionCheck]::PrintWindow($h,$dc,2) | Out-Null
$graphics.ReleaseHdc($dc)
$bmp.Save($OutputPrefix+'.png')
$graphics.Dispose()
$bmp.Dispose()
$log
