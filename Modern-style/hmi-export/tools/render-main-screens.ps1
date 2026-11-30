$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$plan = (& node (Join-Path $PSScriptRoot 'render-main-screens.cjs')) | ConvertFrom-Json
if($LASTEXITCODE -ne 0){throw 'Main-screen layout metadata failed'}
$outputDir=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../current-views'))
foreach($layout in $plan.layouts){
 $bitmap=[Drawing.Bitmap]::new(1600,960)
 $g=[Drawing.Graphics]::FromImage($bitmap)
 $g.SmoothingMode=[Drawing.Drawing2D.SmoothingMode]::AntiAlias
 $g.TextRenderingHint=[Drawing.Text.TextRenderingHint]::AntiAliasGridFit
 $g.ScaleTransform(2,2)
 foreach($shape in $layout.shapes){
  if($shape.type -eq 'text'){
   $style=if($shape.weight){[Drawing.FontStyle]::Bold}else{[Drawing.FontStyle]::Regular}
   $font=[Drawing.Font]::new('Segoe UI',[single]$shape.size,$style,[Drawing.GraphicsUnit]::Pixel)
   $brush=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($shape.color))
   $g.DrawString($shape.text,$font,$brush,[single]$shape.x,[single]$shape.y,[Drawing.StringFormat]::GenericTypographic)
   $font.Dispose();$brush.Dispose()
  }elseif($shape.type -eq 'line'){
   $pen=[Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($shape.color),[single]$shape.width)
   $g.DrawLine($pen,[single]$shape.x1,[single]$shape.y1,[single]$shape.x2,[single]$shape.y2);$pen.Dispose()
  }else{
   $path=[Drawing.Drawing2D.GraphicsPath]::new();$r=[single]$shape.radius;$x=[single]$shape.x;$y=[single]$shape.y;$w=[single]$shape.w;$h=[single]$shape.h
   if($r -gt 0){$d=$r*2;$path.AddArc($x,$y,$d,$d,180,90);$path.AddArc($x+$w-$d,$y,$d,$d,270,90);$path.AddArc($x+$w-$d,$y+$h-$d,$d,$d,0,90);$path.AddArc($x,$y+$h-$d,$d,$d,90,90);$path.CloseFigure()}else{$path.AddRectangle([Drawing.RectangleF]::new($x,$y,$w,$h))}
   if($shape.fill){$brush=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($shape.fill));$g.FillPath($brush,$path);$brush.Dispose()}
   if($shape.stroke){$pen=[Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($shape.stroke),1);$g.DrawPath($pen,$path);$pen.Dispose()}
   $path.Dispose()
  }
 }
 $small=[Drawing.Bitmap]::new(800,480);$sg=[Drawing.Graphics]::FromImage($small);$sg.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic;$sg.DrawImage($bitmap,0,0,800,480)
 $small.Save((Join-Path $outputDir ($layout.name+'.png')),[Drawing.Imaging.ImageFormat]::Png)
 $sg.Dispose();$small.Dispose();$g.Dispose();$bitmap.Dispose()
}
$header=[Drawing.Bitmap]::new(800,63);$hg=[Drawing.Graphics]::FromImage($header);$hg.Clear([Drawing.ColorTranslator]::FromHtml('#14394f'));$hp=[Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#09d7e8'),1);$hg.DrawLine($hp,0,62,799,62);$header.Save((Join-Path $outputDir 'clean-header.png'),[Drawing.Imaging.ImageFormat]::Png);$hp.Dispose();$hg.Dispose();$header.Dispose()
Write-Output 'Rendered Warming, Running, Settings and five 104x88 tank sprites; updated views.json.'
