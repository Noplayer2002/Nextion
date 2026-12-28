param([switch]$WithPreviews)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$assetsDir = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\assets'))
New-Item -ItemType Directory -Path $assetsDir -Force | Out-Null

function New-RoundedRect([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
    $path = [Drawing.Drawing2D.GraphicsPath]::new()
    if ($r -gt 0) {
        $d = $r * 2
        $path.AddArc($x, $y, $d, $d, 180, 90)
        $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
        $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
        $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
        $path.CloseFigure()
    } else {
        $path.AddRectangle([Drawing.RectangleF]::new($x, $y, $w, $h))
    }
    return $path
}

function Draw-MedButton($g, [single]$x, [single]$y, [single]$w, [single]$h, [string]$label, [string]$iconType, [bool]$isActive = $false, [string]$tone = '') {
    # Raised 3D drop shadow so idle buttons clearly protrude above the surface
    $shPath = New-RoundedRect ($x + 1) ($y + 2) $w $h 4.5
    $shBrush = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(88, 16, 33, 58))
    $g.FillPath($shBrush, $shPath)
    $shBrush.Dispose(); $shPath.Dispose()

    if ($tone -eq 'green') {
        $c1 = '#22A060'; $c2 = '#146C43'; $borderCol = '#0C452A'; $hiCol = '#7AE0AD'; $shadeCol = '#0B3E25'; $txtColor = '#FFFFFF'
    } elseif ($tone -eq 'red') {
        $c1 = '#E03B48'; $c2 = '#A61E24'; $borderCol = '#680F14'; $hiCol = '#FF9AA2'; $shadeCol = '#660F14'; $txtColor = '#FFFFFF'
    } elseif ($isActive) {
        $c1 = '#2B5B94'; $c2 = '#17375F'; $borderCol = '#0E223D'; $hiCol = '#6BA0DB'; $shadeCol = '#0F2542'; $txtColor = '#FFFFFF'
    } else {
        $c1 = '#D5D8CE'; $c2 = '#969A8E'; $borderCol = '#333C46'; $hiCol = '#F7F9F2'; $shadeCol = '#6B7066'; $txtColor = '#182230'
    }
    $bgBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new($x, $y),
        [Drawing.PointF]::new($x, $y + $h),
        [Drawing.ColorTranslator]::FromHtml($c1),
        [Drawing.ColorTranslator]::FromHtml($c2)
    )
    $path = New-RoundedRect $x $y $w $h 4
    $g.FillPath($bgBrush, $path)
    $bgBrush.Dispose()

    $darkPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($borderCol), 1.3)
    $lightPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($hiCol), 1.2)
    $shadePen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($shadeCol), 1.2)
    $g.DrawPath($darkPen, $path)
    $g.DrawLine($lightPen, $x + 1.5, $y + 1.5, $x + $w - 2.5, $y + 1.5)
    $g.DrawLine($lightPen, $x + 1.5, $y + 1.5, $x + 1.5, $y + $h - 2.5)
    $g.DrawLine($shadePen, $x + 2, $y + $h - 1.5, $x + $w - 2, $y + $h - 1.5)
    $g.DrawLine($shadePen, $x + $w - 1.5, $y + 2, $x + $w - 1.5, $y + $h - 2)
    $darkPen.Dispose(); $lightPen.Dispose(); $shadePen.Dispose(); $path.Dispose()

    $textX = $x + 10
    if ($iconType -eq 'play') {
        $pts = @(
            [Drawing.PointF]::new($x + 16, $y + $h / 2 - 7),
            [Drawing.PointF]::new($x + 16, $y + $h / 2 + 7),
            [Drawing.PointF]::new($x + 26, $y + $h / 2)
        )
        $b = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#2E9C40'))
        $g.FillPolygon($b, $pts)
        $b.Dispose()
        $textX = $x + 32
    } elseif ($iconType -eq 'back') {
        $pts = @(
            [Drawing.PointF]::new($x + 23, $y + $h / 2 - 6),
            [Drawing.PointF]::new($x + 23, $y + $h / 2 + 6),
            [Drawing.PointF]::new($x + 13, $y + $h / 2)
        )
        $b = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1B3C6C'))
        $g.FillPolygon($b, $pts)
        $b.Dispose()
        $textX = $x + 29
    } elseif ($iconType -eq 'barcode') {
        $p = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#1B3C6C'), 1.8)
        foreach ($dx in @(14, 18, 21, 25, 28)) {
            $g.DrawLine($p, $x + $dx, $y + 9, $x + $dx, $y + $h - 9)
        }
        $p.Dispose()
        $textX = $x + 34
    } elseif ($iconType -eq 'folder') {
        $b = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#E6C465'))
        $g.FillRectangle($b, $x + 9, $y + 10, 14, 12)
        $g.FillRectangle($b, $x + 9, $y + 7, 7, 3)
        $b.Dispose()
        $textX = $x + 28
    } elseif ($iconType -eq 'chev_left' -or $iconType -eq 'chev_right') {
        $cx = $x + $w / 2.0
        $cy = $y + $h / 2.0
        $p = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#182230'), 2.3)
        $p.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
        $p.StartCap = [Drawing.Drawing2D.LineCap]::Round
        $p.EndCap = [Drawing.Drawing2D.LineCap]::Round
        if ($iconType -eq 'chev_left') {
            $g.DrawLines($p, @([Drawing.PointF]::new($cx - 0.5, $cy - 5.5), [Drawing.PointF]::new($cx - 6.5, $cy), [Drawing.PointF]::new($cx - 0.5, $cy + 5.5)))
            $g.DrawLines($p, @([Drawing.PointF]::new($cx + 6.5, $cy - 5.5), [Drawing.PointF]::new($cx + 0.5, $cy), [Drawing.PointF]::new($cx + 6.5, $cy + 5.5)))
        } else {
            $g.DrawLines($p, @([Drawing.PointF]::new($cx - 6.5, $cy - 5.5), [Drawing.PointF]::new($cx - 0.5, $cy), [Drawing.PointF]::new($cx - 6.5, $cy + 5.5)))
            $g.DrawLines($p, @([Drawing.PointF]::new($cx + 0.5, $cy - 5.5), [Drawing.PointF]::new($cx + 6.5, $cy), [Drawing.PointF]::new($cx + 0.5, $cy + 5.5)))
        }
        $p.Dispose()
    }

    $font = [Drawing.Font]::new('Segoe UI', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $txtBrush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($txtColor))
    $sf = [Drawing.StringFormat]::new()
    $sf.LineAlignment = [Drawing.StringAlignment]::Center
    if ($label) {
        if ($iconType -eq 'center') {
            $sf.Alignment = [Drawing.StringAlignment]::Center
            $g.DrawString($label, $font, $txtBrush, [Drawing.RectangleF]::new($x, $y, $w, $h), $sf)
        } else {
            $g.DrawString($label, $font, $txtBrush, [Drawing.RectangleF]::new($textX, $y, $w - ($textX - $x) - 4, $h), $sf)
        }
    }
    $font.Dispose(); $txtBrush.Dispose(); $sf.Dispose()
}

function Draw-Card($g, [single]$x, [single]$y, [single]$w, [single]$h, [string]$kicker = '') {
    $path = New-RoundedRect $x $y $w $h 10
    $brush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new($x, $y), [Drawing.PointF]::new($x, $y + $h),
        [Drawing.ColorTranslator]::FromHtml('#EEF4FB'), [Drawing.ColorTranslator]::FromHtml('#D7E2EF')
    )
    $g.FillPath($brush, $path); $brush.Dispose()
    $pen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#48658C'), 1.6)
    $g.DrawPath($pen, $path); $pen.Dispose(); $path.Dispose()

    if ($kicker) {
        $fK = [Drawing.Font]::new('Segoe UI', 11, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $bK = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1C5B8C'))
        $g.DrawString($kicker, $fK, $bK, $x + 16, $y + 12)
        $fK.Dispose(); $bK.Dispose()
    }
}

function Draw-Well($g, [single]$x, [single]$y, [single]$w, [single]$h, [string]$fill = '#C8D6E8', [string]$border = '#48648B', [single]$r = 6) {
    $path = New-RoundedRect $x $y $w $h $r
    $b = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($fill))
    $p = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($border), 1.4)
    $g.FillPath($b, $path); $g.DrawPath($p, $path)
    $b.Dispose(); $p.Dispose(); $path.Dispose()
}

function Draw-WifiIcon($g, [single]$x, [single]$y, [single]$w, [single]$h, [int]$state) {
    $cx = $x + $w / 2.0
    $cy = $y + $h - 4.5
    $col = switch ($state) {
        0 { '#7C93B0' }
        1 { '#F4F8FF' }
        2 { '#FF8A65' }
        default { '#56EA8A' }
    }
    $pen1 = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($col), 2.8)
    $pen1.StartCap = [Drawing.Drawing2D.LineCap]::Round; $pen1.EndCap = [Drawing.Drawing2D.LineCap]::Round
    $g.DrawArc($pen1, $cx - 16.0, $cy - 16.0, 32.0, 32.0, 220, 100)
    $g.DrawArc($pen1, $cx - 11.0, $cy - 11.0, 22.0, 22.0, 220, 100)
    $g.DrawArc($pen1, $cx - 6.2,  $cy - 6.2,  12.4, 12.4, 220, 100)
    $dotB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($col))
    $g.FillEllipse($dotB, $cx - 2.7, $cy - 2.7, 5.4, 5.4)
    $dotB.Dispose(); $pen1.Dispose()

    if ($state -eq 0) {
        $slashPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#FF6B7B'), 2.2)
        $slashPen.StartCap = [Drawing.Drawing2D.LineCap]::Round; $slashPen.EndCap = [Drawing.Drawing2D.LineCap]::Round
        $g.DrawLine($slashPen, $x + 5, $y + $h - 4, $x + $w - 5, $y + 3)
        $slashPen.Dispose()
    } elseif ($state -eq 2) {
        $bErr = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#FFD166'))
        $fErr = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $g.DrawString('!', $fErr, $bErr, $x + $w - 8, $y - 1)
        $bErr.Dispose(); $fErr.Dispose()
    }
}

function Draw-ScannerGunIcon($g, [single]$x, [single]$y, [single]$w, [single]$h, [string]$strokeHex, [single]$penW = 1.9) {
    $st = $g.Save()
    $g.TranslateTransform($x, $y)
    $g.ScaleTransform($w / 24.0, $h / 24.0)
    $p = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($strokeHex), $penW)
    $p.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
    $p.StartCap = [Drawing.Drawing2D.LineCap]::Round
    $p.EndCap = [Drawing.Drawing2D.LineCap]::Round

    # Handheld barcode scanner gun silhouette (Icon #1 style, no barcode bars)
    $pts = @(
        [Drawing.PointF]::new(3.2, 5.2),
        [Drawing.PointF]::new(6.5, 4.0),
        [Drawing.PointF]::new(19.8, 4.2),
        [Drawing.PointF]::new(21.4, 5.6),
        [Drawing.PointF]::new(19.6, 11.4),
        [Drawing.PointF]::new(13.8, 11.4),
        [Drawing.PointF]::new(12.2, 12.2),
        [Drawing.PointF]::new(11.6, 14.2),
        [Drawing.PointF]::new(10.0, 14.4),
        [Drawing.PointF]::new(8.2, 20.6),
        [Drawing.PointF]::new(5.8, 21.4),
        [Drawing.PointF]::new(3.8, 20.2),
        [Drawing.PointF]::new(5.8, 12.0),
        [Drawing.PointF]::new(2.8, 9.6),
        [Drawing.PointF]::new(2.4, 6.8)
    )
    $g.DrawPolygon($p, $pts)
    $g.DrawLine($p, 4.4, 7.2, 18.6, 7.2)
    $g.DrawArc($p, 10.6, 11.4, 3.0, 3.2, 95, 130)
    $p.Dispose()
    $g.Restore($st)
}

function Draw-UsbIcon($g, [single]$x, [single]$y, [single]$w, [single]$h, [string]$kind) {
    if ($kind -eq 'unknown' -or $kind -eq '0') {
        $strokeCol = if ($kind -eq 'unknown') { '#738EAD' } else { '#9AB7D8' }
        $p = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($strokeCol), 1.8)
        $p.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
        $r = New-RoundedRect ($x + 4) ($y + 7) 26 14 2.5
        $g.DrawPath($p, $r); $r.Dispose()
        $g.DrawRectangle($p, $x + 9, $y + 11, 16, 6)
        $p.Dispose()
        if ($kind -eq 'unknown') {
            $bQ = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#F2C14E'))
            $fQ = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
            $g.DrawString('?', $fQ, $bQ, $x + 25, $y - 1)
            $bQ.Dispose(); $fQ.Dispose()
        }
    } elseif ($kind -eq '1') {
        # USB Flash Drive (Icon #9 style, NO barcode bars, synced clinical blue)
        $col = [Drawing.ColorTranslator]::FromHtml('#4CC3FF')
        $p = [Drawing.Pen]::new($col, 1.8)
        $p.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
        $g.DrawRectangle($p, $x + 10, $y + 2, 14, 7.5)
        $g.DrawRectangle($p, $x + 13, $y + 4.3, 2.5, 2.5)
        $g.DrawRectangle($p, $x + 18.5, $y + 4.3, 2.5, 2.5)
        $body = New-RoundedRect ($x + 7) ($y + 9.5) 20 14.5 5
        $g.DrawPath($p, $body); $body.Dispose()
        $g.DrawEllipse($p, $x + 11.5, $y + 12.5, 11, 8.5)
        $p.Dispose()
    } elseif ($kind -eq '2') {
        # Handheld Barcode Scanner Gun (Icon #1 style, NO barcode bars, synced clinical blue)
        Draw-ScannerGunIcon $g ($x + 3) ($y + 1) 28 24 '#4CC3FF' 1.65
    }
}

function Draw-WaterLevelIcon($g, [single]$x, [single]$y, [single]$w, [single]$h, [string]$levelState, [string]$tone = 'blue') {
    $sx = $w / 52.0; $sy = $h / 44.0
    $st = $g.Save()
    $g.TranslateTransform($x, $y)
    $g.ScaleTransform($sx, $sy)

    $known = $levelState -ne 'unknown'
    $lvl = if ($known) { [int]$levelState } else { 0 }
    $pal = switch ($tone) {
        'neutral' { @('#718D9F', '#A4B7C2', '#819DAE') }
        'green'   { @('#26C878', '#9AF4C3', '#52DF9B') }
        'yellow'  { @('#E9B426', '#FFF0A0', '#FFCF52') }
        'red'     { @('#E64D60', '#FFACB4', '#FF6570') }
        default   { @('#279EFA', '#8CD8FF', '#54BAFF') }
    }
    if ($lvl -gt 0) {
        $top = 35 - $lvl * 8
        $b0 = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($pal[0]))
        $b1 = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($pal[1]))
        $b2 = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($pal[2]))
        $g.FillRectangle($b0, 12, $top, 28, 35 - $top)
        $g.FillRectangle($b1, 12, $top, 28, 2.2)
        $g.FillRectangle($b2, 12, $top + 2, 3.2, 33 - $top)
        $b0.Dispose(); $b1.Dispose(); $b2.Dispose()
    }

    $strokeHex = if ($known) { '#BDF7FF' } else { '#7E98AE' }
    $p = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($strokeHex), 2.3)
    $p.StartCap = [Drawing.Drawing2D.LineCap]::Round; $p.EndCap = [Drawing.Drawing2D.LineCap]::Round; $p.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
    $g.DrawLines($p, @(
        [Drawing.PointF]::new(9, 5), [Drawing.PointF]::new(9, 35),
        [Drawing.PointF]::new(12, 38), [Drawing.PointF]::new(40, 38),
        [Drawing.PointF]::new(43, 35), [Drawing.PointF]::new(43, 5)
    ))
    $g.DrawLine($p, 7, 5, 12, 5); $g.DrawLine($p, 40, 5, 45, 5)
    $pt = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($strokeHex), 1.8)
    $pt.StartCap = [Drawing.Drawing2D.LineCap]::Round; $pt.EndCap = [Drawing.Drawing2D.LineCap]::Round
    foreach ($ty in @(11, 19, 27)) { $g.DrawLine($pt, 37, $ty, 42, $ty) }
    $pt.Dispose(); $p.Dispose()

    if (-not $known) {
        $pu = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#A4B7C2'), 2.6)
        $pu.StartCap = [Drawing.Drawing2D.LineCap]::Round; $pu.EndCap = [Drawing.Drawing2D.LineCap]::Round
        $g.DrawLine($pu, 21, 22, 31, 22); $pu.Dispose()
    } elseif ($lvl -eq 0) {
        $pe = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#F3B563'), 2.6)
        $pe.StartCap = [Drawing.Drawing2D.LineCap]::Round; $pe.EndCap = [Drawing.Drawing2D.LineCap]::Round
        $g.DrawLine($pe, 15, 33, 37, 33); $pe.Dispose()
    }
    $g.Restore($st)
}

function Draw-StatusLed($g, [single]$x, [single]$y, [single]$size, [string]$tone) {
    $pal = switch ($tone) {
        'green'  { @([Drawing.Color]::FromArgb(95, 76, 217, 100),  '#7CF291', '#2ECC57', '#147A32') }
        'yellow' { @([Drawing.Color]::FromArgb(95, 245, 183, 49),  '#FFE082', '#F5B731', '#99650B') }
        'red'    { @([Drawing.Color]::FromArgb(100, 255, 77, 94),  '#FF949E', '#F03E4E', '#8F1622') }
        default  { @([Drawing.Color]::FromArgb(0, 0, 0, 0),        '#4E6684', '#2A3F5B', '#18273C') }
    }
    if ($tone -ne 'dim') {
        $glow = [Drawing.SolidBrush]::new($pal[0])
        $g.FillEllipse($glow, $x + 1, $y + 1, $size - 2, $size - 2)
        $glow.Dispose()
    }
    $ring = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#162438'))
    $g.FillEllipse($ring, $x + 3, $y + 3, $size - 6, $size - 6)
    $ring.Dispose()

    $ringPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#7D97B8'), 1.2)
    $g.DrawEllipse($ringPen, $x + 3.5, $y + 3.5, $size - 7, $size - 7)
    $ringPen.Dispose()

    $dome = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new($x + 5, $y + 5),
        [Drawing.PointF]::new($x + 5, $y + $size - 5),
        [Drawing.ColorTranslator]::FromHtml($pal[1]),
        [Drawing.ColorTranslator]::FromHtml($pal[3])
    )
    $g.FillEllipse($dome, $x + 5, $y + 5, $size - 10, $size - 10)
    $dome.Dispose()

    $hi = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(165, 255, 255, 255))
    $g.FillEllipse($hi, $x + 7.5, $y + 6.5, 5, 3.2)
    $hi.Dispose()
}

