param([string]$OutputFile=(Join-Path $PSScriptRoot '../build/preparation-preview.png'))
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$uiPreviewPlanFile=[IO.Path]::GetTempFileName()
& node (Join-Path $PSScriptRoot 'render-preparation-preview.cjs') $uiPreviewPlanFile
if($LASTEXITCODE -ne 0){throw 'Native preview metadata failed'}
$uiPreviewPlan=Get-Content -Raw -Encoding utf8 -LiteralPath $uiPreviewPlanFile | ConvertFrom-Json
function UiPreviewColor([int]$value){return [Drawing.Color]::FromArgb([int]([Math]::Round((($value -shr 11) -band 31)*255/31)),[int]([Math]::Round((($value -shr 5) -band 63)*255/63)),[int]([Math]::Round(($value -band 31)*255/31)))}
$uiPreviewBitmap=[Drawing.Bitmap]::new(1600,960)
$uiPreviewG=[Drawing.Graphics]::FromImage($uiPreviewBitmap)
$uiPreviewG.ScaleTransform(2,2)
$uiPreviewG.TextRenderingHint=[Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$uiPreviewBackground=[Drawing.Image]::FromFile($uiPreviewPlan.background)
$uiPreviewG.DrawImage($uiPreviewBackground,0,0,800,480)
$uiPreviewBackground.Dispose()
foreach($uiPreviewPicture in $uiPreviewPlan.pictures){
 $uiPreviewImage=[Drawing.Image]::FromFile($uiPreviewPicture.file)
 $uiPreviewG.DrawImage($uiPreviewImage,[int]$uiPreviewPicture.x,[int]$uiPreviewPicture.y,[int]$uiPreviewPicture.w,[int]$uiPreviewPicture.h)
 $uiPreviewImage.Dispose()
}
$uiPreviewFamily=[Drawing.FontFamily]::new('Segoe UI Semibold')
foreach($uiPreviewField in $uiPreviewPlan.fields){
 $uiPreviewSize=$uiPreviewField.height*$uiPreviewFamily.GetEmHeight([Drawing.FontStyle]::Regular)/$uiPreviewFamily.GetLineSpacing([Drawing.FontStyle]::Regular)
 $uiPreviewFont=[Drawing.Font]::new($uiPreviewFamily,[single]$uiPreviewSize,[Drawing.FontStyle]::Regular,[Drawing.GraphicsUnit]::Pixel)
 $uiPreviewBrush=[Drawing.SolidBrush]::new((UiPreviewColor $uiPreviewField.pco))
 $uiPreviewFormat=[Drawing.StringFormat]::GenericTypographic.Clone()
 $uiPreviewFormat.FormatFlags=$uiPreviewFormat.FormatFlags -bor [Drawing.StringFormatFlags]::NoWrap
 $uiPreviewFormat.Alignment=if($uiPreviewField.xcen -eq 0){[Drawing.StringAlignment]::Near}else{[Drawing.StringAlignment]::Center}
 $uiPreviewFormat.LineAlignment=[Drawing.StringAlignment]::Center
 $uiPreviewRect=[Drawing.RectangleF]::new($uiPreviewField.x,$uiPreviewField.y,$uiPreviewField.w,$uiPreviewField.h)
 $uiPreviewSaved=$uiPreviewG.Save();$uiPreviewG.SetClip($uiPreviewRect)
 $uiPreviewG.DrawString([string]$uiPreviewField.txt,$uiPreviewFont,$uiPreviewBrush,$uiPreviewRect,$uiPreviewFormat)
 $uiPreviewG.Restore($uiPreviewSaved)
 $uiPreviewFormat.Dispose();$uiPreviewBrush.Dispose();$uiPreviewFont.Dispose()
}
$uiPreviewLedBrush=[Drawing.SolidBrush]::new((UiPreviewColor $uiPreviewPlan.led))
$uiPreviewG.FillEllipse($uiPreviewLedBrush,24,28,10,10)
$uiPreviewBitmap.Save([IO.Path]::GetFullPath($OutputFile),[Drawing.Imaging.ImageFormat]::Png)
$uiPreviewLedBrush.Dispose();$uiPreviewFamily.Dispose();$uiPreviewG.Dispose();$uiPreviewBitmap.Dispose()
Write-Output $uiPreviewPlan.method
