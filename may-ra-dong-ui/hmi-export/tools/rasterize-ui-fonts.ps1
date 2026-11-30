param([string]$OutputDirectory=(Join-Path $PSScriptRoot '..\fonts'))
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
New-Item -ItemType Directory -Force -Path $OutputDirectory | Out-Null
$family=[Drawing.FontFamily]::new('Segoe UI Semibold')
$style=[Drawing.FontStyle]::Regular
$format=[Drawing.StringFormat]::GenericTypographic.Clone()
$format.FormatFlags=$format.FormatFlags -bor [Drawing.StringFormatFlags]::MeasureTrailingSpaces -bor [Drawing.StringFormatFlags]::NoWrap
$resources=@()
foreach($height in @(18,24,32,72,88,48)) {
  $fontSize=$height*$family.GetEmHeight($style)/$family.GetLineSpacing($style)
  $font=[Drawing.Font]::new($family,[single]$fontSize,$style,[Drawing.GraphicsUnit]::Pixel)
  $measureBitmap=[Drawing.Bitmap]::new(256,$height)
  $measureGraphics=[Drawing.Graphics]::FromImage($measureBitmap)
  $measureGraphics.TextRenderingHint=[Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $glyphs=@()
  foreach($code in 32..126) {
    $character=[string][char]$code
    $width=[int][Math]::Ceiling($measureGraphics.MeasureString($character,$font,256,$format).Width)
    if($code -ne 32){$width++}
    $width=[Math]::Max(1,$width)
    $bitmap=[Drawing.Bitmap]::new($width,$height,[Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics=[Drawing.Graphics]::FromImage($bitmap)
    $graphics.Clear([Drawing.Color]::Black)
    $graphics.TextRenderingHint=[Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $graphics.DrawString($character,$font,[Drawing.Brushes]::White,[single]0,[single]0,$format)
    $pixels=[byte[]]::new($width*$height)
    for($y=0;$y -lt $height;$y++) {
      for($x=0;$x -lt $width;$x++) {$pixels[$y*$width+$x]=$bitmap.GetPixel($x,$y).R}
    }
    $glyphs+=@{code=$code;width=$width;alpha=[Convert]::ToBase64String($pixels)}
    $graphics.Dispose(); $bitmap.Dispose()
  }
  $resources+=@{name="SegoeUI$height";family=$family.Name;height=$height;sizePixels=$fontSize;glyphs=$glyphs}
  $measureGraphics.Dispose(); $measureBitmap.Dispose(); $font.Dispose()
}
$resources | ConvertTo-Json -Depth 5 -Compress | Set-Content -LiteralPath (Join-Path $OutputDirectory 'rasterized.json') -Encoding utf8
$format.Dispose(); $family.Dispose()
Write-Output ('Rasterized '+$resources.Count+' Segoe UI Semibold fonts.')