function Draw-Chrome($g, [string]$footPrimLabel, [string]$footPrimIcon, [string]$footSecLabel, [string]$footSecIcon, [bool]$withSampleText, [bool]$isHistoryActive = $false) {
    # Workspace Canvas (y: 44..430, green strip removed)
    $wsBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new(0, 44),
        [Drawing.PointF]::new(0, 430),
        [Drawing.ColorTranslator]::FromHtml('#9EB0C6'),
        [Drawing.ColorTranslator]::FromHtml('#8D9FB6')
    )
    $g.FillRectangle($wsBrush, 0, 44, 800, 386)
    $wsBrush.Dispose()

    # Top Header Bar (y: 0..44) — Data logs button kept, Analyzer status & green strip removed
    $barBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new(0, 0),
        [Drawing.PointF]::new(0, 44),
        [Drawing.ColorTranslator]::FromHtml('#2C4267'),
        [Drawing.ColorTranslator]::FromHtml('#203250')
    )
    $g.FillRectangle($barBrush, 0, 0, 800, 44)
    $barBrush.Dispose()

    $hdrBorder = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#16263F'), 1.5)
    $g.DrawLine($hdrBorder, 0, 43.5, 800, 43.5)
    $hdrBorder.Dispose()

    Draw-MedButton $g 464 6 118 32 'Data logs' 'folder' $isHistoryActive

    # Fixed USB 1 / USB 2 micro-labels beneath sprite slots (652..686, 698..732)
    $uFont = [Drawing.Font]::new('Segoe UI', 9, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $uBrush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#B8CDE6'))
    $uSf = [Drawing.StringFormat]::new(); $uSf.Alignment = [Drawing.StringAlignment]::Center
    $g.DrawString('USB 1', $uFont, $uBrush, [Drawing.RectangleF]::new(648, 31, 42, 12), $uSf)
    $g.DrawString('USB 2', $uFont, $uBrush, [Drawing.RectangleF]::new(694, 31, 42, 12), $uSf)
    $uFont.Dispose(); $uBrush.Dispose(); $uSf.Dispose()

    # Bottom Action & Status Bar (y: 430..480)
    $botBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new(0, 430),
        [Drawing.PointF]::new(0, 480),
        [Drawing.ColorTranslator]::FromHtml('#2C4267'),
        [Drawing.ColorTranslator]::FromHtml('#1D2E4B')
    )
    $g.FillRectangle($botBrush, 0, 430, 800, 50)
    $botBrush.Dispose()
    $botBorder = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#516C94'), 1)
    $g.DrawLine($botBorder, 0, 430, 800, 430)
    $botBorder.Dispose()

    Draw-MedButton $g 12 438 112 34 $footPrimLabel $footPrimIcon
    if ($footSecLabel) {
        Draw-MedButton $g 134 438 112 34 $footSecLabel $footSecIcon
    }

    if ($withSampleText) {
        Draw-StatusLed $g 10 10 24 'green'

        $stFont = [Drawing.Font]::new('Segoe UI', 20, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $g.DrawString('READY', $stFont, [Drawing.Brushes]::White, 38, 9)
        $stFont.Dispose()

        # Sample header icons (Water Level beaker, USB 1 flash, USB 2 scanner, Wi-Fi online)
        Draw-WaterLevelIcon $g 598 7 36 30 '3' 'blue'
        $mFont = [Drawing.Font]::new('Segoe UI', 14, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $mBrush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#DDE8F7'))
        Draw-UsbIcon $g 652 4 34 26 '1'
        Draw-UsbIcon $g 698 4 34 26 '2'
        Draw-WifiIcon $g 752 9 32 26 3

        $sfR = [Drawing.StringFormat]::new(); $sfR.Alignment = [Drawing.StringAlignment]::Far
        $g.DrawString('Cloud: Online', $mFont, $mBrush, [Drawing.RectangleF]::new(430, 445, 162, 22), $sfR)
        $mFont.Dispose(); $mBrush.Dispose()

        $ckFont = [Drawing.Font]::new('Segoe UI', 16, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $g.DrawString('23/11/2026  16:55', $ckFont, [Drawing.Brushes]::White, [Drawing.RectangleF]::new(600, 444, 188, 26), $sfR)
        $ckFont.Dispose(); $sfR.Dispose()
    }
}

function Draw-ChevronCircle($g, [single]$cx, [single]$cy, [single]$d, [string]$dir) {
    $x = $cx - $d / 2; $y = $cy - $d / 2
    $shBrush = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(85, 16, 33, 58))
    $g.FillEllipse($shBrush, $x + 1, $y + 2.5, $d, $d); $shBrush.Dispose()

    $grad = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new($x, $y), [Drawing.PointF]::new($x + $d, $y + $d),
        [Drawing.ColorTranslator]::FromHtml('#F7FAFE'), [Drawing.ColorTranslator]::FromHtml('#A5B9D0')
    )
    $g.FillEllipse($grad, $x, $y, $d, $d); $grad.Dispose()

    $outerPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#2E4B73'), 2.0)
    $innerPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#FFFFFF'), 1.5)
    $g.DrawEllipse($outerPen, $x, $y, $d, $d)
    $g.DrawArc($innerPen, $x + 2.5, $y + 2.5, $d - 5, $d - 5, 150, 165)
    $outerPen.Dispose(); $innerPen.Dispose()

    $chevPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#1B3C6C'), 2.8)
    $chevPen.StartCap = [Drawing.Drawing2D.LineCap]::Round
    $chevPen.EndCap = [Drawing.Drawing2D.LineCap]::Round
    $chevPen.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
    $s = $d * 0.17
    if ($dir -eq 'up') {
        $g.DrawLines($chevPen, @([Drawing.PointF]::new($cx - $s, $cy - 1), [Drawing.PointF]::new($cx, $cy - $s - 1), [Drawing.PointF]::new($cx + $s, $cy - 1)))
        $g.DrawLines($chevPen, @([Drawing.PointF]::new($cx - $s, $cy + $s - 1), [Drawing.PointF]::new($cx, $cy - 1), [Drawing.PointF]::new($cx + $s, $cy + $s - 1)))
    } elseif ($dir -eq 'down') {
        $g.DrawLines($chevPen, @([Drawing.PointF]::new($cx - $s, $cy - $s + 1), [Drawing.PointF]::new($cx, $cy + 1), [Drawing.PointF]::new($cx + $s, $cy - $s + 1)))
        $g.DrawLines($chevPen, @([Drawing.PointF]::new($cx - $s, $cy + 1), [Drawing.PointF]::new($cx, $cy + $s + 1), [Drawing.PointF]::new($cx + $s, $cy + 1)))
    } elseif ($dir -eq 'left') {
        $g.DrawLines($chevPen, @([Drawing.PointF]::new($cx - 1, $cy - $s), [Drawing.PointF]::new($cx - $s - 1, $cy), [Drawing.PointF]::new($cx - 1, $cy + $s)))
        $g.DrawLines($chevPen, @([Drawing.PointF]::new($cx + $s - 1, $cy - $s), [Drawing.PointF]::new($cx - 1, $cy), [Drawing.PointF]::new($cx + $s - 1, $cy + $s)))
    } else {
        $g.DrawLines($chevPen, @([Drawing.PointF]::new($cx - $s + 1, $cy - $s), [Drawing.PointF]::new($cx + 1, $cy), [Drawing.PointF]::new($cx - $s + 1, $cy + $s)))
        $g.DrawLines($chevPen, @([Drawing.PointF]::new($cx + 1, $cy - $s), [Drawing.PointF]::new($cx + $s + 1, $cy), [Drawing.PointF]::new($cx + 1, $cy + $s)))
    }
    $chevPen.Dispose()
}

function Draw-ZoneCard($g, [single]$x, [single]$y, [string]$title, [string]$protoLabel, [string]$sampleBags, [bool]$withSampleText) {
    $w = 266; $h = 152
    $path = New-RoundedRect $x $y $w $h 10
    $brush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new($x, $y), [Drawing.PointF]::new($x, $y + $h),
        [Drawing.ColorTranslator]::FromHtml('#E5EDF7'), [Drawing.ColorTranslator]::FromHtml('#D2DFEE')
    )
    $g.FillPath($brush, $path); $brush.Dispose()
    $pen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#4C688F'), 1.5)
    $g.DrawPath($pen, $path); $pen.Dispose(); $path.Dispose()

    $divPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#B5C6DA'), 1)
    $g.DrawLine($divPen, $x + 12, $y + 32, $x + $w - 12, $y + 32); $divPen.Dispose()

    $fHead = [Drawing.Font]::new('Segoe UI', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fSub = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fFoot = [Drawing.Font]::new('Segoe UI', 11, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fUnit = [Drawing.Font]::new('Segoe UI', 20, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bHead = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1D3557'))
    $bSub = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#36567D'))
    $bFoot = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#486387'))

    $g.DrawString($title, $fHead, $bHead, $x + 14, $y + 9)
    if ($withSampleText) {
        $sfR = [Drawing.StringFormat]::new(); $sfR.Alignment = [Drawing.StringAlignment]::Far
        $g.DrawString($sampleBags, $fSub, $bSub, [Drawing.RectangleF]::new($x + 138, $y + 9, 116, 20), $sfR)
        $sfR.Dispose()
    }
    $g.DrawString('C', $fUnit, $bSub, $x + 220, $y + 74)
    $g.DrawString($protoLabel, $fFoot, $bFoot, $x + 14, $y + 126)

    $fHead.Dispose(); $fSub.Dispose(); $fFoot.Dispose(); $fUnit.Dispose()
    $bHead.Dispose(); $bSub.Dispose(); $bFoot.Dispose()
}

function Draw-SubBanner($g, [string]$kicker, [string]$title, [string]$note, [string]$backLabel = '') {
    $divPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#DCE6F3'), 2)
    $g.DrawLine($divPen, 22, 100, 778, 100)
    $divPen.Dispose()

    $fK = [Drawing.Font]::new('Segoe UI', 10, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fT = [Drawing.Font]::new('Segoe UI', 23, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bK = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#243D61'))
    $bT = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0E1D33'))
    $g.DrawString($kicker, $fK, $bK, 22, 57)
    if ($title) {
        $g.DrawString($title, $fT, $bT, 22, 69)
    }
    $fK.Dispose(); $fT.Dispose(); $bK.Dispose(); $bT.Dispose()

    if ($backLabel) {
        Draw-MedButton $g 636 64 140 30 $backLabel 'back'
    } elseif ($note) {
        $fN = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $bN = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#284266'))
        $sfR = [Drawing.StringFormat]::new(); $sfR.Alignment = [Drawing.StringAlignment]::Far
        $g.DrawString($note, $fN, $bN, [Drawing.RectangleF]::new(440, 73, 338, 22), $sfR)
        $fN.Dispose(); $bN.Dispose(); $sfR.Dispose()
    }
}

function Draw-MenuTile($g, [single]$x, [single]$y, [string]$title, [string]$sub, [string]$iconKind) {
    $w = 240; $h = 143
    $shPath = New-RoundedRect ($x + 1) ($y + 2.5) $w $h 12
    $shBrush = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(72, 15, 31, 56))
    $g.FillPath($shBrush, $shPath); $shBrush.Dispose(); $shPath.Dispose()

    $path = New-RoundedRect $x $y $w $h 12
    $brush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new($x, $y), [Drawing.PointF]::new($x, $y + $h),
        [Drawing.ColorTranslator]::FromHtml('#F2F7FC'), [Drawing.ColorTranslator]::FromHtml('#CDDCEE')
    )
    $g.FillPath($brush, $path); $brush.Dispose()
    $pen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#3A608E'), 1.8)
    $hiPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#FFFFFF'), 1.4)
    $g.DrawPath($pen, $path)
    $g.DrawLine($hiPen, $x + 10, $y + 1.5, $x + $w - 10, $y + 1.5)
    $pen.Dispose(); $hiPen.Dispose(); $path.Dispose()

    # Compact icon badge (52x52 top-left)
    $ix = $x + 16; $iy = $y + 16; $id = 52
    $iPath = New-RoundedRect $ix $iy $id $id 10
    $iBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new($ix, $iy), [Drawing.PointF]::new($ix, $iy + $id),
        [Drawing.ColorTranslator]::FromHtml('#D3E0EF'), [Drawing.ColorTranslator]::FromHtml('#B8CAE0')
    )
    $g.FillPath($iBrush, $iPath); $iBrush.Dispose()
    $iPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#4E6C94'), 1.5)
    $g.DrawPath($iPen, $iPath); $iPen.Dispose(); $iPath.Dispose()

    $navyPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#18477C'), 2.4)
    $navyPen.StartCap = [Drawing.Drawing2D.LineCap]::Round; $navyPen.EndCap = [Drawing.Drawing2D.LineCap]::Round
    $cx = $ix + 26; $cy = $iy + 26

    if ($iconKind -eq 'network') {
        $wy = $cy + 10.5
        $wifiPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#18477C'), 3.2)
        $wifiPen.StartCap = [Drawing.Drawing2D.LineCap]::Round; $wifiPen.EndCap = [Drawing.Drawing2D.LineCap]::Round
        $g.DrawArc($wifiPen, $cx - 20.0, $wy - 20.0, 40.0, 40.0, 220, 100)
        $g.DrawArc($wifiPen, $cx - 13.8, $wy - 13.8, 27.6, 27.6, 220, 100)
        $g.DrawArc($wifiPen, $cx - 7.8,  $wy - 7.8,  15.6, 15.6, 220, 100)
        $nb = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#18477C'))
        $g.FillEllipse($nb, $cx - 3.1, $wy - 3.1, 6.2, 6.2)
        $nb.Dispose(); $wifiPen.Dispose()
    } elseif ($iconKind -eq 'basic' -or $iconKind -eq 'clock') {
        # Basic Settings: clock dial + subtle gear teeth ticks
        $g.DrawEllipse($navyPen, $cx - 12, $cy - 12, 24, 24)
        $g.DrawLine($navyPen, $cx, $cy - 7, $cx, $cy)
        $g.DrawLine($navyPen, $cx, $cy, $cx + 6, $cy + 3)
        foreach ($deg in @(0, 45, 90, 135, 180, 225, 270, 315)) {
            $rad = $deg * [Math]::PI / 180.0
            $g.DrawLine($navyPen, $cx + [Math]::Cos($rad) * 13.5, $cy + [Math]::Sin($rad) * 13.5, $cx + [Math]::Cos($rad) * 16.5, $cy + [Math]::Sin($rad) * 16.5)
        }
    } elseif ($iconKind -eq 'calib') {
        $g.DrawLine($navyPen, $cx - 10, $cy - 12, $cx - 10, $cy + 12)
        $g.DrawLine($navyPen, $cx, $cy - 12, $cx, $cy + 12)
        $g.DrawLine($navyPen, $cx + 10, $cy - 12, $cx + 10, $cy + 12)
        $gb = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1E7D47'))
        $g.FillRectangle($gb, $cx - 13.5, $cy - 7, 7, 4.5)
        $g.FillRectangle($gb, $cx - 3.5, $cy + 3.5, 7, 4.5)
        $g.FillRectangle($gb, $cx + 6.5, $cy - 2.5, 7, 4.5)
        $gb.Dispose()
    } elseif ($iconKind -eq 'service') {
        $g.DrawEllipse($navyPen, $cx - 12, $cy - 12, 24, 24)
        $g.DrawLine($navyPen, $cx - 5, $cy + 5, $cx + 6, $cy - 6)
        $gb = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#D97706'))
        $g.FillEllipse($gb, $cx - 8, $cy + 2, 6.5, 6.5)
        $g.FillEllipse($gb, $cx + 2, $cy - 8, 6.5, 6.5)
        $gb.Dispose()
    } elseif ($iconKind -eq 'info') {
        $g.DrawEllipse($navyPen, $cx - 13, $cy - 13, 26, 26)
        $ib = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#18477C'))
        $g.FillEllipse($ib, $cx - 2.4, $cy - 8.5, 4.8, 4.8)
        $g.FillRectangle($ib, $cx - 2.0, $cy - 1.5, 4.0, 10.5)
        $ib.Dispose()
    } elseif ($iconKind -eq 'disinfect') {
        # Medical sanitization shield with thermal waves
        $sPts = @(
            [Drawing.PointF]::new($cx, $cy - 15),
            [Drawing.PointF]::new($cx + 12, $cy - 9),
            [Drawing.PointF]::new($cx + 10, $cy + 4),
            [Drawing.PointF]::new($cx, $cy + 14),
            [Drawing.PointF]::new($cx - 10, $cy + 4),
            [Drawing.PointF]::new($cx - 12, $cy - 9)
        )
        $sb = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(46, 217, 119, 6))
        $g.FillPolygon($sb, $sPts); $sb.Dispose()
        $sp = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#C25A0A'), 2.2)
        $sp.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
        $g.DrawPolygon($sp, $sPts)
        # Rising heat waves inside shield
        $sp.StartCap = [Drawing.Drawing2D.LineCap]::Round; $sp.EndCap = [Drawing.Drawing2D.LineCap]::Round
        foreach ($dx in @(-4.5, 0, 4.5)) {
            $g.DrawBezier($sp, $cx + $dx, $cy + 5.5, $cx + $dx - 2.2, $cy + 1.5, $cx + $dx + 2.2, $cy - 2.0, $cx + $dx, $cy - 6.0)
        }
        $sp.Dispose()
    }
    $navyPen.Dispose()

    $fT = [Drawing.Font]::new('Segoe UI', 18, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fS = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Regular, [Drawing.GraphicsUnit]::Pixel)
    $fA = [Drawing.Font]::new('Segoe UI', 24, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bT = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0E1F38'))
    $bS = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#3D587C'))
    $bA = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#476891'))

    $g.DrawString($title, $fT, $bT, [Drawing.RectangleF]::new($x + 16, $y + 78, 208, 26))
    $g.DrawString($sub,   $fS, $bS, [Drawing.RectangleF]::new($x + 16, $y + 106, 208, 28))
    $g.DrawString('>',    $fA, $bA, $x + 208, $y + 20)
    $fT.Dispose(); $fS.Dispose(); $fA.Dispose(); $bT.Dispose(); $bS.Dispose(); $bA.Dispose()
}

function New-BaseCanvas {
    $bmp = [Drawing.Bitmap]::new(1600, 960)
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.ScaleTransform(2, 2)
    return @($bmp, $g)
}

function Save-Canvas($bmp, [string]$outFile) {
    $small = [Drawing.Bitmap]::new(800, 480)
    $sg = [Drawing.Graphics]::FromImage($small)
    $sg.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $sg.DrawImage($bmp, 0, 0, 800, 480)
    $small.Save((Join-Path $assetsDir $outFile), [Drawing.Imaging.ImageFormat]::Png)
    $sg.Dispose(); $small.Dispose()
}

function Draw-BarcodeTile($g, [single]$x, [single]$y, [single]$w, [single]$h) {
    $shPath = New-RoundedRect ($x + 1.5) ($y + 2.5) $w $h 7
    $shBrush = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(95, 16, 33, 58))
    $g.FillPath($shBrush, $shPath)
    $shBrush.Dispose(); $shPath.Dispose()

    $path = New-RoundedRect $x $y $w $h 7
    $bgBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new($x, $y),
        [Drawing.PointF]::new($x, $y + $h),
        [Drawing.ColorTranslator]::FromHtml('#F4F8FD'),
        [Drawing.ColorTranslator]::FromHtml('#BCCCE0')
    )
    $g.FillPath($bgBrush, $path); $bgBrush.Dispose()

    $hiPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#FFFFFF'), 1.5)
    $g.DrawLine($hiPen, $x + 6, $y + 1.8, $x + $w - 6, $y + 1.8)
    $hiPen.Dispose()

    $borderPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#2E4B73'), 1.8)
    $g.DrawPath($borderPen, $path); $borderPen.Dispose(); $path.Dispose()

    # Handheld scanner gun icon (Icon #1 style, NO barcode bars) inside tile
    $padX = ($w - 28) / 2.0
    $padY = ($h - 26) / 2.0
    Draw-ScannerGunIcon $g ($x + $padX) ($y + $padY) 28 26 '#163864' 1.65
}

