param(
  [string]$WebIcon = "C:\Users\janak\OneDrive\Documents\Cline\poster\src\app\icon.png",
  [string]$OutDir = "C:\Users\janak\OneDrive\Documents\Cline\poster-mobile\assets"
)
Add-Type -AssemblyName System.Drawing

$hq = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$src = New-Object System.Drawing.Bitmap($WebIcon)
$srcW = $src.Width; $srcH = $src.Height

# Sample: dark background color (left-middle, inside the circle) and brand yellow (wordmark)
$darkSample = $src.GetPixel([int]($srcW * 0.05), [int]($srcH * 0.50))
if ($darkSample.A -lt 200) { $darkSample = $src.GetPixel([int]($srcW * 0.5), [int]($srcH * 0.93)) }
$yellowSample = $src.GetPixel([int]($srcW * 0.30), [int]($srcH * 0.63))
"dark bg: A=$($darkSample.A) R=$($darkSample.R) G=$($darkSample.G) B=$($darkSample.B)"
"yellow:  A=$($yellowSample.A) R=$($yellowSample.R) G=$($yellowSample.G) B=$($yellowSample.B)"

$darkHex = "#{0:X2}{1:X2}{2:X2}" -f $darkSample.R, $darkSample.G, $darkSample.B
$yellowHex = "#{0:X2}{1:X2}{2:X2}" -f $yellowSample.R, $yellowSample.G, $yellowSample.B
$darkHex | Set-Content (Join-Path $OutDir ".brand-colors.txt") -NoNewline

function New-Canvas([int]$w, [int]$h) {
  $b = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.InterpolationMode = $hq
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  return @($b, $g)
}
function Save-Png($bmp, $g, $name) {
  $g.Dispose()
  $bmp.Save((Join-Path $OutDir $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  "wrote $name"
}

# 1. app icon (full-bleed, 1024)
$c = New-Canvas 1024 1024; $g = $c[1]
$g.DrawImage($src, (New-Object System.Drawing.Rectangle(0,0,1024,1024)), (New-Object System.Drawing.Rectangle(0,0,$srcW,$srcH)), [System.Drawing.GraphicsUnit]::Pixel)
Save-Png $c[0] $g "icon.png"

# 2. adaptive background: solid dark brand color (1024)
$c = New-Canvas 1024 1024; $g = $c[1]
$g.Clear($darkSample)
Save-Png $c[0] $g "android-icon-background.png"

# 3. adaptive foreground: logo centered at 64% (safe zone ~66%), transparent margins
$c = New-Canvas 1024 1024; $g = $c[1]
$size = 640; $off = [int]((1024 - $size) / 2)
$g.DrawImage($src, (New-Object System.Drawing.Rectangle($off,$off,$size,$size)), (New-Object System.Drawing.Rectangle(0,0,$srcW,$srcH)), [System.Drawing.GraphicsUnit]::Pixel)
Save-Png $c[0] $g "android-icon-foreground.png"

# 4. monochrome silhouette at 512 (threshold bright pixels), nearest upscale to 1024
$mono = New-Object System.Drawing.Bitmap($srcW, $srcH, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
for ($y = 0; $y -lt $srcH; $y++) {
  for ($x = 0; $x -lt $srcW; $x++) {
    $p = $src.GetPixel($x, $y)
    if ($p.A -gt 10 -and [Math]::Max($p.R, [Math]::Max($p.G, $p.B)) -ge 110) {
      $mono.SetPixel($x, $y, [System.Drawing.Color]::FromArgb(255, 255, 255, 255))
    }
  }
}
$c = New-Canvas 1024 1024; $g = $c[1]
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
$g.DrawImage($mono, (New-Object System.Drawing.Rectangle(0,0,1024,1024)), (New-Object System.Drawing.Rectangle(0,0,$srcW,$srcH)), [System.Drawing.GraphicsUnit]::Pixel)
Save-Png $c[0] $g "android-icon-monochrome.png"

# 5. notification small icon: white silhouette, 192px (downscale from mono)
$c = New-Canvas 192 192; $g = $c[1]
$g.DrawImage($mono, (New-Object System.Drawing.Rectangle(0,0,192,192)), (New-Object System.Drawing.Rectangle(0,0,$srcW,$srcH)), [System.Drawing.GraphicsUnit]::Pixel)
Save-Png $c[0] $g "notification-icon.png"

# 6. splash image: logo centered at native size on transparent 1024 canvas
$c = New-Canvas 1024 1024; $g = $c[1]
$size = 512; $off = [int]((1024 - $size) / 2)
$g.DrawImage($src, (New-Object System.Drawing.Rectangle($off,$off,$size,$size)), (New-Object System.Drawing.Rectangle(0,0,$srcW,$srcH)), [System.Drawing.GraphicsUnit]::Pixel)
Save-Png $c[0] $g "splash-icon.png"

# 7. favicon 48
$c = New-Canvas 48 48; $g = $c[1]
$g.DrawImage($src, (New-Object System.Drawing.Rectangle(0,0,48,48)), (New-Object System.Drawing.Rectangle(0,0,$srcW,$srcH)), [System.Drawing.GraphicsUnit]::Pixel)
Save-Png $c[0] $g "favicon.png"

$src.Dispose()
"DONE dark=$darkHex yellow=$yellowHex"