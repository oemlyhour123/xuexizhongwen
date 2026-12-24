#requires -Version 5.1
<#
  Deterministic PWA / Apple touch icon generator for Zhongwen5 Studio.
  Geometry mirrors public/icon.svg (128x128 viewBox):
    - cinnabar card #C83E2B
    - inner rounded hairline frame (x=10 y=10 w=108 h=108 rx=20, 2px @ 35% paper)
    - kaiti U+6587 (wen) centered, paper #FAF8F4
    - upper-right paper badge circle (cx=99 cy=29 r=13) with cinnabar 5

  NOTE: This file is intentionally pure ASCII: Windows PowerShell 5.1 reads BOM-less
  .ps1 files as ANSI, so the CJK glyph is built from its code point via -join.

  Outputs into ../public:
    apple-touch-icon.png   180x180  fully opaque RGB cinnabar square (no alpha -> iOS never renders black corners)
    icon-192.png           192x192  rounded squircle card, transparent corners (purpose: any)
    icon-512.png           512x512  rounded squircle card, transparent corners (purpose: any)
    icon-maskable-512.png  512x512  fully opaque full-bleed; artwork scaled inside center 70% safe zone (>=20% margin)

  Usage:  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/generate-icons.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$publicDir = Join-Path (Split-Path -Parent $PSScriptRoot) 'public'
if (-not (Test-Path -LiteralPath $publicDir)) {
  throw "Public directory not found: $publicDir"
}

# --- Palette (matches public/icon.svg) ---------------------------------------
$cinnabar      = [System.Drawing.Color]::FromArgb(255, 200, 62, 43)   # #C83E2B
$cinnabarClear = [System.Drawing.Color]::FromArgb(0, 200, 62, 43)     # transparent cinnabar (no dark AA fringe)
$paper         = [System.Drawing.Color]::FromArgb(255, 250, 248, 244) # #FAF8F4
$hairline      = [System.Drawing.Color]::FromArgb(89, 250, 248, 244)  # #FAF8F4 @ 35% opacity

# --- Deterministic font resolution -------------------------------------------
$installed = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
foreach ($family in (New-Object System.Drawing.Text.InstalledFontCollection).Families) {
  [void]$installed.Add($family.Name)
}

function Resolve-FontFamily {
  param([string[]]$Candidates, [string]$Fallback)
  foreach ($name in $Candidates) {
    if ($installed.Contains($name)) { return $name }
  }
  return $Fallback
}

$kaiFontName   = Resolve-FontFamily -Candidates @('KaiTi', 'STKaiti', 'Noto Serif SC', 'SimSun') -Fallback 'SimSun'
$badgeFontName = Resolve-FontFamily -Candidates @('Segoe UI') -Fallback 'Arial'

$kaiFamily   = [System.Drawing.FontFamily]::new($kaiFontName)
$badgeFamily = [System.Drawing.FontFamily]::new($badgeFontName)
$kaiStyle    = if ($kaiFamily.IsStyleAvailable([System.Drawing.FontStyle]::Bold)) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
$badgeStyle  = if ($badgeFamily.IsStyleAvailable([System.Drawing.FontStyle]::Bold)) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }

Write-Host "Icon fonts: hanzi=$kaiFontName ($kaiStyle), badge=$badgeFontName ($badgeStyle)"