function Draw-EmployeeCardIcon($g, [single]$x, [single]$y, [single]$w, [single]$h) {
    $strokeCol = [Drawing.ColorTranslator]::FromHtml('#DCE9F8')
    $lineCol = [Drawing.ColorTranslator]::FromHtml('#9BC4EE')
    $pen = [Drawing.Pen]::new($strokeCol, 1.6)
    $pen.StartCap = [Drawing.Drawing2D.LineCap]::Round; $pen.EndCap = [Drawing.Drawing2D.LineCap]::Round

    # Top lanyard clip tab centered on top edge
    $clipPath = New-RoundedRect ($x + 9.5) $y 7.0 3.2 1.2
    $g.DrawPath($pen, $clipPath); $clipPath.Dispose()

    # Rounded card body
    $cardPath = New-RoundedRect $x ($y + 3.0) $w ($h - 3.5) 3.0
    $fillBrush = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(38, 220, 236, 255))
    $g.FillPath($fillBrush, $cardPath); $fillBrush.Dispose()
    $g.DrawPath($pen, $cardPath); $cardPath.Dispose()

    # Left half: mini person silhouette
    $silBrush = [Drawing.SolidBrush]::new($strokeCol)
    $g.FillEllipse($silBrush, $x + 5.0, $y + 6.8, 4.4, 4.4)
    $g.FillPie($silBrush, $x + 3.0, $y + 12.0, 8.4, 7.5, 180, 180)
    $silBrush.Dispose()

    # Right half: 3 horizontal ID/text lines
    $linePen = [Drawing.Pen]::new($lineCol, 1.5)
    $linePen.StartCap = [Drawing.Drawing2D.LineCap]::Round; $linePen.EndCap = [Drawing.Drawing2D.LineCap]::Round
    $g.DrawLine($linePen, $x + 13.5, $y + 8.5,  $x + 22.5, $y + 8.5)
    $g.DrawLine($linePen, $x + 13.5, $y + 12.2, $x + 22.5, $y + 12.2)
    $g.DrawLine($linePen, $x + 13.5, $y + 15.8, $x + 19.5, $y + 15.8)
    $linePen.Dispose()
    $pen.Dispose()
}

function Draw-OperatorChip($g, [single]$x, [single]$y, [single]$w, [single]$h, [bool]$withSampleText) {
    $path = New-RoundedRect $x $y $w $h 6
    $bgBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new($x, $y),
        [Drawing.PointF]::new($x, $y + $h),
        [Drawing.ColorTranslator]::FromHtml('#243B5E'),
        [Drawing.ColorTranslator]::FromHtml('#1A2D49')
    )
    $g.FillPath($bgBrush, $path); $bgBrush.Dispose()

    $hiPen = [Drawing.Pen]::new([Drawing.Color]::FromArgb(60, 255, 255, 255), 1.0)
    $g.DrawLine($hiPen, $x + 6, $y + 1.5, $x + $w - 6, $y + 1.5)
    $hiPen.Dispose()

    $borderPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#5A7BA6'), 1.5)
    $g.DrawPath($borderPen, $path); $borderPen.Dispose(); $path.Dispose()

    Draw-EmployeeCardIcon $g ($x + 8) ($y + 6) 26 22

    if ($withSampleText) {
        $f = [Drawing.Font]::new('Segoe UI', 14, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $b = [Drawing.SolidBrush]::new([Drawing.Color]::White)
        $sf = [Drawing.StringFormat]::new()
        $sf.Alignment = [Drawing.StringAlignment]::Near
        $sf.LineAlignment = [Drawing.StringAlignment]::Center
        $g.DrawString('OP: NV-00482', $f, $b, [Drawing.RectangleF]::new($x + 42, $y + 4, $w - 48, $h - 8), $sf)
        $sf.Dispose(); $b.Dispose(); $f.Dispose()
    }
}

