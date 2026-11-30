$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$definitions = (& node (Join-Path $PSScriptRoot 'build-water-icons.cjs')) | ConvertFrom-Json
if($LASTEXITCODE -ne 0){throw 'Water icon vector generation failed'}
$outputDir = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../current-views'))
$sheet = [Drawing.Bitmap]::new(520,100)
$sheetGraphics = [Drawing.Graphics]::FromImage($sheet)
$sheetGraphics.Clear([Drawing.ColorTranslator]::FromHtml('#14394F'))
$font = [Drawing.Font]::new('Segoe UI',12)
$index=0
foreach($def in $definitions){
 $bitmap = [Drawing.Bitmap]::new([int]($def.width*4),[int]($def.height*4))
 $graphics = [Drawing.Graphics]::FromImage($bitmap)
 $background=if($def.background){$def.background}else{'#14394F'}
 $graphics.Clear([Drawing.ColorTranslator]::FromHtml($background))
 $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
 $graphics.ScaleTransform(($def.width/52*4),($def.height/44*4))
 foreach($shape in $def.shapes){
  $color = [Drawing.ColorTranslator]::FromHtml($shape.color)
  if($shape.type -eq 'rect'){
   $brush=[Drawing.SolidBrush]::new($color)
   $graphics.FillRectangle($brush,[single]$shape.x,[single]$shape.y,[single]$shape.w,[single]$shape.h)
   $brush.Dispose()
  }else{
   $pen=[Drawing.Pen]::new($color,[single]$shape.width)
   $pen.StartCap=[Drawing.Drawing2D.LineCap]::Round
   $pen.EndCap=[Drawing.Drawing2D.LineCap]::Round
   $graphics.DrawLine($pen,[single]$shape.x1,[single]$shape.y1,[single]$shape.x2,[single]$shape.y2)
   $pen.Dispose()
  }
 }
 $small=[Drawing.Bitmap]::new([int]$def.width,[int]$def.height)
 $smallGraphics=[Drawing.Graphics]::FromImage($small)
 $smallGraphics.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
 $smallGraphics.DrawImage($bitmap,0,0,[int]$def.width,[int]$def.height)
 $small.Save((Join-Path $outputDir ($def.name+'.png')),[Drawing.Imaging.ImageFormat]::Png)
 $previewNames=@('warming-level-unknown','warming-level-3-blue','warming-level-3-green','warming-level-3-yellow','warming-level-3-red')
 $slot=[Array]::IndexOf($previewNames,[string]$def.name)
 if($slot -ge 0){
  $sheetGraphics.DrawImage($small,($slot*104+26),6,52,44)
  $label=@('No data','< 35 C','35 - <37 C','37 - 40 C','> 40 C')[$slot]
  $sheetGraphics.DrawString($label,$font,[Drawing.Brushes]::White,($slot*104+9),58)
 }
 $smallGraphics.Dispose();$small.Dispose();$graphics.Dispose();$bitmap.Dispose()
 $index++
}
$sheet.Save((Join-Path $outputDir 'water-level-preview.png'),[Drawing.Imaging.ImageFormat]::Png)
$font.Dispose();$sheetGraphics.Dispose();$sheet.Dispose()
Write-Output 'Built level sprites with neutral, blue, green, yellow and red fills.'