function New-RoundedRectPath {
  param([float]$X, [float]$Y, [float]$Width, [float]$Height, [float]$Radius)
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $d = $Radius * 2
  $path.AddArc($X, $Y, $d, $d, 180, 90)
  $path.AddArc($X + $Width - $d, $Y, $d, $d, 270, 90)
  $path.AddArc($X + $Width - $d, $Y + $Height - $d, $d, $d, 0, 90)
  $path.AddArc($X, $Y + $Height - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Set-HighQualityGraphics {
  param([System.Drawing.Graphics]$Graphics)
  $Graphics.SmoothingMode      = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $Graphics.InterpolationMode  = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $Graphics.PixelOffsetMode    = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $Graphics.TextRenderingHint  = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $Graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
}

# 文 (U+6587) built from its code point so the script stays encoding-independent.
$wenGlyph = -join [char[]]@(0x6587)

# Draws the frame + wen + 5 badge in the 128x128 SVG viewBox coordinate space.
# Caller configures the Graphics transform (scale / maskable safe-zone inset).
function Add-IconArtwork {
  param([System.Drawing.Graphics]$Graphics, [string]$Glyph)

  # Inner rounded hairline border at 35% paper opacity
  $framePath = New-RoundedRectPath -X 10 -Y 10 -Width 108 -Height 108 -Radius 20
  $framePen  = [System.Drawing.Pen]::new($hairline, 2.0)
  $framePen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $Graphics.DrawPath($framePen, $framePath)
  $framePen.Dispose()
  $framePath.Dispose()

  $centered = [System.Drawing.StringFormat]::new()
  $centered.Alignment     = [System.Drawing.StringAlignment]::Center
  $centered.LineAlignment = [System.Drawing.StringAlignment]::Center

  $paperBrush = [System.Drawing.SolidBrush]::new($paper)
  $sealBrush  = [System.Drawing.SolidBrush]::new($cinnabar)
  $typoFormat = [System.Drawing.StringFormat]::GenericTypographic

  # Wen glyph: center via actual ink bounds so KaiTi's asymmetric em-box never floats high.
  $wenPath = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $wenPath.AddString($Glyph, $kaiFamily, [int]$kaiStyle, [float]76, [System.Drawing.PointF]::new(0, 0), $typoFormat)
  $wenBounds = $wenPath.GetBounds()
  $wenMatrix = [System.Drawing.Drawing2D.Matrix]::new()
  $wenMatrix.Translate(
    [float](64.0 - ($wenBounds.X + $wenBounds.Width / 2.0)),
    [float](65.0 - ($wenBounds.Y + $wenBounds.Height / 2.0))
  )
  $wenPath.Transform($wenMatrix)
  $Graphics.FillPath($paperBrush, $wenPath)
  $wenMatrix.Dispose()
  $wenPath.Dispose()

  # Upper-right badge circle (cx=99 cy=29 r=13) with cinnabar 5 centered by ink bounds.
  $Graphics.FillEllipse($paperBrush, 86, 16, 26, 26)
  $fivePath = [System.Drawing.Drawing2D.GraphicsPath]::new()
  $fivePath.AddString('5', $badgeFamily, [int]$badgeStyle, [float]16, [System.Drawing.PointF]::new(0, 0), $typoFormat)
  $fiveBounds = $fivePath.GetBounds()
  $fiveMatrix = [System.Drawing.Drawing2D.Matrix]::new()
  $fiveMatrix.Translate(
    [float](99.0 - ($fiveBounds.X + $fiveBounds.Width / 2.0)),
    [float](29.0 - ($fiveBounds.Y + $fiveBounds.Height / 2.0))
  )
  $fivePath.Transform($fiveMatrix)
  $Graphics.FillPath($sealBrush, $fivePath)
  $fiveMatrix.Dispose()
  $fivePath.Dispose()

  $sealBrush.Dispose()
  $paperBrush.Dispose()
  $centered.Dispose()
}

function Save-Icon {
  param(
    [string]$FileName,
    [int]$Size,
    [ValidateSet('apple', 'rounded', 'maskable')][string]$Variant
  )
  $path = Join-Path $publicDir $FileName
  $isOpaque = $Variant -ne 'rounded'
  # Opaque variants use 24bpp RGB (no alpha channel at all) so iOS/Android can never
  # composite transparent pixels as black edges.
  $pixelFormat = if ($isOpaque) {
    [System.Drawing.Imaging.PixelFormat]::Format24bppRgb
  } else {
    [System.Drawing.Imaging.PixelFormat]::Format32bppArgb
  }

  $bitmap = [System.Drawing.Bitmap]::new($Size, $Size, $pixelFormat)
  try {
    $g = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
      Set-HighQualityGraphics -Graphics $g
      if ($isOpaque) { $g.Clear($cinnabar) } else { $g.Clear($cinnabarClear) }

      if ($Variant -eq 'rounded') {
        $unit = $Size / 128.0
        $g.ScaleTransform($unit, $unit)
        $card = New-RoundedRectPath -X 0 -Y 0 -Width 128 -Height 128 -Radius 28
        $cardBrush = [System.Drawing.SolidBrush]::new($cinnabar)
        $g.FillPath($cardBrush, $card)
        $cardBrush.Dispose()
        $card.Dispose()
        Add-IconArtwork -Graphics $g -Glyph $wenGlyph
      } elseif ($Variant -eq 'apple') {
        $g.ScaleTransform($Size / 128.0, $Size / 128.0)
        Add-IconArtwork -Graphics $g -Glyph $wenGlyph
      } else {
        # Maskable: artwork (frame + wen + badge) scaled to 70% around the icon center.
        # The frame lands at ~20.5%..79.5% of the icon -> safely inside the 80% maskable
        # safe zone with >=20% margin on every side under any circle/squircle mask.
        $center = $Size / 2.0
        $g.TranslateTransform($center, $center)
        $g.ScaleTransform(($Size / 128.0) * 0.7, ($Size / 128.0) * 0.7)
        $g.TranslateTransform(-64, -64)
        Add-IconArtwork -Graphics $g -Glyph $wenGlyph
      }
    } finally {
      $g.Dispose()
    }
    $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $bitmap.Dispose()
  }

  $bytes = (Get-Item -LiteralPath $path).Length
  Write-Host ("Generated {0} ({1}x{1}, {2} bytes)" -f $FileName, $Size, $bytes)
}

Save-Icon -FileName 'apple-touch-icon.png'   -Size 180 -Variant 'apple'
Save-Icon -FileName 'icon-192.png'           -Size 192 -Variant 'rounded'
Save-Icon -FileName 'icon-512.png'           -Size 512 -Variant 'rounded'
Save-Icon -FileName 'icon-maskable-512.png'  -Size 512 -Variant 'maskable'

$kaiFamily.Dispose()
$badgeFamily.Dispose()
Write-Host 'Done.'