function Render-Home([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Menu' 'play' '' '' $withSampleText
    Draw-OperatorChip $g 136 438 282 34 $withSampleText

    $cardBorder = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#466186'), 2)
    $divPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#B5C6DA'), 1.3)
    $hiCardPen = [Drawing.Pen]::new([Drawing.Color]::FromArgb(200, 255, 255, 255), 1.4)
    $zTitleFont = [Drawing.Font]::new('Segoe UI', 19, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $zTitleBrush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#163256'))
    $capFont = [Drawing.Font]::new('Segoe UI', 10.5, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $capBrush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1C5B8C'))
    $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center

    # Wider Zone A (x=12..310, w=298) & Zone B (x=490..788, w=298) Cards
    foreach ($z in @(@{ x = 12; title = 'ZONE A'; barX = 20 }, @{ x = 490; title = 'ZONE B'; barX = 734 })) {
        $zx = $z.x
        $cPath = New-RoundedRect $zx 58 298 358 14
        $cBrush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#EEF4FA'))
        $g.FillPath($cBrush, $cPath); $cBrush.Dispose()
        $g.DrawPath($cardBorder, $cPath); $cPath.Dispose()
        $g.DrawLine($hiCardPen, $zx + 14, 60, $zx + 284, 60)

        Draw-BarcodeTile $g $z.barX 64 46 42
        $g.DrawString($z.title, $zTitleFont, $zTitleBrush, [Drawing.RectangleF]::new($zx + 62, 66, 174, 40), $sfC)
        $g.DrawLine($divPen, $zx + 14, 112, $zx + 284, 112)

        # Left (« -1m) & Right (» +1m) TIME buttons flanking wider TIME well
        Draw-ChevronCircle $g ($zx + 36) 350 52 'left'
        Draw-Well $g ($zx + 68) 302 162 94 '#F6FAFF' '#48648B' 10
        $g.DrawString('TIME', $capFont, $capBrush, [Drawing.RectangleF]::new($zx + 68, 307, 162, 16), $sfC)
        Draw-ChevronCircle $g ($zx + 262) 350 52 'right'
    }

    # Center Vertical Pillar (x=320..480, w=160, h=358): Set (°C) | (« Save ») | Temp (°C)
    $deg = [char]0x00B0
    $pillarPath = New-RoundedRect 320 58 160 358 14
    $pillarBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new(320, 58), [Drawing.PointF]::new(320, 416),
        [Drawing.ColorTranslator]::FromHtml('#EEF4FA'), [Drawing.ColorTranslator]::FromHtml('#DCE6F2')
    )
    $g.FillPath($pillarBrush, $pillarPath); $pillarBrush.Dispose()
    $g.DrawPath($cardBorder, $pillarPath); $pillarPath.Dispose()

    # 1) Set (Setpoint W40 - Editable)
    $g.DrawString("Set (${deg}C)", $zTitleFont, $capBrush, [Drawing.RectangleF]::new(324, 66, 152, 26), $sfC)
    Draw-Well $g 332 96 136 66 '#F6FAFF' '#48648B' 8
    $g.DrawLine($divPen, 332, 172, 468, 172)

    # 2) Save Control Bar («  Save  ») between Set and Temp
    Draw-MedButton $g 328 180 36 44 '' 'chev_left'
    Draw-MedButton $g 436 180 36 44 '' 'chev_right'
    $g.DrawLine($divPen, 332, 256, 468, 256)

    # 3) Temp (Bath Temp W12 - Read-only) + Home STOP ALL / WAKE UP button
    $g.DrawString("Temp (${deg}C)", $zTitleFont, $capBrush, [Drawing.RectangleF]::new(324, 260, 152, 24), $sfC)
    Draw-Well $g 332 286 136 78 '#C5D4E6' '#48648B' 8

    if ($withSampleText) {
        $playImg = [Drawing.Image]::FromFile((Join-Path $assetsDir 'icons\zone_play_ready.png'))
        $g.DrawImage($playImg, 93, 139, 136, 136)
        $g.DrawImage($playImg, 571, 139, 136, 136)
        $playImg.Dispose()

        $saveImg = [Drawing.Image]::FromFile((Join-Path $assetsDir 'icons\save_up.png'))
        $g.DrawImage($saveImg, 368, 180, 64, 44)
        $saveImg.Dispose()

        $stopPath = Join-Path $assetsDir 'icons\home_stop_all.png'
        if (Test-Path $stopPath) {
            $stopImg = [Drawing.Image]::FromFile($stopPath)
            $g.DrawImage($stopImg, 332, 372, 136, 38)
            $stopImg.Dispose()
        }

        $tmFont = [Drawing.Font]::new('Segoe UI', 48, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $tmBrush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C192B'))
        $ztYellow = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#B4690E'))
        $subFont = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $subBrush = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#203A5C'))

        $g.DrawString('2/8', $subFont, $subBrush, [Drawing.RectangleF]::new(256, 75, 44, 22), $sfC)
        $g.DrawString('1/8', $subFont, $subBrush, [Drawing.RectangleF]::new(500, 75, 44, 22), $sfC)

        $g.DrawString('00:00', $tmFont, $tmBrush, [Drawing.RectangleF]::new(84, 324, 154, 62), $sfC)
        $g.DrawString('00:00', $tmFont, $tmBrush, [Drawing.RectangleF]::new(562, 324, 154, 62), $sfC)

        $spFont = [Drawing.Font]::new('Segoe UI', 30, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $g.DrawString('37.0', $spFont, $tmBrush, [Drawing.RectangleF]::new(336, 101, 128, 56), $sfC)
        $g.DrawString('Confirmed', $subFont, $subBrush, [Drawing.RectangleF]::new(326, 228, 148, 22), $sfC)
        $pvFont = [Drawing.Font]::new('Segoe UI', 44, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $g.DrawString('37.1', $pvFont, $ztYellow, [Drawing.RectangleF]::new(336, 293, 128, 64), $sfC)

        $tmFont.Dispose(); $tmBrush.Dispose(); $ztYellow.Dispose()
        $subFont.Dispose(); $subBrush.Dispose(); $pvFont.Dispose(); $spFont.Dispose()
    }

    $cardBorder.Dispose(); $divPen.Dispose(); $hiCardPen.Dispose()
    $zTitleFont.Dispose(); $zTitleBrush.Dispose(); $capFont.Dispose(); $capBrush.Dispose(); $sfC.Dispose()

    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-Menu([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' '' '' $withSampleText
    Draw-SubBanner $g 'DEVICE / NAVIGATION' 'System Menu' 'Settings, Calibration, Disinfection & Info' ''

    Draw-MenuTile $g 22  114 'Network'        'Wi-Fi, IPv4 & Cloud'            'network'
    Draw-MenuTile $g 280 114 'Basic Settings' 'Date, Time, Display & Sound'    'basic'
    Draw-MenuTile $g 538 114 'Calibration'    'Operating, Sensors & PID'       'calib'
    Draw-MenuTile $g 22  273 'Service'        'Hardware I/O & Bus Tests'       'service'
    Draw-MenuTile $g 280 273 'Information'    'Device & Firmware Info'         'info'
    Draw-MenuTile $g 538 273 'Disinfection'   'Thermal Sanitization'           'disinfect'

    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-Network([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' '' '' $withSampleText
    Draw-SubBanner $g 'SYSTEM / NETWORK' 'Network' '' 'Back to Menu'

    Draw-Card $g 22 112 370 202 'WI-FI'
    Draw-Card $g 408 112 370 202 'TCP SERVER'
    Draw-Card $g 22 328 756 88 'CLOUD CONNECTION'

    # Status pill wells
    Draw-Well $g 264 122 114 26 '#D2DFEE' '#48648B' 12
    Draw-Well $g 650 122 114 26 '#D2DFEE' '#48648B' 12
    Draw-Well $g 650 338 114 26 '#D2DFEE' '#48648B' 12

    $fL = [Drawing.Font]::new('Segoe UI', 14, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fV = [Drawing.Font]::new('Consolas', 17, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bM = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#324E72'))
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
    $linePen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#C0CFE0'), 1)
    $sfR = [Drawing.StringFormat]::new(); $sfR.Alignment = [Drawing.StringAlignment]::Far; $sfR.LineAlignment = [Drawing.StringAlignment]::Center
    $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center

    $g.DrawString('IP Address', $fL, $bM, 38, 178)
    $g.DrawLine($linePen, 38, 214, 376, 214)
    $g.DrawString('Subnet Mask', $fL, $bM, 38, 238)

    $g.DrawString('Server IP', $fL, $bM, 424, 178)
    $g.DrawLine($linePen, 424, 214, 762, 214)
    $g.DrawString('Port', $fL, $bM, 424, 238)

    if ($withSampleText) {
        $fP = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $bG = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#198754'))
        $g.DrawString('Connected', $fP, $bG, [Drawing.RectangleF]::new(266, 124, 110, 22), $sfC)
        $g.DrawString('Connected', $fP, $bG, [Drawing.RectangleF]::new(652, 124, 110, 22), $sfC)
        $g.DrawString('Online',    $fP, $bG, [Drawing.RectangleF]::new(652, 340, 110, 22), $sfC)
        $g.DrawString('192.168.1.45',  $fV, $bD, [Drawing.RectangleF]::new(158, 172, 216, 30), $sfR)
        $g.DrawString('255.255.255.0', $fV, $bD, [Drawing.RectangleF]::new(158, 232, 216, 30), $sfR)
        $g.DrawString('10.0.0.12',     $fV, $bD, [Drawing.RectangleF]::new(544, 172, 216, 30), $sfR)
        $g.DrawString('5020',          $fV, $bD, [Drawing.RectangleF]::new(544, 232, 216, 30), $sfR)
        $g.DrawString('Connected to cloud gateway.', $fL, $bM, 38, 372)
        $fP.Dispose(); $bG.Dispose()
    }

    $fL.Dispose(); $fV.Dispose(); $bM.Dispose(); $bD.Dispose(); $linePen.Dispose(); $sfR.Dispose(); $sfC.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Draw-BasicTabs($g, [int]$activeIdx) {
    Draw-MedButton $g 22  106 196 34 'Date & Time'     'center' ($activeIdx -eq 0)
    Draw-MedButton $g 228 106 216 34 'Display & Sound' 'center' ($activeIdx -eq 1)
}

function Render-Datetime([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' '' '' $withSampleText
    Draw-SubBanner $g 'SYSTEM / BASIC SETTINGS' 'Basic Settings' '' 'Back to Menu'
    Draw-BasicTabs $g 0

    Draw-Card $g 120 150 560 264 'REAL-TIME CLOCK (RTC)'
    Draw-Well $g 146 180 508 80 '#DDE7F3' '#48648B' 10
    Draw-Well $g 146 274 508 80 '#DDE7F3' '#48648B' 10

    $fLbl = [Drawing.Font]::new('Segoe UI', 19, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fArr = [Drawing.Font]::new('Segoe UI', 28, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fHnt = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1B375C'))
    $bA = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#3B5C87'))
    $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center

    $g.DrawString('Time', $fLbl, $bD, 170, 207)
    $g.DrawString('Date', $fLbl, $bD, 170, 301)
    $g.DrawString('>', $fArr, $bA, 616, 200)
    $g.DrawString('>', $fArr, $bA, 616, 294)
    $g.DrawString('Tap Time or Date row to adjust device RTC.', $fHnt, $bA, [Drawing.RectangleF]::new(146, 374, 508, 24), $sfC)

    if ($withSampleText) {
        $fBig = [Drawing.Font]::new('Segoe UI', 42, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $bInk = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C192B'))
        $g.DrawString('16 : 30 : 45', $fBig, $bInk, [Drawing.RectangleF]::new(240, 186, 360, 68), $sfC)
        $g.DrawString('2026 - 11 - 23', $fBig, $bInk, [Drawing.RectangleF]::new(240, 280, 360, 68), $sfC)
        $fBig.Dispose(); $bInk.Dispose()
    }

    $fLbl.Dispose(); $fArr.Dispose(); $fHnt.Dispose(); $bD.Dispose(); $bA.Dispose(); $sfC.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-BasicAv([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' '' '' $withSampleText
    Draw-SubBanner $g 'SYSTEM / BASIC SETTINGS' 'Basic Settings' '' 'Back to Menu'
    Draw-BasicTabs $g 1

    # Card 1: Screen Brightness (dim: 10..100, clean slider without % readout)
    Draw-Card $g 22 150 756 84 'SCREEN BRIGHTNESS'
    $sunPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#B4690E'), 2.1)
    $sunPen.StartCap = [Drawing.Drawing2D.LineCap]::Round; $sunPen.EndCap = [Drawing.Drawing2D.LineCap]::Round
    $sb = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#F59E0B'))
    $g.FillEllipse($sb, 50, 194, 16, 16); $sb.Dispose()
    $g.DrawEllipse($sunPen, 50, 194, 16, 16)
    foreach ($deg in @(0, 45, 90, 135, 180, 225, 270, 315)) {
        $rad = $deg * [Math]::PI / 180.0
        $g.DrawLine($sunPen, 58 + [Math]::Cos($rad) * 11, 202 + [Math]::Sin($rad) * 11, 58 + [Math]::Cos($rad) * 14.5, 202 + [Math]::Sin($rad) * 14.5)
    }
    $sunPen.Dispose()

    $fL = [Drawing.Font]::new('Segoe UI', 16, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))

    $g.DrawString('Backlight', $fL, $bD, 84, 191)
    Draw-MedButton $g 214 182 54 42 '-' 'center'
    Draw-MedButton $g 628 182 54 42 '+' 'center'

    # Card 2: Speaker Volume (volume: 0..100, clean slider without % readout)
    Draw-Card $g 22 242 756 84 'SPEAKER VOLUME'
    $spkB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#18477C'))
    $g.FillRectangle($spkB, 42, 289, 8, 12)
    $g.FillPolygon($spkB, @([Drawing.PointF]::new(48, 289), [Drawing.PointF]::new(58, 281), [Drawing.PointF]::new(58, 309), [Drawing.PointF]::new(48, 301)))
    $spkB.Dispose()
    $spkP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#18477C'), 2.1)
    $spkP.StartCap = [Drawing.Drawing2D.LineCap]::Round; $spkP.EndCap = [Drawing.Drawing2D.LineCap]::Round
    $g.DrawArc($spkP, 55, 288, 12, 14, -55, 110)
    $g.DrawArc($spkP, 56, 283, 18, 24, -55, 110)
    $spkP.Dispose()

    $g.DrawString('Audio', $fL, $bD, 84, 283)
    Draw-MedButton $g 214 274 54 42 '-' 'center'
    Draw-MedButton $g 628 274 54 42 '+' 'center'
    Draw-MedButton $g 692 274 70 42 'Test' 'center' $true

    # Card 3: Auto-Sleep Standby Timeout (T1) — aligned "- xxx +" row
    Draw-Card $g 22 334 756 84 'AUTO-SLEEP STANDBY (T1)'
    $moonPath = [Drawing.Drawing2D.GraphicsPath]::new()
    $moonPath.AddEllipse(44, 374, 22, 22)
    $moonCut = [Drawing.Drawing2D.GraphicsPath]::new()
    $moonCut.AddEllipse(52, 371, 20, 20)
    $moonReg = [Drawing.Region]::new($moonPath)
    $moonReg.Exclude($moonCut)
    $moonB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#18477C'))
    $g.FillRegion($moonB, $moonReg)
    $moonB.Dispose(); $moonReg.Dispose(); $moonPath.Dispose(); $moonCut.Dispose()
    $g.DrawString('Timeout', $fL, $bD, 84, 375)
    Draw-MedButton $g 214 366 54 42 '-' 'center'
    Draw-Well $g 278 366 340 42 '#EBF2FA' '#8AA6C6' 8
    Draw-MedButton $g 628 366 54 42 '+' 'center'

    if ($withSampleText) {
        $iconsDir = Join-Path $assetsDir 'icons'
        foreach ($pair in @(
            @('av_bar_10.png', 278, 185),
            @('av_bar_10.png', 278, 277),
            @('av_mute_off.png', 138, 274)
        )) {
            $p = Join-Path $iconsDir $pair[0]
            if (Test-Path $p) {
                $im = [Drawing.Image]::FromFile($p)
                $g.DrawImage($im, $pair[1], $pair[2])
                $im.Dispose()
            }
        }
        $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center
        $fSlp = [Drawing.Font]::new('Segoe UI', 20, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $g.DrawString('OFF', $fSlp, $bD, [Drawing.RectangleF]::new(278, 366, 340, 42), $sfC)
        $fSlp.Dispose(); $sfC.Dispose()
    }

    $fL.Dispose(); $bD.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-Disinfect([bool]$withSampleText, [string]$outFile) {
    $deg = [char]0x00B0
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' 'Menu' 'play' $withSampleText
    Draw-SubBanner $g 'SYSTEM / THERMAL SANITIZATION' 'Disinfection Mode' '' 'Back to Menu'

    # Left Card: Live Thermal Sanitization Status
    Draw-Card $g 22 112 368 304 'THERMAL SANITIZATION STATUS'
    $fK = [Drawing.Font]::new('Segoe UI', 11, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fL = [Drawing.Font]::new('Segoe UI', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fV = [Drawing.Font]::new('Segoe UI', 30, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fT = [Drawing.Font]::new('Segoe UI', 38, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bK = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1C5B8C'))
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
    $bW = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#7A4100'))
    $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center

    $g.DrawString("BATH TEMP (${deg}C)", $fK, $bK, [Drawing.RectangleF]::new(36, 141, 162, 18), $sfC)
    Draw-Well $g 36 161 162 62 '#C5D4E6' '#48648B' 8
    $g.DrawString("TARGET (${deg}C)", $fK, $bK, [Drawing.RectangleF]::new(214, 141, 162, 18), $sfC)
    Draw-Well $g 214 161 162 62 '#FFF1DC' '#B4690E' 8

    Draw-Well $g 36 238 340 96 '#F6FAFF' '#48648B' 8
    Draw-Well $g 48 312 316 14 '#C8D6E8' '#537096' 4
    Draw-Well $g 36 348 340 48 '#E0EAF6' '#537096' 8

    # Right Card: Safety Checklist & Cycle Control
    Draw-Card $g 410 112 368 304 'CYCLE CONTROL & SAFETY'
    $warnPath = New-RoundedRect 424 148 340 98 8
    $warnB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#FFF5E6'))
    $warnP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#D99B38'), 1.6)
    $g.FillPath($warnB, $warnPath); $g.DrawPath($warnP, $warnPath)
    $warnB.Dispose(); $warnP.Dispose(); $warnPath.Dispose()

    $g.DrawString('SAFETY CHECKLIST', $fK, $bW, 438, 158)
    $fChk = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $g.DrawString('- Remove all plasma bags before starting', $fChk, $bW, 438, 179)
    $g.DrawString('- Verify water level is at least 2/3 full', $fChk, $bW, 438, 199)
    $g.DrawString("- High temperature surface caution (>60 ${deg}C)", $fChk, $bW, 438, 219)
    $fChk.Dispose()

    Draw-Well $g 424 258 340 54 '#E2EBF6' '#48648B' 8
    $g.DrawString('HOLD TIME', $fL, $bD, 438, 275)
    Draw-MedButton $g 544 266 56 38 '-5m' 'center'
    Draw-Well $g 606 266 94 38 '#F6FAFF' '#48648B' 6
    Draw-MedButton $g 706 266 58 38 '+5m' 'center'

    # Action Button Frame (filled dynamically by btnDisAct)
    $actPath = New-RoundedRect 424 326 340 68 10
    $actB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#C8D6E8'))
    $actP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#3A608E'), 1.8)
    $g.FillPath($actB, $actPath); $g.DrawPath($actP, $actPath)
    $actB.Dispose(); $actP.Dispose(); $actPath.Dispose()

    if ($withSampleText) {
        $g.DrawString('37.1', $fV, $bD, [Drawing.RectangleF]::new(36, 161, 162, 62), $sfC)
        $g.DrawString('65.0', $fV, $bW, [Drawing.RectangleF]::new(214, 161, 162, 62), $sfC)
        $g.DrawString('IDLE - READY', $fK, $bK, [Drawing.RectangleF]::new(44, 244, 324, 18), $sfC)
        $g.DrawString('00:00', $fT, $bD, [Drawing.RectangleF]::new(44, 260, 324, 48), $sfC)
        $g.DrawString('Water Level: Ready (3/3)', $fL, $bD, [Drawing.RectangleF]::new(44, 354, 324, 36), $sfC)
        $g.DrawString('15 min', $fL, $bD, [Drawing.RectangleF]::new(606, 266, 94, 38), $sfC)

        $ap = New-RoundedRect 424 326 340 68 10
        $ab = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#C25A0A'))
        $g.FillPath($ab, $ap); $ab.Dispose(); $ap.Dispose()
        $fBtn = [Drawing.Font]::new('Segoe UI', 20, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $g.DrawString('Start Disinfection', $fBtn, [Drawing.Brushes]::White, [Drawing.RectangleF]::new(424, 326, 340, 68), $sfC)
        $fBtn.Dispose()
    }

    $fK.Dispose(); $fL.Dispose(); $fV.Dispose(); $fT.Dispose()
    $bK.Dispose(); $bD.Dispose(); $bW.Dispose(); $sfC.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Draw-CalTabs($g, [int]$activeIdx) {
    $tabs = @('Operating', 'Sensors 1-4', 'PID')
    for ($i = 0; $i -lt 3; $i++) {
        Draw-MedButton $g (22 + $i * 190) 106 180 34 $tabs[$i] 'center' ($i -eq $activeIdx)
    }
}

function Render-CalOper([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' '' '' $withSampleText
    Draw-SubBanner $g 'SYSTEM / CALIBRATION' 'Calibration' '' 'Back to Menu'
    Draw-CalTabs $g 0

    $items = @(
        @{ x=22;  y=152; t='Operating temp';    s='37.0' },
        @{ x=278; y=152; t='Disinfection temp'; s='65.0' },
        @{ x=534; y=152; t='Fan setpoint';      s='40.0' },
        @{ x=22;  y=288; t='Minimum temp';      s='35.0' },
        @{ x=278; y=288; t='Maximum temp';      s='42.0' }
    )
    $fUnit = [Drawing.Font]::new('Segoe UI', 19, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fV = [Drawing.Font]::new('Segoe UI', 32, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fH = [Drawing.Font]::new('Segoe UI', 11, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bM = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#2D4B73'))
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
    $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center

    foreach ($it in $items) {
        Draw-Card $g $it.x $it.y 244 124 $it.t.ToUpper()
        Draw-Well $g ($it.x + 14) ($it.y + 44) 178 48 '#C7D6E8' '#48648B' 6
        $g.DrawString('C', $fUnit, $bM, $it.x + 198, $it.y + 56)
        $g.DrawString('Tap tile to edit', $fH, $bM, $it.x + 16, $it.y + 98)
        if ($withSampleText) {
            $g.DrawString($it.s, $fV, $bD, [Drawing.RectangleF]::new($it.x + 14, $it.y + 44, 178, 48), $sfC)
        }
    }

    # 6th card: LPC status
    Draw-Card $g 534 288 244 124 'LPC READBACK STATUS'
    Draw-Well $g 548 332 216 36 '#D2DFEE' '#48648B' 6
    $g.DrawString('Controller readback', $fH, $bM, 550, 384)
    if ($withSampleText) {
        $fS = [Drawing.Font]::new('Segoe UI', 14, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $g.DrawString('Confirmed by LPC', $fS, $bD, [Drawing.RectangleF]::new(548, 332, 216, 36), $sfC)
        $fS.Dispose()
    }

    $fUnit.Dispose(); $fV.Dispose(); $fH.Dispose(); $bM.Dispose(); $bD.Dispose(); $sfC.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-CalSens([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' '' '' $withSampleText
    Draw-SubBanner $g 'SYSTEM / CALIBRATION' 'Calibration' '' 'Back to Menu'
    Draw-CalTabs $g 1

    Draw-Card $g 22 152 756 266 ''
    $fH = [Drawing.Font]::new('Segoe UI', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fR = [Drawing.Font]::new('Segoe UI', 15, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fV = [Drawing.Font]::new('Segoe UI', 20, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bK = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1C5B8C'))
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
    $linePen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#BDD0E3'), 1.2)
    $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center

    $g.DrawString('SENSOR CHANNEL', $fH, $bK, 42, 166)
    $g.DrawString('TEMPERATURE OFFSET', $fH, $bK, [Drawing.RectangleF]::new(240, 166, 260, 20), $sfC)
    $g.DrawString('R CAL', $fH, $bK, [Drawing.RectangleF]::new(510, 166, 240, 20), $sfC)
    $g.DrawLine($linePen, 38, 190, 760, 190)

    $sampleOff = @('0.1', '-0.2', '0.0', '0.3')
    $sampleR = @('100.2', '99.8', '100.0', '100.1')
    for ($i = 0; $i -lt 4; $i++) {
        $ry = 198 + $i * 54
        $g.DrawString("Sensor $($i + 1)", $fR, $bD, 42, $ry + 8)
        Draw-Well $g 270 $ry 210 36 '#C9D8E9' '#537096' 5
        Draw-Well $g 515 $ry 220 36 '#C9D8E9' '#537096' 5
        if ($i -lt 3) { $g.DrawLine($linePen, 38, $ry + 45, 760, $ry + 45) }
        if ($withSampleText) {
            $g.DrawString($sampleOff[$i], $fV, $bD, [Drawing.RectangleF]::new(270, $ry, 210, 36), $sfC)
            $g.DrawString($sampleR[$i],   $fV, $bD, [Drawing.RectangleF]::new(515, $ry, 220, 36), $sfC)
        }
    }

    $fH.Dispose(); $fR.Dispose(); $fV.Dispose(); $bK.Dispose(); $bD.Dispose(); $linePen.Dispose(); $sfC.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-CalPid([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' '' '' $withSampleText
    Draw-SubBanner $g 'SYSTEM / CALIBRATION' 'Calibration' '' 'Back to Menu'
    Draw-CalTabs $g 2

    $cols = @(
        @{ x=22;  k='PROPORTIONAL'; name='Kp'; s='12.5' },
        @{ x=279; k='INTEGRAL';     name='Ti'; s='0.8' },
        @{ x=536; k='DERIVATIVE';   name='Td'; s='0.2' }
    )
    $fT = [Drawing.Font]::new('Segoe UI', 24, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fV = [Drawing.Font]::new('Segoe UI', 34, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fH = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
    $bM = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#3A5A82'))
    $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center

    foreach ($c in $cols) {
        Draw-Card $g $c.x 162 242 244 $c.k
        $g.DrawString($c.name, $fT, $bD, $c.x + 18, 200)
        Draw-Well $g ($c.x + 16) 250 210 56 '#C7D6E8' '#48648B' 8
        $g.DrawString('Read-only from controller', $fH, $bM, [Drawing.RectangleF]::new($c.x + 16, 356, 210, 22), $sfC)
        if ($withSampleText) {
            $g.DrawString($c.s, $fV, $bD, [Drawing.RectangleF]::new($c.x + 16, 250, 210, 56), $sfC)
        }
    }

    $fT.Dispose(); $fV.Dispose(); $fH.Dispose(); $bD.Dispose(); $bM.Dispose(); $sfC.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-CalEdit([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' 'Calib' 'back' $withSampleText
    Draw-SubBanner $g 'CALIBRATION / EDIT OPERATING VALUE' '' '' 'Cancel'

    Draw-Card $g 22 114 324 302 'NEW VALUE'
    $fL = [Drawing.Font]::new('Segoe UI', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bM = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#2D4B73'))
    $g.DrawString('Confirmed:', $fL, $bM, 38, 144)
    Draw-Well $g 164 140 166 26 '#D2DFEE' '#48648B' 6
    Draw-Well $g 38 174 292 68 '#C5D4E6' '#48648B' 8
    $g.DrawString('Step: 0.1 C   Range: -99.9 to 999.9', $fL, $bM, 38, 250)
    Draw-MedButton $g 38 354 292 46 'Save & Wait Readback' 'center' $true

    $keys = @('1', '2', '3', '4', '5', '6', '7', '8', '9', '+/-', '0', '.')
    for ($i = 0; $i -lt 12; $i++) {
        $kx = 364 + ($i % 3) * 140
        $ky = 114 + [Math]::Floor($i / 3) * 58
        Draw-MedButton $g $kx $ky 132 50 $keys[$i] 'center'
    }
    Draw-MedButton $g 364 346 202 50 'Clear' 'center'
    Draw-MedButton $g 576 346 202 50 'Backspace' 'center'

    if ($withSampleText) {
        $fT = [Drawing.Font]::new('Segoe UI', 23, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $fB = [Drawing.Font]::new('Segoe UI', 42, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0E1D33'))
        $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center
        $g.DrawString('Operating temperature', $fT, $bD, 22, 69)
        $g.DrawString('37.0 C', $fL, $bD, [Drawing.RectangleF]::new(164, 140, 166, 26), $sfC)
        $g.DrawString('37.5', $fB, $bD, [Drawing.RectangleF]::new(38, 174, 292, 68), $sfC)
        $g.DrawString('Tap a key to enter value', $fL, $bM, 38, 292)
        $fT.Dispose(); $fB.Dispose(); $bD.Dispose(); $sfC.Dispose()
    }

    $fL.Dispose(); $bM.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-RtcEditor([string]$title, [string[]]$labels, [string[]]$samples, [bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' 'Clock' 'back' $withSampleText
    Draw-SubBanner $g 'SYSTEM / CLOCK' $title 'Tap value for keypad, or use + / -' ''

    $fL = [Drawing.Font]::new('Segoe UI', 16, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fV = [Drawing.Font]::new('Segoe UI', 44, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
    $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center

    for ($i = 0; $i -lt 3; $i++) {
        $x = 110 + $i * 204
        Draw-Card $g $x 112 172 246 ''
        $g.DrawString($labels[$i], $fL, $bD, [Drawing.RectangleF]::new($x, 118, 172, 26), $sfC)
        Draw-MedButton $g ($x + 16) 150 140 46 '+' 'center'
        Draw-Well $g ($x + 10) 206 152 74 '#C5D4E6' '#48648B' 8
        Draw-MedButton $g ($x + 16) 290 140 46 '-' 'center'
        if ($withSampleText) {
            $g.DrawString($samples[$i], $fV, $bD, [Drawing.RectangleF]::new($x + 10, 206, 152, 74), $sfC)
        }
    }

    Draw-MedButton $g 454 374 140 42 'Cancel' 'center'
    Draw-MedButton $g 608 374 168 42 'Save RTC' 'center' $true

    $fL.Dispose(); $fV.Dispose(); $bD.Dispose(); $sfC.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-RtcKey([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' 'Back' 'back' $withSampleText
    Draw-SubBanner $g 'SYSTEM / CLOCK' 'Enter RTC Value' '' 'Cancel'

    Draw-Well $g 220 112 360 54 '#EEF4FB' '#48648B' 8
    $keys = @('1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', 'Back')
    for ($i = 0; $i -lt 12; $i++) {
        $kx = 220 + ($i % 3) * 124
        $ky = 178 + [Math]::Floor($i / 3) * 46
        Draw-MedButton $g $kx $ky 114 40 $keys[$i] 'center'
    }
    Draw-MedButton $g 220 382 172 38 'Cancel' 'center'
    Draw-MedButton $g 408 382 172 38 'Apply' 'center' $true

    if ($withSampleText) {
        $fV = [Drawing.Font]::new('Segoe UI', 32, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
        $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center
        $g.DrawString('2026', $fV, $bD, [Drawing.RectangleF]::new(220, 112, 360, 54), $sfC)
        $fV.Dispose(); $bD.Dispose(); $sfC.Dispose()
    }

    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-Info([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' 'Menu' 'play' $withSampleText
    Draw-SubBanner $g 'DEVICE / SYSTEM INFORMATION' 'System Information' '' 'Back to Home'

    Draw-Card $g 22 110 332 304 'DEVICE OVERVIEW'
    $fH = [Drawing.Font]::new('Segoe UI', 21, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fD = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Regular, [Drawing.GraphicsUnit]::Pixel)
    $fL = [Drawing.Font]::new('Segoe UI', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
    $bM = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#365275'))
    $linePen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#C0CFE0'), 1)
    $sfR = [Drawing.StringFormat]::new(); $sfR.Alignment = [Drawing.StringAlignment]::Far

    $g.DrawString('Plasma Thawing System', $fH, $bD, 38, 140)
    $g.DrawString('Two process zones (Zone A / Zone B).' + "`n" + 'Eight bag positions per zone.', $fD, $bM, 38, 174)

    $leftRows = @(
        @('Display', 'NX8048P050_011'),
        @('Resolution', '800 x 480'),
        @('UART Protocol', 'Test1 115200 8N1')
    )
    for ($i = 0; $i -lt $leftRows.Count; $i++) {
        $ry = 246 + $i * 44
        $g.DrawString($leftRows[$i][0], $fL, $bM, 38, $ry)
        $g.DrawString($leftRows[$i][1], $fL, $bD, [Drawing.RectangleF]::new(150, $ry, 188, 22), $sfR)
        if ($i -lt ($leftRows.Count - 1)) { $g.DrawLine($linePen, 38, $ry + 32, 338, $ry + 32) }
    }

    Draw-Card $g 370 110 408 304 'SOFTWARE VERSIONS & DIAGNOSTICS'
    $verRows = @(
        @('System software', 'Not received'),
        @('ESP32 gateway', 'Not received'),
        @('LPC controller', 'Not received'),
        @('HMI project', 'v2.0 (14 pages)')
    )
    for ($i = 0; $i -lt $verRows.Count; $i++) {
        $ry = 144 + $i * 34
        $g.DrawString($verRows[$i][0], $fL, $bM, 388, $ry)
        $g.DrawString($verRows[$i][1], $fL, $bD, [Drawing.RectangleF]::new(540, $ry, 220, 22), $sfR)
        if ($i -lt 3) { $g.DrawLine($linePen, 388, $ry + 25, 760, $ry + 25) }
    }

    $divPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#9EB4CE'), 2)
    $g.DrawLine($divPen, 388, 284, 760, 284)
    $divPen.Dispose()

    $g.DrawString('Board temp', $fL, $bM, 388, 312)
    if ($withSampleText) {
        $g.DrawString('42.5 C', $fL, $bD, [Drawing.RectangleF]::new(590, 312, 170, 22), $sfR)
    }

    $fH.Dispose(); $fD.Dispose(); $fL.Dispose(); $bD.Dispose(); $bM.Dispose(); $linePen.Dispose(); $sfR.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Save-HeaderSprite([int]$w, [int]$h, [single]$headerY, [string]$fileName, [scriptblock]$drawer) {
    $iconsDir = Join-Path $assetsDir 'icons'
    New-Item -ItemType Directory -Path $iconsDir -Force | Out-Null
    $bmp = [Drawing.Bitmap]::new($w * 4, $h * 4)
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $g.ScaleTransform(4, 4)

    $barBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new(0, -$headerY),
        [Drawing.PointF]::new(0, 44 - $headerY),
        [Drawing.ColorTranslator]::FromHtml('#2C4267'),
        [Drawing.ColorTranslator]::FromHtml('#203250')
    )
    $g.FillRectangle($barBrush, 0, 0, $w, $h)
    $barBrush.Dispose()

    & $drawer $g

    $out = [Drawing.Bitmap]::new($w, $h)
    $og = [Drawing.Graphics]::FromImage($out)
    $og.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $og.DrawImage($bmp, 0, 0, $w, $h)
    $out.Save((Join-Path $iconsDir $fileName), [Drawing.Imaging.ImageFormat]::Png)
    $og.Dispose(); $out.Dispose(); $g.Dispose(); $bmp.Dispose()
}

function Render-HeaderIcons {
    for ($s = 0; $s -lt 4; $s++) {
        $st = $s
        Save-HeaderSprite 32 26 9 "wifi_$s.png" { param($g) Draw-WifiIcon $g 0 0 32 26 $st }
    }
    foreach ($k in @('unknown', '0', '1', '2')) {
        $kk = $k
        Save-HeaderSprite 34 26 4 "usb_$k.png" { param($g) Draw-UsbIcon $g 0 0 34 26 $kk }
    }
    Save-HeaderSprite 36 30 7 'wl_unknown.png' { param($g) Draw-WaterLevelIcon $g 0 0 36 30 'unknown' 'neutral' }
    for ($lvl = 0; $lvl -le 3; $lvl++) {
        $ll = [string]$lvl
        Save-HeaderSprite 36 30 7 "wl_${lvl}_blue.png" { param($g) Draw-WaterLevelIcon $g 0 0 36 30 $ll 'blue' }
    }
    foreach ($tone in @('dim', 'green', 'yellow', 'red')) {
        $tt = $tone
        Save-HeaderSprite 24 24 10 "led_${tone}.png" { param($g) Draw-StatusLed $g 0 0 24 $tt }
    }
    foreach ($spec in @(
        @{ file='logs_normal.png';       active=$false; alert=$false },
        @{ file='logs_alert.png';        active=$false; alert=$true  },
        @{ file='logs_active.png';       active=$true;  alert=$false },
        @{ file='logs_active_alert.png'; active=$true;  alert=$true  }
    )) {
        $isAct = $spec.active
        $isAlt = $spec.alert
        Save-HeaderSprite 118 32 6 $spec.file {
            param($g)
            Draw-MedButton $g 0 0 118 32 'Data logs' 'folder' $isAct
            if ($isAlt) {
                $eb = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#D92D20'))
                $ep = [Drawing.Pen]::new([Drawing.Color]::White, 1.5)
                $g.FillEllipse($eb, 100, 1, 16, 16)
                $g.DrawEllipse($ep, 100, 1, 16, 16)
                $eb.Dispose(); $ep.Dispose()
                $ef = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
                $sf = [Drawing.StringFormat]::new(); $sf.Alignment = [Drawing.StringAlignment]::Center; $sf.LineAlignment = [Drawing.StringAlignment]::Center
                $g.DrawString('!', $ef, [Drawing.Brushes]::White, [Drawing.RectangleF]::new(100, 0.5, 16, 16.5), $sf)
                $ef.Dispose(); $sf.Dispose()
            }
        }
    }
}

function Render-History([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' 'Menu' 'play' $withSampleText $true
    Draw-SubBanner $g 'DEVICE / DATA LOGS' 'Run History' '' 'Back to Home'

    # Filter tabs (All / Completed / Stopped rendered dynamically on page 12) + Error Log tab
    if ($withSampleText) {
        Draw-MedButton $g 22  106 82  30 'All'       'center' $true
        Draw-MedButton $g 112 106 114 30 'Completed' 'center' $false
        Draw-MedButton $g 234 106 100 30 'Stopped'   'center' $false
    }
    Draw-MedButton $g 342 106 122 30 'Error Log' 'center' $false

    Draw-Card $g 22 144 756 226 ''
    $fH = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fR = [Drawing.Font]::new('Consolas', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fN = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bK = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1C5B8C'))
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
    $bM = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#2D4B73'))
    $linePen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#BDD0E3'), 1.2)
    $sfR = [Drawing.StringFormat]::new(); $sfR.Alignment = [Drawing.StringAlignment]::Far

    $g.DrawString('DATE / TIME               BATH TEMP / RESULT', $fH, $bK, 38, 154)
    $g.DrawLine($linePen, 34, 176, 766, 176)

    for ($i = 0; $i -lt 5; $i++) {
        $ry = 182 + $i * 36
        $fill = if ($i % 2 -eq 0) { '#DCE6F2' } else { '#CBD8E8' }
        Draw-Well $g 34 $ry 732 30 $fill '#9AB0C9' 4
    }

    $g.DrawString('Latest 5 completed or stopped runs stored on HMI.', $fN, $bM, 24, 390)
    Draw-MedButton $g 664 380 114 34 'Clear logs' 'center'

    if ($withSampleText) {
        $g.DrawString('2 records', $fN, $bD, [Drawing.RectangleF]::new(610, 111, 168, 22), $sfR)
        $g.DrawString('23/11 16:50   Bath 37.0 C   Completed', $fR, $bD, 42, 189)
        $g.DrawString('23/11 16:12   Bath 36.8 C   Stopped',   $fR, $bD, 42, 225)
    }

    $fH.Dispose(); $fR.Dispose(); $fN.Dispose(); $bK.Dispose(); $bD.Dispose(); $bM.Dispose(); $linePen.Dispose(); $sfR.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-ErrLog([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-Chrome $g 'Home' 'back' 'Menu' 'play' $withSampleText $true
    Draw-SubBanner $g 'DEVICE / DATA LOGS' 'Error Log' '' 'Back to Home'

    Draw-MedButton $g 22  106 82  30 'All'       'center' $false
    Draw-MedButton $g 112 106 114 30 'Completed' 'center' $false
    Draw-MedButton $g 234 106 100 30 'Stopped'   'center' $false
    Draw-MedButton $g 342 106 122 30 'Error Log' 'center' $true

    Draw-Card $g 22 144 756 226 ''
    $fH = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fR = [Drawing.Font]::new('Consolas', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fN = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bK = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1C5B8C'))
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
    $bE = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#C92A2A'))
    $bM = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#2D4B73'))
    $linePen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#BDD0E3'), 1.2)
    $sfR = [Drawing.StringFormat]::new(); $sfR.Alignment = [Drawing.StringAlignment]::Far

    $g.DrawString('TIME',        $fH, $bK, 38, 154)
    $g.DrawString('CODE',        $fH, $bK, 186, 154)
    $g.DrawString('DESCRIPTION', $fH, $bK, 294, 154)
    $g.DrawLine($linePen, 34, 176, 766, 176)

    for ($i = 0; $i -lt 5; $i++) {
        $ry = 182 + $i * 36
        $fill = if ($i % 2 -eq 0) { '#DCE6F2' } else { '#CBD8E8' }
        Draw-Well $g 34 $ry 732 30 $fill '#9AB0C9' 4
        $g.DrawLine($linePen, 178, $ry + 2, 178, $ry + 28)
        $g.DrawLine($linePen, 286, $ry + 2, 286, $ry + 28)
    }

    $g.DrawString('System error log (live fault view; full persistence planned).', $fN, $bM, 24, 390)
    Draw-MedButton $g 664 380 114 34 'Clear logs' 'center'

    if ($withSampleText) {
        $g.DrawString('1 error', $fN, $bE, [Drawing.RectangleF]::new(610, 111, 168, 22), $sfR)
        $g.DrawString('23/11 16:40', $fR, $bD, 40, 189)
        $g.DrawString('E003',        $fR, $bE, 188, 189)
        $g.DrawString('Over-temperature alarm (> 42.0 C)', $fN, $bD, 296, 189)
    }

    $fH.Dispose(); $fR.Dispose(); $fN.Dispose(); $bK.Dispose(); $bD.Dispose(); $bE.Dispose(); $bM.Dispose(); $linePen.Dispose(); $sfR.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-Sleep([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    $bgB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#070C14'))
    $g.FillRectangle($bgB, 0, 0, 800, 480)
    $bgB.Dispose()

    # Subtle dark centered WAKE UP pill (entire 800x480 screen is clickable)
    $pill = New-RoundedRect 240 198 320 84 16
    $pillBg = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0D1624'))
    $pillPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#1F3047'), 1.8)
    $g.FillPath($pillBg, $pill)
    $g.DrawPath($pillPen, $pill)
    $pillBg.Dispose(); $pillPen.Dispose(); $pill.Dispose()

    $fWake = [Drawing.Font]::new('Segoe UI', 40, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bWake = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#5A7394'))
    $sf = [Drawing.StringFormat]::new()
    $sf.Alignment = [Drawing.StringAlignment]::Center
    $sf.LineAlignment = [Drawing.StringAlignment]::Center
    $g.DrawString('WAKE UP', $fWake, $bWake, [Drawing.RectangleF]::new(240, 198, 320, 84), $sf)
    $fWake.Dispose(); $bWake.Dispose(); $sf.Dispose()

    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Draw-StopAllButton($g, [single]$x, [single]$y, [single]$w, [single]$h) {
    $shPath = New-RoundedRect ($x + 1) ($y + 2) $w $h 4.5
    $shBrush = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(90, 20, 10, 12))
    $g.FillPath($shBrush, $shPath); $shBrush.Dispose(); $shPath.Dispose()

    $path = New-RoundedRect $x $y $w $h 4
    $bg = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new($x, $y), [Drawing.PointF]::new($x, $y + $h),
        [Drawing.ColorTranslator]::FromHtml('#E03B48'), [Drawing.ColorTranslator]::FromHtml('#A61E24')
    )
    $g.FillPath($bg, $path); $bg.Dispose()
    $pen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#680F14'), 1.4)
    $hi = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#FF9AA2'), 1.1)
    $g.DrawPath($pen, $path)
    $g.DrawLine($hi, $x + 2, $y + 1.5, $x + $w - 2, $y + 1.5)
    $pen.Dispose(); $hi.Dispose(); $path.Dispose()

    $f = [Drawing.Font]::new('Segoe UI', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $sf = [Drawing.StringFormat]::new(); $sf.Alignment = [Drawing.StringAlignment]::Center; $sf.LineAlignment = [Drawing.StringAlignment]::Center
    $g.DrawString('STOP ALL', $f, [Drawing.Brushes]::White, [Drawing.RectangleF]::new($x, $y, $w, $h), $sf)
    $f.Dispose(); $sf.Dispose()
}

function Draw-ServiceChrome($g, [int]$tabIdx, [bool]$withSampleText) {
    Draw-Chrome $g 'Home' 'back' 'Menu' 'play' $withSampleText
    Draw-SubBanner $g 'SERVICE MODE / HARDWARE TEST' 'Service Diagnostics' '' 'Back to Menu'
    $tabs = @('1. Outputs & PWM', '2. Sensors & Analog', '3. Bus, IRQ & UART')
    for ($i = 0; $i -lt 3; $i++) {
        Draw-MedButton $g (22 + $i * 192) 106 184 32 $tabs[$i] 'center' ($i -eq $tabIdx)
    }
    Draw-StopAllButton $g 636 106 142 32
}

function Render-SvcOut([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-ServiceChrome $g 0 $withSampleText

    Draw-Card $g 22  146 368 270 'CIRCULATION PUMPS (P2.1-2.4, P2.6)'
    Draw-Card $g 404 146 374 158 'HEATER PWM1.1 (P2.0 · 10 KHZ)'
    Draw-Card $g 404 312 374 104 'FAN, DRAIN & STATUS LEDS'

    $fNote = [Drawing.Font]::new('Segoe UI', 11, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bNote = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#365275'))
    $g.DrawString('Pin map: P2.1, P2.2, P2.3, P2.4, P2.6', $fNote, $bNote, 38, 318)

    Draw-MedButton $g 38  350 160 46 'All 5 Pumps ON'  'center' $false
    Draw-MedButton $g 214 350 160 46 'All 5 Pumps OFF' 'center' $false

    Draw-Well $g 418 174 346 24 '#EBF2FA' '#8AA6C6' 6
    $bLbl = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#243D61'))
    $g.DrawString('Dual T (Period ms)', $fNote, $bLbl, 418, 244)
    $g.DrawString('Dual Ton (On ms)',   $fNote, $bLbl, 596, 244)
    Draw-MedButton $g 418 260 32 34 '-' 'center' $false
    Draw-Well $g 453 260 98 34 '#EBF2FA' '#8AA6C6' 6
    Draw-MedButton $g 554 260 32 34 '+' 'center' $false
    Draw-MedButton $g 596 260 32 34 '-' 'center' $false
    Draw-Well $g 631 260 98 34 '#EBF2FA' '#8AA6C6' 6
    Draw-MedButton $g 732 260 32 34 '+' 'center' $false
    $fNote.Dispose(); $bNote.Dispose(); $bLbl.Dispose()

    if ($withSampleText) {
        $iconsDir = Join-Path $assetsDir 'icons'
        $sampleSprites = @(
            @('svc_p1_on.png',    38,  184), @('svc_p2_off.png', 153, 184),
            @('svc_p3_off.png',   268, 184), @('svc_p4_off.png', 95,  248),
            @('svc_p5_on.png',    211, 248),
            @('svc_h_off_off.png',418, 204), @('svc_h_25_off.png',476, 204),
            @('svc_h_50_off.png', 534, 204), @('svc_h_75_off.png',592, 204),
            @('svc_h_100_off.png',650, 204), @('svc_h_dual_on.png',708, 204),
            @('svc_fan_on.png',   418, 340), @('svc_drn_off.png', 596, 340),
            @('svc_ledg_on.png',  418, 378), @('svc_ledr_off.png',596, 378)
        )
        foreach ($sp in $sampleSprites) {
            $p = Join-Path $iconsDir $sp[0]
            if (Test-Path $p) {
                $im = [Drawing.Image]::FromFile($p)
                $g.DrawImage($im, $sp[1], $sp[2])
                $im.Dispose()
            }
        }
        $fB = [Drawing.Font]::new('Segoe UI', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))
        $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center
        $g.DrawString('Mode: Dual | 50% | 1000/500ms', $fB, $bD, 424, 178)
        $g.DrawString('1000ms', $fB, $bD, [Drawing.RectangleF]::new(453, 260, 98, 34), $sfC)
        $g.DrawString('500ms',  $fB, $bD, [Drawing.RectangleF]::new(631, 260, 98, 34), $sfC)
        $fB.Dispose(); $bD.Dispose(); $sfC.Dispose()
    }

    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-SvcSens([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-ServiceChrome $g 1 $withSampleText

    Draw-Card $g 22  146 386 270 'PT1000 4-CH (MAX31865 + TMUX1108)'
    Draw-Card $g 422 146 356 130 'DS18B20 (P0.22) & WATER FLOATS'
    Draw-Card $g 422 286 356 130 'ANALOG INPUT P1.30 (ADC0 · AD0.4)'

    $fL = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fV = [Drawing.Font]::new('Consolas', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bM = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#243D61'))
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))

    $chNames = @('Ch0 Bath', 'Ch1 Ref', 'Ch2 Zone A', 'Ch3 Zone B')
    $chSample = @('36.8 C | 1142.9 R | OK', '36.9 C | 1143.2 R | OK', '36.7 C | 1142.5 R | OK', '--.- C | 0.0 R | F00')
    for ($i = 0; $i -lt 4; $i++) {
        $ry = 178 + $i * 44
        $g.DrawString($chNames[$i], $fL, $bM, 36, $ry + 9)
        Draw-Well $g 126 $ry 268 34 '#EBF2FA' '#8AA6C6' 6
        if ($withSampleText) { $g.DrawString($chSample[$i], $fV, $bD, 134, $ry + 9) }
    }
    Draw-Well $g 36 362 358 38 '#EBF2FA' '#8AA6C6' 6
    if ($withSampleText) { $g.DrawString('SPI:OK(55/AA) DRDY:OK 62ms', $fV, $bD, 44, 373) }

    $g.DrawString('DS18',  $fL, $bM, 436, 184)
    $g.DrawString('Float', $fL, $bM, 436, 230)
    Draw-Well $g 486 174 276 36 '#EBF2FA' '#8AA6C6' 6
    Draw-Well $g 486 220 276 36 '#EBF2FA' '#8AA6C6' 6
    if ($withSampleText) {
        $g.DrawString('42.5 C | 12bit | CRC:OK', $fV, $bD, 494, 184)
        $g.DrawString('Lv 3 [P2.7:0 P2.8:0 P2.9:0]', $fV, $bD, 494, 230)
    }

    Draw-Well $g 438 320 324 52 '#EBF2FA' '#8AA6C6' 6
    if ($withSampleText) {
        $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center
        $g.DrawString('ADC:2048 (1650mV / 1.65V)', $fV, $bD, [Drawing.RectangleF]::new(438, 320, 324, 52), $sfC)
        $sfC.Dispose()
    }
    $g.DrawString('12-bit ADC0 ch4 (0..4095) · 3.3V ref', $fL, $bM, 444, 384)

    $fL.Dispose(); $fV.Dispose(); $bM.Dispose(); $bD.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-SvcBus([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-ServiceChrome $g 2 $withSampleText

    Draw-Card $g 22  146 386 128 'EEPROM 24C256 (I2C1 P0.0 / P0.1)'
    Draw-Card $g 22  284 386 132 'P2.5 EXTERNAL IRQ GUARD (EINT3)'
    Draw-Card $g 422 146 356 270 'UART1 (HMI) & UART2 (ESP32)'

    $fL = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fV = [Drawing.Font]::new('Consolas', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bM = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#243D61'))
    $bD = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0C1B30'))

    Draw-Well $g 38 176 354 38 '#EBF2FA' '#8AA6C6' 6
    if ($withSampleText) { $g.DrawString('0x50 ACK | Bus:1/1 | RW:PASS', $fV, $bD, 46, 187) }
    Draw-MedButton $g 38 224 354 38 'Run Non-Destructive R/W Test' 'center' $true

    Draw-Well $g 38 314 354 38 '#EBF2FA' '#8AA6C6' 6
    if ($withSampleText) {
        $g.DrawString('ARM Up L:1/1 IRQ:0 OK', $fV, $bD, 46, 325)
        $iconsDir = Join-Path $assetsDir 'icons'
        foreach ($sp in @(@('svc_arm_on.png', 38, 364), @('svc_dis_off.png', 128, 364))) {
            $p = Join-Path $iconsDir $sp[0]
            if (Test-Path $p) {
                $im = [Drawing.Image]::FromFile($p)
                $g.DrawImage($im, $sp[1], $sp[2])
                $im.Dispose()
            }
        }
    }
    Draw-MedButton $g 218 364 84 38 'Pull'   'center' $false
    Draw-MedButton $g 308 364 84 38 'Clear'  'center' $false

    $g.DrawString('UART1 (P0.15/16 HMI)',   $fL, $bM, 438, 178)
    Draw-Well $g 438 198 324 38 '#EBF2FA' '#8AA6C6' 6
    if ($withSampleText) { $g.DrawString('TX:128 RX:14 ERR:0 OK', $fV, $bD, 446, 209) }

    $g.DrawString('UART2 (P0.10/11 ESP32)', $fL, $bM, 438, 246)
    Draw-Well $g 438 266 324 38 '#EBF2FA' '#8AA6C6' 6
    if ($withSampleText) { $g.DrawString('TX:4 RX:0 ERR:0 OK', $fV, $bD, 446, 277) }

    $g.DrawString('UART1: HMI link · UART2: ESP32 link', $fL, $bM, 438, 324)
    Draw-MedButton $g 438 364 156 38 'Ping ESP32'  'center' $true
    Draw-MedButton $g 606 364 156 38 'Reset Stats' 'center' $false

    $fL.Dispose(); $fV.Dispose(); $bM.Dispose(); $bD.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-CheckSprites {
    $iconsDir = Join-Path $assetsDir 'icons'
    New-Item -ItemType Directory -Path $iconsDir -Force | Out-Null
    $specs = @(
        @{ file='chk_wait.png'; kind='wait' },
        @{ file='chk_run.png';  kind='run'  },
        @{ file='chk_ok.png';   kind='ok'   },
        @{ file='chk_err.png';  kind='err'  },
        @{ file='chk_warn.png'; kind='warn' }
    )
    foreach ($sp in $specs) {
        $bmp = [Drawing.Bitmap]::new(18, 18)
        $g = [Drawing.Graphics]::FromImage($bmp)
        $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
        $g.Clear([Drawing.ColorTranslator]::FromHtml('#EBF2FA'))

        if ($sp.kind -eq 'wait') {
            $p = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#97ADC7'), 1.7)
            $g.DrawEllipse($p, 2.5, 2.5, 13, 13); $p.Dispose()
        } elseif ($sp.kind -eq 'run') {
            $p = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#0B5ED7'), 2.0)
            $g.DrawEllipse($p, 2.5, 2.5, 13, 13); $p.Dispose()
            $b = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0B5ED7'))
            $g.FillEllipse($b, 6.5, 6.5, 5, 5); $b.Dispose()
        } elseif ($sp.kind -eq 'ok') {
            $b = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#198754'))
            $g.FillEllipse($b, 1.5, 1.5, 15, 15); $b.Dispose()
            $p = [Drawing.Pen]::new([Drawing.Color]::White, 2.1)
            $p.StartCap = [Drawing.Drawing2D.LineCap]::Round
            $p.EndCap   = [Drawing.Drawing2D.LineCap]::Round
            $p.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
            $g.DrawLines($p, @(
                [Drawing.PointF]::new(5.1, 9.2),
                [Drawing.PointF]::new(7.8, 11.9),
                [Drawing.PointF]::new(13.1, 6.3)
            ))
            $p.Dispose()
        } elseif ($sp.kind -eq 'err') {
            $b = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#C92A2A'))
            $g.FillEllipse($b, 1.5, 1.5, 15, 15); $b.Dispose()
            $p = [Drawing.Pen]::new([Drawing.Color]::White, 2.0)
            $p.StartCap = [Drawing.Drawing2D.LineCap]::Round
            $p.EndCap   = [Drawing.Drawing2D.LineCap]::Round
            $g.DrawLine($p, 5.8, 5.8, 12.2, 12.2)
            $g.DrawLine($p, 12.2, 5.8, 5.8, 12.2)
            $p.Dispose()
        } elseif ($sp.kind -eq 'warn') {
            $b = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#B4690E'))
            $g.FillEllipse($b, 1.5, 1.5, 15, 15); $b.Dispose()
            $p = [Drawing.Pen]::new([Drawing.Color]::White, 2.0)
            $p.StartCap = [Drawing.Drawing2D.LineCap]::Round
            $p.EndCap   = [Drawing.Drawing2D.LineCap]::Round
            $g.DrawLine($p, 9.0, 5.0, 9.0, 9.8); $p.Dispose()
            $bw = [Drawing.SolidBrush]::new([Drawing.Color]::White)
            $g.FillEllipse($bw, 7.9, 11.7, 2.2, 2.2); $bw.Dispose()
        }

        $bmp.Save((Join-Path $iconsDir $sp.file), [Drawing.Imaging.ImageFormat]::Png)
        $g.Dispose(); $bmp.Dispose()
    }
}

function Draw-SplashChrome($g, [string]$titleLeft, [string]$titleRight) {
    $wsBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new(0, 40), [Drawing.PointF]::new(0, 480),
        [Drawing.ColorTranslator]::FromHtml('#EFF5FC'), [Drawing.ColorTranslator]::FromHtml('#DCE7F4')
    )
    $g.FillRectangle($wsBrush, 0, 40, 800, 440); $wsBrush.Dispose()

    $hdrBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new(0, 0), [Drawing.PointF]::new(0, 40),
        [Drawing.ColorTranslator]::FromHtml('#1D4274'), [Drawing.ColorTranslator]::FromHtml('#10284B')
    )
    $g.FillRectangle($hdrBrush, 0, 0, 800, 40); $hdrBrush.Dispose()
    $rimP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#0A1A33'), 1.8)
    $g.DrawLine($rimP, 0, 39, 800, 39); $rimP.Dispose()

    $fHdrL = [Drawing.Font]::new('Segoe UI', 14, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fHdrR = [Drawing.Font]::new('Segoe UI', 11, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bW    = [Drawing.SolidBrush]::new([Drawing.Color]::White)
    $bIce  = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#B7D2F0'))
    $sfR   = [Drawing.StringFormat]::new(); $sfR.Alignment = [Drawing.StringAlignment]::Far; $sfR.LineAlignment = [Drawing.StringAlignment]::Center
    $g.DrawString($titleLeft, $fHdrL, $bW, 22, 10)
    $g.DrawString($titleRight, $fHdrR, $bIce, [Drawing.RectangleF]::new(460, 0, 318, 40), $sfR)
    $fHdrL.Dispose(); $fHdrR.Dispose(); $bW.Dispose(); $bIce.Dispose(); $sfR.Dispose()
}

function Render-Welcome([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    Draw-SplashChrome $g '+D MEDICAL' 'SYSTEM INITIALIZING'

    # Expanded Frosted-Glass Hero Card (x: 32, y: 58, w: 736, h: 398) — Logo & Device Name ONLY
    $shPath = New-RoundedRect 34 61 736 398 16
    $shB = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(42, 16, 36, 66))
    $g.FillPath($shB, $shPath); $shB.Dispose(); $shPath.Dispose()

    $heroPath = New-RoundedRect 32 58 736 398 16
    $heroBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new(32, 58), [Drawing.PointF]::new(32, 456),
        [Drawing.ColorTranslator]::FromHtml('#F7FAFE'), [Drawing.ColorTranslator]::FromHtml('#DCE8F6')
    )
    $g.FillPath($heroBrush, $heroPath); $heroBrush.Dispose()

    $clipSave = $g.Save()
    $g.SetClip($heroPath)
    $sheenBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new(32, 58), [Drawing.PointF]::new(32, 226),
        [Drawing.Color]::FromArgb(135, 255, 255, 255), [Drawing.Color]::FromArgb(0, 255, 255, 255)
    )
    $g.FillEllipse($sheenBrush, -40, 10, 880, 220); $sheenBrush.Dispose()
    $g.Restore($clipSave)

    $heroInP = [Drawing.Pen]::new([Drawing.Color]::FromArgb(205, 255, 255, 255), 1.5)
    $heroInPath = New-RoundedRect 33.5 59.5 733 395 15
    $g.DrawPath($heroInP, $heroInPath); $heroInP.Dispose(); $heroInPath.Dispose()
    $heroP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#48658C'), 1.8)
    $g.DrawPath($heroP, $heroPath); $heroP.Dispose(); $heroPath.Dispose()

    $logoPath = Join-Path $assetsDir 'brand_logo.png'
    if (Test-Path $logoPath) {
        $logoImg = [Drawing.Image]::FromFile($logoPath)
        $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $g.DrawImage($logoImg, 272, 86, 256, 256)
        $logoImg.Dispose()
    }

    $divDark = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#B7CBE0'), 1.4)
    $divHi   = [Drawing.Pen]::new([Drawing.Color]::FromArgb(210, 255, 255, 255), 1.4)
    $g.DrawLine($divDark, 150, 360, 650, 360)
    $g.DrawLine($divHi,   150, 361.5, 650, 361.5)
    $divDark.Dispose(); $divHi.Dispose()

    $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center
    $fBrand = [Drawing.Font]::new('Segoe UI', 28, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bNavy  = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#102B52'))
    $g.DrawString('PLASMA THAWING BATH', $fBrand, $bNavy, [Drawing.RectangleF]::new(60, 376, 680, 48), $sfC)
    $fBrand.Dispose(); $bNavy.Dispose(); $sfC.Dispose()

    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-Startup([bool]$withSampleText, [string]$outFile) {
    $bmp, $g = New-BaseCanvas
    $dot = [char]0x00B7
    Draw-SplashChrome $g 'HARDWARE SELF-TEST' "POST DIAGNOSTICS $dot EXCL. DRAIN"

    $sfC = [Drawing.StringFormat]::new(); $sfC.Alignment = [Drawing.StringAlignment]::Center; $sfC.LineAlignment = [Drawing.StringAlignment]::Center
    $sfR = [Drawing.StringFormat]::new(); $sfR.Alignment = [Drawing.StringAlignment]::Far; $sfR.LineAlignment = [Drawing.StringAlignment]::Center
    $sfL = [Drawing.StringFormat]::new(); $sfL.Alignment = [Drawing.StringAlignment]::Near; $sfL.LineAlignment = [Drawing.StringAlignment]::Center

    # Main PC-Installer Checklist Card (x: 32, y: 52, w: 736, h: 340)
    $chkPath = New-RoundedRect 32 52 736 340 10
    $chkB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#EBF2FA'))
    $chkP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#48658C'), 1.6)
    $g.FillPath($chkB, $chkPath); $g.DrawPath($chkP, $chkPath)
    $chkB.Dispose(); $chkP.Dispose(); $chkPath.Dispose()

    $fK    = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fTiny = [Drawing.Font]::new('Segoe UI', 10.5, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bK     = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#1C5B8C'))
    $bMuted = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#47648A'))
    $bNavy  = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#102B52'))

    $g.DrawString('SYSTEM CHECKLIST (14 CHECKS)', $fK, $bK, 48, 62)
    $g.DrawString('PRE-RUN DIAGNOSTICS', $fTiny, $bMuted, [Drawing.RectangleF]::new(400, 60, 352, 20), $sfR)
    $fK.Dispose(); $bK.Dispose()

    $sepP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#C5D5E8'), 1.3)
    $g.DrawLine($sepP, 46, 86, 754, 86)

    # Scrollable Viewport Box (x: 46, y: 92, w: 672, h: 262) holding 7 visible slots
    $vpPath = New-RoundedRect 46 92 672 262 6
    $vpB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#EBF2FA'))
    $vpP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#8AA3C1'), 1.2)
    $g.FillPath($vpB, $vpPath); $g.DrawPath($vpP, $vpPath)
    $vpB.Dispose(); $vpP.Dispose(); $vpPath.Dispose()

    $rowSep = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#D7E3F1'), 1)
    for ($s = 1; $s -lt 7; $s++) {
        $divY = 97 + $s * 36 - 1
        $g.DrawLine($rowSep, 54, $divY, 710, $divY)
    }

    # Vertical Scrollbar (x: 726, y: 92, w: 28, h: 262): Up btn (26px) + Track (206px) + Down btn (26px)
    $sbTrackPath = New-RoundedRect 726 120 28 206 4
    $sbTrackB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#D2DFEE'))
    $sbTrackP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#6D89AC'), 1.2)
    $g.FillPath($sbTrackB, $sbTrackPath); $g.DrawPath($sbTrackP, $sbTrackPath)
    $sbTrackB.Dispose(); $sbTrackP.Dispose(); $sbTrackPath.Dispose()

    foreach ($btnY in @(92, 328)) {
        $sbBtn = New-RoundedRect 726 $btnY 28 26 4
        $sbGrad = [Drawing.Drawing2D.LinearGradientBrush]::new(
            [Drawing.PointF]::new(726, $btnY), [Drawing.PointF]::new(726, $btnY + 26),
            [Drawing.ColorTranslator]::FromHtml('#F4F8FD'), [Drawing.ColorTranslator]::FromHtml('#C2D3E7')
        )
        $sbP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#48658C'), 1.3)
        $g.FillPath($sbGrad, $sbBtn); $g.DrawPath($sbP, $sbBtn)
        $sbGrad.Dispose(); $sbP.Dispose(); $sbBtn.Dispose()
    }
    $g.FillPolygon($bNavy, @([Drawing.PointF]::new(740, 100), [Drawing.PointF]::new(733, 109), [Drawing.PointF]::new(747, 109)))
    $g.FillPolygon($bNavy, @([Drawing.PointF]::new(733, 337), [Drawing.PointF]::new(747, 337), [Drawing.PointF]::new(740, 346)))

    $fLbl  = [Drawing.Font]::new('Segoe UI', 13, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $fSpec = [Drawing.Font]::new('Consolas', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
    $bDark = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0F2440'))
    $bPass = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#198754'))
    $bFail = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#C92A2A'))
    $bBlue = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0B5ED7'))

    if ($withSampleText) {
        # Scrollbar thumb in lower position matching scrolled viewport (Items 8-14 / 14)
        $thB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#2F496C'))
        $g.FillRectangle($thB, 729, 223, 22, 100); $thB.Dispose()

        $sampleRows = @(
            @{ t='Pump 1';            spec='PASS';        s='chk_ok.png';  b=$bPass },
            @{ t='Pump 2';            spec='PASS';        s='chk_ok.png';  b=$bPass },
            @{ t='Pump 3';            spec='FAIL';        s='chk_err.png'; b=$bFail },
            @{ t='Pump 4';            spec='PASS';        s='chk_ok.png';  b=$bPass },
            @{ t='Pump 5';            spec='PASS';        s='chk_ok.png';  b=$bPass },
            @{ t='Heater';            spec='PASS';        s='chk_ok.png';  b=$bPass },
            @{ t='Communication Bus'; spec='CHECKING...'; s='chk_run.png'; b=$bBlue }
        )
        for ($s = 0; $s -lt 7; $s++) {
            $ry = 97 + $s * 36
            $icImg = [Drawing.Image]::FromFile((Join-Path $assetsDir ('icons\' + $sampleRows[$s].s)))
            $g.DrawImage($icImg, 56, $ry + 9, 18, 18)
            $icImg.Dispose()
            $g.DrawString($sampleRows[$s].t, $fLbl, $bDark, [Drawing.RectangleF]::new(84, $ry + 6, 340, 24), $sfL)
            $g.DrawString($sampleRows[$s].spec, $fSpec, $sampleRows[$s].b, [Drawing.RectangleF]::new(430, $ry + 6, 280, 24), $sfR)
        }
        $g.DrawString('Items 8-14 / 14', $fTiny, $bMuted, [Drawing.RectangleF]::new(540, 363, 210, 22), $sfR)
    }

    $g.DrawString("Installer view $dot Auto-scrolls during POST", $fTiny, $bMuted, 48, 366)
    $sepP.Dispose(); $rowSep.Dispose(); $fTiny.Dispose(); $fSpec.Dispose()
    $bPass.Dispose(); $bFail.Dispose(); $bBlue.Dispose()

    # Bottom Loading Bar Card (x: 32, y: 402, w: 610, h: 62)
    Draw-Card $g 32 402 610 62 ''
    Draw-Well $g 46 435 582 18 '#C8D6E8' '#48648B' 4
    if ($withSampleText) {
        $fM = [Drawing.Font]::new('Segoe UI', 12, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
        $g.DrawString('Checking Communication Bus...', $fM, $bDark, 46, 409)
        $g.DrawString('93%', $fM, $bNavy, [Drawing.RectangleF]::new(552, 408, 78, 22), $sfR)
        $fM.Dispose()
        $barB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#0B5ED7'))
        $g.FillRectangle($barB, 49, 438, 536, 12); $barB.Dispose()
    }

    # Bottom-right Enter > button (x: 656, y: 404, w: 112, h: 58)
    Draw-MedButton $g 656 404 112 58 'Enter >' 'center' $true

    $fLbl.Dispose(); $bDark.Dispose(); $bNavy.Dispose(); $bMuted.Dispose(); $sfC.Dispose(); $sfR.Dispose(); $sfL.Dispose()
    Save-Canvas $bmp $outFile
    $g.Dispose(); $bmp.Dispose()
}

function Render-ZonePlaySprites {
    $iconsDir = Join-Path $assetsDir 'icons'
    New-Item -ItemType Directory -Path $iconsDir -Force | Out-Null
    $specs = @(
        @{ file = 'zone_play_ready.png';  kind = 'ready';  ring = '#2E4B73' },
        @{ file = 'zone_play_down.png';   kind = 'down';   ring = '#10233B' },
        @{ file = 'zone_play_locked.png'; kind = 'locked'; ring = '#7C92AD' },
        @{ file = 'zone_stop_up.png';     kind = 'stop';   ring = '#B02A37' },
        @{ file = 'zone_done_up.png';     kind = 'done';   ring = '#1557B0' }
    )
    foreach ($sp in $specs) {
        $bmp = [Drawing.Bitmap]::new(272, 272)
        $g = [Drawing.Graphics]::FromImage($bmp)
        $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.ScaleTransform(2, 2)

        # Match solid Zone A / Zone B card interior (#EEF4FA) seamlessly
        $g.Clear([Drawing.ColorTranslator]::FromHtml('#EEF4FA'))

        if ($sp.kind -eq 'down') {
            $cavB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#2F496C'))
            $g.FillEllipse($cavB, 9, 9, 118, 118); $cavB.Dispose()

            $face = [Drawing.Drawing2D.LinearGradientBrush]::new(
                [Drawing.PointF]::new(12, 12), [Drawing.PointF]::new(12, 126),
                [Drawing.ColorTranslator]::FromHtml('#9FB1C6'), [Drawing.ColorTranslator]::FromHtml('#C5D3E3')
            )
            $g.FillEllipse($face, 12, 12, 114, 114); $face.Dispose()

            $rim = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#E8F0F8'), 1.8)
            $g.DrawArc($rim, 14, 14, 110, 110, 15, 145); $rim.Dispose()

            $gp = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#1B3B66'), 3.2)
            $pts = @([Drawing.PointF]::new(57, 45), [Drawing.PointF]::new(57, 93), [Drawing.PointF]::new(95, 69))
            $g.DrawPolygon($gp, $pts); $gp.Dispose()
        } elseif ($sp.kind -eq 'locked') {
            $face = [Drawing.Drawing2D.LinearGradientBrush]::new(
                [Drawing.PointF]::new(10, 10), [Drawing.PointF]::new(10, 126),
                [Drawing.ColorTranslator]::FromHtml('#DAE3EE'), [Drawing.ColorTranslator]::FromHtml('#C3D0E0')
            )
            $g.FillEllipse($face, 10, 10, 116, 116); $face.Dispose()
            $ringP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($sp.ring), 2.0)
            $g.DrawEllipse($ringP, 10, 10, 116, 116); $ringP.Dispose()

            $triB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#8496AA'))
            $pts = @([Drawing.PointF]::new(55, 43), [Drawing.PointF]::new(55, 93), [Drawing.PointF]::new(95, 68))
            $g.FillPolygon($triB, $pts); $triB.Dispose()
        } else {
            # Raised 3D clinical medallion
            $sh = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(88, 16, 33, 58))
            $g.FillEllipse($sh, 10, 13, 118, 118); $sh.Dispose()

            $bevel = [Drawing.Drawing2D.LinearGradientBrush]::new(
                [Drawing.PointF]::new(9, 8), [Drawing.PointF]::new(9, 126),
                [Drawing.ColorTranslator]::FromHtml('#F7FAFE'), [Drawing.ColorTranslator]::FromHtml('#B8C8DC')
            )
            $g.FillEllipse($bevel, 9, 8, 118, 118); $bevel.Dispose()

            $inner = [Drawing.Drawing2D.LinearGradientBrush]::new(
                [Drawing.PointF]::new(16, 15), [Drawing.PointF]::new(16, 119),
                [Drawing.ColorTranslator]::FromHtml('#FAFBFD'), [Drawing.ColorTranslator]::FromHtml('#E4EDF7')
            )
            $g.FillEllipse($inner, 16, 15, 104, 104); $inner.Dispose()

            $ringP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($sp.ring), 2.4)
            $g.DrawEllipse($ringP, 9, 8, 118, 118); $ringP.Dispose()
            $hi = [Drawing.Pen]::new([Drawing.Color]::FromArgb(220, 255, 255, 255), 1.8)
            $g.DrawArc($hi, 12, 11, 112, 112, 195, 150); $hi.Dispose()

            if ($sp.kind -eq 'ready') {
                $triB = [Drawing.Drawing2D.LinearGradientBrush]::new(
                    [Drawing.PointF]::new(54, 42), [Drawing.PointF]::new(54, 94),
                    [Drawing.ColorTranslator]::FromHtml('#21A366'), [Drawing.ColorTranslator]::FromHtml('#146C43')
                )
                $pts = @([Drawing.PointF]::new(54, 42), [Drawing.PointF]::new(54, 94), [Drawing.PointF]::new(96, 68))
                $g.FillPolygon($triB, $pts); $triB.Dispose()
                $triP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#0F5132'), 1.5)
                $triP.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
                $g.DrawPolygon($triP, $pts); $triP.Dispose()
            } elseif ($sp.kind -eq 'stop') {
                $sq = New-RoundedRect 48 47 40 40 6
                $sqB = [Drawing.Drawing2D.LinearGradientBrush]::new(
                    [Drawing.PointF]::new(48, 47), [Drawing.PointF]::new(48, 87),
                    [Drawing.ColorTranslator]::FromHtml('#E04352'), [Drawing.ColorTranslator]::FromHtml('#A61E24')
                )
                $g.FillPath($sqB, $sq); $sqB.Dispose()
                $sqP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#7D141A'), 1.5)
                $g.DrawPath($sqP, $sq); $sqP.Dispose(); $sq.Dispose()
            } elseif ($sp.kind -eq 'done') {
                $ckP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#0B5ED7'), 8.5)
                $ckP.StartCap = [Drawing.Drawing2D.LineCap]::Round
                $ckP.EndCap = [Drawing.Drawing2D.LineCap]::Round
                $ckP.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
                $g.DrawLines($ckP, @(
                    [Drawing.PointF]::new(42, 69),
                    [Drawing.PointF]::new(60, 87),
                    [Drawing.PointF]::new(94, 49)
                ))
                $ckP.Dispose()
            }
        }

        $small = [Drawing.Bitmap]::new(136, 136)
        $sg = [Drawing.Graphics]::FromImage($small)
        $sg.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $sg.DrawImage($bmp, 0, 0, 136, 136)
        $small.Save((Join-Path $iconsDir $sp.file), [Drawing.Imaging.ImageFormat]::Png)
        $sg.Dispose(); $small.Dispose(); $g.Dispose(); $bmp.Dispose()
    }

    # Side-by-side 112x112 Pause-menu sprites (Left: Done checkmark, Right: Blue Continue Play)
    $smSpecs = @(
        @{ file = 'zone_done_sm_up.png';     kind = 'done_up';     ring = '#1557B0' },
        @{ file = 'zone_done_sm_down.png';   kind = 'done_down';   ring = '#10233B' },
        @{ file = 'zone_cont_sm_up.png';     kind = 'cont_up';     ring = '#1557B0' },
        @{ file = 'zone_cont_sm_down.png';   kind = 'cont_down';   ring = '#10233B' },
        @{ file = 'zone_cont_sm_locked.png'; kind = 'cont_locked'; ring = '#7C92AD' }
    )
    foreach ($sp in $smSpecs) {
        $bmp = [Drawing.Bitmap]::new(272, 272)
        $g = [Drawing.Graphics]::FromImage($bmp)
        $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.ScaleTransform(2, 2)
        $g.Clear([Drawing.ColorTranslator]::FromHtml('#EEF4FA'))

        if ($sp.kind -eq 'done_down' -or $sp.kind -eq 'cont_down') {
            $cavB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#2F496C'))
            $g.FillEllipse($cavB, 9, 9, 118, 118); $cavB.Dispose()
            $face = [Drawing.Drawing2D.LinearGradientBrush]::new(
                [Drawing.PointF]::new(12, 12), [Drawing.PointF]::new(12, 126),
                [Drawing.ColorTranslator]::FromHtml('#9FB1C6'), [Drawing.ColorTranslator]::FromHtml('#C5D3E3')
            )
            $g.FillEllipse($face, 12, 12, 114, 114); $face.Dispose()
            $rim = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#E8F0F8'), 2.2)
            $g.DrawArc($rim, 14, 14, 110, 110, 15, 145); $rim.Dispose()

            if ($sp.kind -eq 'done_down') {
                $ckP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#084298'), 10.0)
                $ckP.StartCap = [Drawing.Drawing2D.LineCap]::Round
                $ckP.EndCap = [Drawing.Drawing2D.LineCap]::Round
                $ckP.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
                $g.DrawLines($ckP, @(
                    [Drawing.PointF]::new(44, 71),
                    [Drawing.PointF]::new(62, 89),
                    [Drawing.PointF]::new(96, 51)
                ))
                $ckP.Dispose()
            } else {
                $triB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#084298'))
                $pts = @([Drawing.PointF]::new(56, 44), [Drawing.PointF]::new(56, 94), [Drawing.PointF]::new(96, 69))
                $g.FillPolygon($triB, $pts); $triB.Dispose()
            }
        } elseif ($sp.kind -eq 'cont_locked') {
            $face = [Drawing.Drawing2D.LinearGradientBrush]::new(
                [Drawing.PointF]::new(10, 10), [Drawing.PointF]::new(10, 126),
                [Drawing.ColorTranslator]::FromHtml('#DAE3EE'), [Drawing.ColorTranslator]::FromHtml('#C3D0E0')
            )
            $g.FillEllipse($face, 10, 10, 116, 116); $face.Dispose()
            $ringP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($sp.ring), 3.0)
            $g.DrawEllipse($ringP, 10, 10, 116, 116); $ringP.Dispose()
            $triB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#8496AA'))
            $pts = @([Drawing.PointF]::new(55, 43), [Drawing.PointF]::new(55, 93), [Drawing.PointF]::new(95, 68))
            $g.FillPolygon($triB, $pts); $triB.Dispose()
        } else {
            # Raised 3D clinical medallion matching Play/Done style
            $sh = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(88, 16, 33, 58))
            $g.FillEllipse($sh, 10, 13, 118, 118); $sh.Dispose()
            $bevel = [Drawing.Drawing2D.LinearGradientBrush]::new(
                [Drawing.PointF]::new(9, 8), [Drawing.PointF]::new(9, 126),
                [Drawing.ColorTranslator]::FromHtml('#F7FAFE'), [Drawing.ColorTranslator]::FromHtml('#B8C8DC')
            )
            $g.FillEllipse($bevel, 9, 8, 118, 118); $bevel.Dispose()
            $inner = [Drawing.Drawing2D.LinearGradientBrush]::new(
                [Drawing.PointF]::new(16, 15), [Drawing.PointF]::new(16, 119),
                [Drawing.ColorTranslator]::FromHtml('#FAFBFD'), [Drawing.ColorTranslator]::FromHtml('#E4EDF7')
            )
            $g.FillEllipse($inner, 16, 15, 104, 104); $inner.Dispose()
            $ringP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($sp.ring), 3.2)
            $g.DrawEllipse($ringP, 9, 8, 118, 118); $ringP.Dispose()
            $hi = [Drawing.Pen]::new([Drawing.Color]::FromArgb(220, 255, 255, 255), 2.2)
            $g.DrawArc($hi, 12, 11, 112, 112, 195, 150); $hi.Dispose()

            if ($sp.kind -eq 'done_up') {
                $ckP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#0B5ED7'), 10.0)
                $ckP.StartCap = [Drawing.Drawing2D.LineCap]::Round
                $ckP.EndCap = [Drawing.Drawing2D.LineCap]::Round
                $ckP.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
                $g.DrawLines($ckP, @(
                    [Drawing.PointF]::new(42, 69),
                    [Drawing.PointF]::new(60, 87),
                    [Drawing.PointF]::new(94, 49)
                ))
                $ckP.Dispose()
            } elseif ($sp.kind -eq 'cont_up') {
                # Same triangle Play shape as Start button, rendered in vivid medical blue
                $triB = [Drawing.Drawing2D.LinearGradientBrush]::new(
                    [Drawing.PointF]::new(54, 42), [Drawing.PointF]::new(54, 94),
                    [Drawing.ColorTranslator]::FromHtml('#2A85FF'), [Drawing.ColorTranslator]::FromHtml('#0B5ED7')
                )
                $pts = @([Drawing.PointF]::new(54, 42), [Drawing.PointF]::new(54, 94), [Drawing.PointF]::new(96, 68))
                $g.FillPolygon($triB, $pts); $triB.Dispose()
                $triP = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#084298'), 2.0)
                $triP.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
                $g.DrawPolygon($triP, $pts); $triP.Dispose()
            }
        }

        $small = [Drawing.Bitmap]::new(112, 112)
        $sg = [Drawing.Graphics]::FromImage($small)
        $sg.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $sg.DrawImage($bmp, 0, 0, 112, 112)
        $small.Save((Join-Path $iconsDir $sp.file), [Drawing.Imaging.ImageFormat]::Png)
        $sg.Dispose(); $small.Dispose(); $g.Dispose(); $bmp.Dispose()
    }
}

function Render-SaveButtonSprites {
    $iconsDir = Join-Path $assetsDir 'icons'
    New-Item -ItemType Directory -Path $iconsDir -Force | Out-Null

    $specs = @(
        @{ file = 'save_up.png';      c1 = '#306BB8'; c2 = '#194480'; border = '#0E223D'; hi = '#6BA0DB'; shade = '#0F2542'; kind = 'text'; label = 'Save'; fg = '#FFFFFF'; sunken = $false },
        @{ file = 'save_down.png';    c1 = '#15396B'; c2 = '#245594'; border = '#0B1D36'; hi = '#0F2542'; shade = '#5A8CC8'; kind = 'text'; label = 'Save'; fg = '#E6F0FA'; sunken = $true },
        @{ file = 'save_wait.png';    c1 = '#4A6B94'; c2 = '#324E73'; border = '#1D3554'; hi = '#7B9CC4'; shade = '#213854'; kind = 'text'; label = '...';  fg = '#FFFFFF'; sunken = $false },
        @{ file = 'save_ok.png';      c1 = '#24A159'; c2 = '#147A3E'; border = '#0E522A'; hi = '#7CE3A6'; shade = '#0D4D27'; kind = 'ok';   label = '';     fg = '#FFFFFF'; sunken = $false },
        @{ file = 'save_ok_dim.png';  c1 = '#D7F5E3'; c2 = '#B9EACB'; border = '#198754'; hi = '#F2FCF6'; shade = '#66B586'; kind = 'ok';   label = '';     fg = '#146C43'; sunken = $false },
        @{ file = 'save_err.png';     c1 = '#E03E4E'; c2 = '#A81D2B'; border = '#6E111B'; hi = '#FF9AA4'; shade = '#660F18'; kind = 'err';  label = '';     fg = '#FFFFFF'; sunken = $false },
        @{ file = 'save_err_dim.png'; c1 = '#FADADD'; c2 = '#F3B8BF'; border = '#C92A2A'; hi = '#FFF5F6'; shade = '#D17B84'; kind = 'err';  label = '';     fg = '#A81D2B'; sunken = $false }
    )

    foreach ($sp in $specs) {
        $bmp = [Drawing.Bitmap]::new(64, 44)
        $g = [Drawing.Graphics]::FromImage($bmp)
        $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $g.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit

        # Fill matching Center Pillar backdrop at y=195..239
        $bg = [Drawing.Drawing2D.LinearGradientBrush]::new(
            [Drawing.PointF]::new(0, 0), [Drawing.PointF]::new(0, 44),
            [Drawing.ColorTranslator]::FromHtml('#E7EFF8'), [Drawing.ColorTranslator]::FromHtml('#E4ECF6')
        )
        $g.FillRectangle($bg, 0, 0, 64, 44); $bg.Dispose()

        $bx = 1.0; $by = 1.0; $bw = 60.0; $bh = 39.0
        if (-not $sp.sunken) {
            $shPath = New-RoundedRect ($bx + 1.0) ($by + 2.0) $bw $bh 6.0
            $shBrush = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(88, 16, 33, 58))
            $g.FillPath($shBrush, $shPath)
            $shBrush.Dispose(); $shPath.Dispose()
        } else {
            $by = 2.0
        }

        $face = [Drawing.Drawing2D.LinearGradientBrush]::new(
            [Drawing.PointF]::new($bx, $by), [Drawing.PointF]::new($bx, $by + $bh),
            [Drawing.ColorTranslator]::FromHtml($sp.c1), [Drawing.ColorTranslator]::FromHtml($sp.c2)
        )
        $path = New-RoundedRect $bx $by $bw $bh 5.5
        $g.FillPath($face, $path); $face.Dispose()

        $darkPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($sp.border), 1.3)
        $lightPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($sp.hi), 1.2)
        $shadePen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($sp.shade), 1.2)
        $g.DrawPath($darkPen, $path)
        $g.DrawLine($lightPen, $bx + 2, $by + 1.5, $bx + $bw - 3, $by + 1.5)
        $g.DrawLine($lightPen, $bx + 1.5, $by + 2, $bx + 1.5, $by + $bh - 3)
        $g.DrawLine($shadePen, $bx + 3, $by + $bh - 1.5, $bx + $bw - 3, $by + $bh - 1.5)
        $darkPen.Dispose(); $lightPen.Dispose(); $shadePen.Dispose(); $path.Dispose()

        if ($sp.kind -eq 'text') {
            $font = [Drawing.Font]::new('Segoe UI', 14, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
            $txtB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($sp.fg))
            $sf = [Drawing.StringFormat]::new()
            $sf.Alignment = [Drawing.StringAlignment]::Center
            $sf.LineAlignment = [Drawing.StringAlignment]::Center
            $g.DrawString($sp.label, $font, $txtB, [Drawing.RectangleF]::new($bx, $by, $bw, $bh), $sf)
            $font.Dispose(); $txtB.Dispose(); $sf.Dispose()
        } elseif ($sp.kind -eq 'ok') {
            $pen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($sp.fg), 4.2)
            $pen.StartCap = [Drawing.Drawing2D.LineCap]::Round
            $pen.EndCap = [Drawing.Drawing2D.LineCap]::Round
            $pen.LineJoin = [Drawing.Drawing2D.LineJoin]::Round
            $g.DrawLines($pen, @(
                [Drawing.PointF]::new(20, 22),
                [Drawing.PointF]::new(28, 30),
                [Drawing.PointF]::new(44, 13)
            ))
            $pen.Dispose()
        } elseif ($sp.kind -eq 'err') {
            $pen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml($sp.fg), 4.2)
            $pen.StartCap = [Drawing.Drawing2D.LineCap]::Round
            $pen.EndCap = [Drawing.Drawing2D.LineCap]::Round
            $g.DrawLine($pen, 22, 12, 42, 30)
            $g.DrawLine($pen, 42, 12, 22, 30)
            $pen.Dispose()
        }

        $bmp.Save((Join-Path $iconsDir $sp.file), [Drawing.Imaging.ImageFormat]::Png)
        $g.Dispose(); $bmp.Dispose()
    }
}

function Lerp-Color([string]$hexA, [string]$hexB, [double]$t) {
    $t = [Math]::Max(0.0, [Math]::Min(1.0, $t))
    $a = [Drawing.ColorTranslator]::FromHtml($hexA)
    $b = [Drawing.ColorTranslator]::FromHtml($hexB)
    $r = [int][Math]::Round($a.R + ($b.R - $a.R) * $t)
    $g = [int][Math]::Round($a.G + ($b.G - $a.G) * $t)
    $bl = [int][Math]::Round($a.B + ($b.B - $a.B) * $t)
    return [Drawing.Color]::FromArgb(255, $r, $g, $bl)
}

function Save-UiSprite([int]$w, [int]$h, [single]$hostTopY, [single]$hostH, [single]$sprY, [string]$topHex, [string]$botHex, [string]$fileName, [scriptblock]$drawBlock) {
    $iconsDir = Join-Path $assetsDir 'icons'
    New-Item -ItemType Directory -Path $iconsDir -Force | Out-Null
    $bmp = [Drawing.Bitmap]::new($w, $h)
    $g = [Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $c0 = Lerp-Color $topHex $botHex (($sprY - $hostTopY) / $hostH)
    $c1 = Lerp-Color $topHex $botHex (($sprY + $h - $hostTopY) / $hostH)
    $bg = [Drawing.Drawing2D.LinearGradientBrush]::new(
        [Drawing.PointF]::new(0, 0), [Drawing.PointF]::new(0, $h), $c0, $c1
    )
    $g.FillRectangle($bg, 0, 0, $w, $h); $bg.Dispose()
    & $drawBlock $g
    $bmp.Save((Join-Path $iconsDir $fileName), [Drawing.Imaging.ImageFormat]::Png)
    $g.Dispose(); $bmp.Dispose()
}

function Render-UiSyncSprites {
    # 1. Brightness & Volume Slider Sprites (av_bar_0..10, 340x36, centered in 84px card)
    for ($step = 0; $step -le 10; $step++) {
        $stVal = $step
        Save-UiSprite 340 36 150 84 185 '#EEF4FB' '#D7E2EF' "av_bar_${stVal}.png" {
            param($g)
            $tx = 14.0; $ty = 11.0; $tw = 312.0; $th = 14.0
            $cx = 17.0 + $stVal * 30.6
            $trackPath = New-RoundedRect $tx $ty $tw $th 7.0
            $trFill = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#C8D6E8'))
            $g.FillPath($trFill, $trackPath); $trFill.Dispose()
            if ($stVal -gt 0) {
                $fillW = [Math]::Max(8.0, $cx - $tx)
                $fPath = New-RoundedRect ($tx + 0.5) ($ty + 0.5) $fillW ($th - 1.0) 6.5
                $fBrush = [Drawing.Drawing2D.LinearGradientBrush]::new(
                    [Drawing.PointF]::new($tx, $ty), [Drawing.PointF]::new($tx + $fillW, $ty),
                    [Drawing.ColorTranslator]::FromHtml('#2A85FF'), [Drawing.ColorTranslator]::FromHtml('#0B5ED7')
                )
                $g.FillPath($fBrush, $fPath); $fBrush.Dispose(); $fPath.Dispose()
            }
            $trPen = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#48648B'), 1.3)
            $g.DrawPath($trPen, $trackPath); $trPen.Dispose(); $trackPath.Dispose()

            # 3D metallic circular thumb (28x28)
            $r = 14.0; $kx = $cx - $r; $ky = 18.0 - $r
            $sh = [Drawing.SolidBrush]::new([Drawing.Color]::FromArgb(85, 16, 33, 58))
            $g.FillEllipse($sh, $kx + 1.0, $ky + 2.0, 28.0, 28.0); $sh.Dispose()
            $bevel = [Drawing.Drawing2D.LinearGradientBrush]::new(
                [Drawing.PointF]::new($kx, $ky), [Drawing.PointF]::new($kx, $ky + 28.0),
                [Drawing.ColorTranslator]::FromHtml('#FFFFFF'), [Drawing.ColorTranslator]::FromHtml('#AEBED3')
            )
            $g.FillEllipse($bevel, $kx, $ky, 28.0, 28.0); $bevel.Dispose()
            $kp = [Drawing.Pen]::new([Drawing.ColorTranslator]::FromHtml('#2A4A75'), 1.5)
            $g.DrawEllipse($kp, $kx, $ky, 28.0, 28.0); $kp.Dispose()
            $dotHex = if ($stVal -gt 0) { '#0B5ED7' } else { '#7C92AD' }
            $dotB = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml($dotHex))
            $g.FillEllipse($dotB, $cx - 4.0, 14.0, 8.0, 8.0); $dotB.Dispose()
        }
    }

    # 2. Mute / Muted button sprites (66x42 on Volume card)
    Save-UiSprite 66 42 242 84 274 '#EEF4FB' '#D7E2EF' 'av_mute_off.png' {
        param($g) Draw-MedButton $g 0 0 64 39 'Mute' 'center' $false ''
    }
    Save-UiSprite 66 42 242 84 274 '#EEF4FB' '#D7E2EF' 'av_mute_on.png' {
        param($g) Draw-MedButton $g 0 0 64 39 'Muted' 'center' $true 'red'
    }

    # 3. Data Logs filter tab sprites (workspace gradient y=44..430)
    foreach ($tab in @(
        @('dl_all',  82,  'All'),
        @('dl_done', 114, 'Completed'),
        @('dl_stop', 100, 'Stopped')
    )) {
        $base = $tab[0]; $tw = $tab[1]; $lbl = $tab[2]
        Save-UiSprite $tw 30 44 386 106 '#9EB0C6' '#8D9FB6' "${base}_off.png" {
            param($g) Draw-MedButton $g 0 0 ($tw - 2) 27 $lbl 'center' $false ''
        }
        Save-UiSprite $tw 30 44 386 106 '#9EB0C6' '#8D9FB6' "${base}_on.png" {
            param($g) Draw-MedButton $g 0 0 ($tw - 2) 27 $lbl 'center' $true ''
        }
    }

    # 4. Service Outputs toggle sprites (18 sprites)
    foreach ($p in @(
        @('svc_p1', 184, 'P1'), @('svc_p2', 184, 'P2'), @('svc_p3', 184, 'P3'),
        @('svc_p4', 248, 'P4'), @('svc_p5', 248, 'P5')
    )) {
        $bn = $p[0]; $py = $p[1]; $lbl = $p[2]
        Save-UiSprite 106 52 146 270 $py '#EEF4FB' '#D7E2EF' "${bn}_off.png" {
            param($g) Draw-MedButton $g 0 0 104 49 "${lbl}: OFF" 'center' $false ''
        }
        Save-UiSprite 106 52 146 270 $py '#EEF4FB' '#D7E2EF' "${bn}_on.png" {
            param($g) Draw-MedButton $g 0 0 104 49 "${lbl}: ON" 'center' $true 'green'
        }
    }
    foreach ($io in @(
        @('svc_fan',  340, 'Fan P1.29',   'green'),
        @('svc_drn',  340, 'Drain P1.10', 'green'),
        @('svc_ledg', 378, 'Run LED',     'green'),
        @('svc_ledr', 378, 'Fault LED',   'red')
    )) {
        $bn = $io[0]; $iy = $io[1]; $lbl = $io[2]; $tn = $io[3]
        Save-UiSprite 168 32 312 104 $iy '#EEF4FB' '#D7E2EF' "${bn}_off.png" {
            param($g) Draw-MedButton $g 0 0 166 29 "${lbl}: OFF" 'center' $false ''
        }
        Save-UiSprite 168 32 312 104 $iy '#EEF4FB' '#D7E2EF' "${bn}_on.png" {
            param($g) Draw-MedButton $g 0 0 166 29 "${lbl}: ON" 'center' $true $tn
        }
    }

    # 5. Service Heater preset sprites (12 sprites)
    foreach ($hp in @(
        @('svc_h_off',  53, 'OFF'),
        @('svc_h_25',   53, '25%'),
        @('svc_h_50',   53, '50%'),
        @('svc_h_75',   53, '75%'),
        @('svc_h_100',  53, '100%'),
        @('svc_h_dual', 55, 'Dual')
    )) {
        $bn = $hp[0]; $hw = $hp[1]; $lbl = $hp[2]
        Save-UiSprite $hw 36 146 158 204 '#EEF4FB' '#D7E2EF' "${bn}_off.png" {
            param($g) Draw-MedButton $g 0 0 ($hw - 2) 33 $lbl 'center' $false ''
        }
        Save-UiSprite $hw 36 146 158 204 '#EEF4FB' '#D7E2EF' "${bn}_on.png" {
            param($g) Draw-MedButton $g 0 0 ($hw - 2) 33 $lbl 'center' $true ''
        }
    }

    # 6. Service P2.5 Arm / Disarm sprites (4 sprites)
    foreach ($a in @(@('svc_arm', 'Arm'), @('svc_dis', 'Disarm'))) {
        $bn = $a[0]; $lbl = $a[1]
        Save-UiSprite 84 38 284 132 364 '#EEF4FB' '#D7E2EF' "${bn}_off.png" {
            param($g) Draw-MedButton $g 0 0 82 35 $lbl 'center' $false ''
        }
        Save-UiSprite 84 38 284 132 364 '#EEF4FB' '#D7E2EF' "${bn}_on.png" {
            param($g) Draw-MedButton $g 0 0 82 35 $lbl 'center' $true ''
        }
    }

    # 7. Home Center Pillar STOP ALL / WAKE UP sprites (136x38)
    Save-UiSprite 136 38 58 358 372 '#EEF4FA' '#DCE6F2' 'home_stop_all.png' {
        param($g) Draw-MedButton $g 0 0 134 35 'STOP ALL' 'center' $true 'red'
    }
    Save-UiSprite 136 38 58 358 372 '#EEF4FA' '#DCE6F2' 'home_wake.png' {
        param($g) Draw-MedButton $g 0 0 134 35 'WAKE UP' 'center' $true 'green'
    }
}

Render-HeaderIcons
Render-ZonePlaySprites
Render-SaveButtonSprites
Render-CheckSprites
Render-UiSyncSprites
Render-Home $false 'home.png'
Render-Menu $false 'menu.png'
Render-Network $false 'network.png'
Render-Datetime $false 'datetime.png'
Render-CalOper $false 'cal_oper.png'
Render-CalSens $false 'cal_sens.png'
Render-CalPid $false 'cal_pid.png'
Render-CalEdit $false 'cal_edit.png'
Render-RtcEditor 'Edit Time' @('Hour', 'Minute', 'Second') @('16', '30', '45') $false 'rtc_time.png'
Render-RtcEditor 'Edit Date' @('Year', 'Month', 'Day') @('2026', '11', '23') $false 'rtc_date.png'
Render-RtcKey $false 'rtc_key.png'
Render-Info $false 'info.png'
Render-History $false 'history.png'
Render-SvcOut $false 'svc_out.png'
Render-SvcSens $false 'svc_sens.png'
Render-SvcBus $false 'svc_bus.png'
Render-Welcome $false 'welcome.png'
Render-Startup $false 'startup.png'
Render-Disinfect $false 'disinfect.png'
Render-BasicAv $false 'basic_av.png'
Render-ErrLog $false 'err_log.png'
Render-Sleep $false 'standby.png'
if ($WithPreviews) {
    Render-Home $true 'home-preview.png'
    Render-Menu $true 'menu-preview.png'
    Render-Network $true 'network-preview.png'
    Render-Datetime $true 'datetime-preview.png'
    Render-CalOper $true 'cal_oper-preview.png'
    Render-CalSens $true 'cal_sens-preview.png'
    Render-CalPid $true 'cal_pid-preview.png'
    Render-CalEdit $true 'cal_edit-preview.png'
    Render-RtcEditor 'Edit Time' @('Hour', 'Minute', 'Second') @('16', '30', '45') $true 'rtc_time-preview.png'
    Render-RtcEditor 'Edit Date' @('Year', 'Month', 'Day') @('2026', '11', '23') $true 'rtc_date-preview.png'
    Render-RtcKey $true 'rtc_key-preview.png'
    Render-Info $true 'info-preview.png'
    Render-History $true 'history-preview.png'
    Render-SvcOut $true 'svc_out-preview.png'
    Render-SvcSens $true 'svc_sens-preview.png'
    Render-SvcBus $true 'svc_bus-preview.png'
    Render-Welcome $true 'welcome-preview.png'
    Render-Startup $true 'startup-preview.png'
    Render-Disinfect $true 'disinfect-preview.png'
    Render-BasicAv $true 'basic_av-preview.png'
    Render-ErrLog $true 'err_log-preview.png'
    Render-Sleep $true 'standby-preview.png'
    Write-Output 'Rendered 22 production PNGs + 22 previews + 98 sprites.'
} else {
    Write-Output 'Rendered 22 production PNGs + 98 sprites.'
}
