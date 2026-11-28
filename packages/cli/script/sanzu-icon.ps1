param(
  [string]$Out = "sanzu.ico"
)

Add-Type -AssemblyName System.Drawing

# Sanzu mark: nested square outline (the "o" glyph) on a pink field.
# Geometry mirrors the vector mark: outer square 0..512, inner negative 128..384 holds a 192..320 core.
function New-MarkBitmap([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)

  $pink = [System.Drawing.Color]::FromArgb(255, 255, 46, 136)
  $pinkDeep = [System.Drawing.Color]::FromArgb(255, 214, 20, 108)
  $white = [System.Drawing.Color]::White

  $radius = [Math]::Max(2, [int]($size * 0.18))
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = $radius
  $d = $r * 2
  $w = $size - 1
  $path.AddArc(0, 0, $d, $d, 180, 90)
  $path.AddArc($w - $d, 0, $d, $d, 270, 90)
  $path.AddArc($w - $d, $w - $d, $d, $d, 0, 90)
  $path.AddArc(0, $w - $d, $d, $d, 90, 90)
  $path.CloseFigure()

  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Point(0, 0)),
    (New-Object System.Drawing.Point($size, $size)),
    $pink,
    $pinkDeep
  )
  $g.FillPath($brush, $path)

  # Outer plate.
  $unit = $size / 16.0
  $outer = New-Object System.Drawing.RectangleF($unit * 3, $unit * 2, $unit * 10, $unit * 12)
  $outerBrush = New-Object System.Drawing.SolidBrush($white)
  $g.FillRectangle($outerBrush, $outer)

  # Inner cutout, punched back to the gradient field.
  $inner = New-Object System.Drawing.RectangleF($unit * 5, $unit * 4, $unit * 6, $unit * 8)
  $g.FillRectangle($brush, $inner)

  # Core plate.
  $core = New-Object System.Drawing.RectangleF($unit * 7, $unit * 6.5, $unit * 2, $unit * 3)
  $g.FillRectangle($outerBrush, $core)

  $brush.Dispose()
  $outerBrush.Dispose()
  $path.Dispose()
  $g.Dispose()
  return $bmp
}

$sizes = @(256, 128, 96, 64, 48, 32, 24, 16)
$pngs = @()
foreach ($s in $sizes) {
  $bmp = New-MarkBitmap $s
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $pngs += , @{ Size = $s; Bytes = $ms.ToArray() }
  $ms.Dispose()
  $bmp.Dispose()
}

# ICO container: ICONDIR + ICONDIRENTRY per image + PNG payloads.
$out = [System.IO.File]::Create($Out)
$bw = New-Object System.IO.BinaryWriter($out)

$bw.Write([UInt16]0)              # reserved
$bw.Write([UInt16]1)              # type: icon
$bw.Write([UInt16]$pngs.Count)    # image count

$offset = 6 + (16 * $pngs.Count)
foreach ($png in $pngs) {
  $dim = if ($png.Size -ge 256) { 0 } else { $png.Size }
  $bw.Write([Byte]$dim)           # width
  $bw.Write([Byte]$dim)           # height
  $bw.Write([Byte]0)              # palette count
  $bw.Write([Byte]0)              # reserved
  $bw.Write([UInt16]1)            # color planes
  $bw.Write([UInt16]32)           # bits per pixel
  $bw.Write([UInt32]$png.Bytes.Length)
  $bw.Write([UInt32]$offset)
  $offset += $png.Bytes.Length
}
foreach ($png in $pngs) { $bw.Write($png.Bytes) }

$bw.Flush()
$bw.Dispose()
$out.Dispose()

# Standalone PNG for the in-app favicon and splash.
$big = New-MarkBitmap 512
$big.Save([System.IO.Path]::ChangeExtension($Out, ".png"), [System.Drawing.Imaging.ImageFormat]::Png)
$big.Dispose()

Write-Output "wrote $Out ($((Get-Item $Out).Length) bytes)"
