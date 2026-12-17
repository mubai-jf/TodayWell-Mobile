Add-Type -AssemblyName System.Drawing

function New-AppIcon {
  param([int]$Size, [string]$Path)
  $bmp = New-Object System.Drawing.Bitmap $Size, $Size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $rect = [System.Drawing.Rectangle]::new(0, 0, $Size, $Size)
  $c1 = [System.Drawing.Color]::FromArgb(255, 111, 195, 154)
  $c2 = [System.Drawing.Color]::FromArgb(255, 79, 166, 124)
  $brush = [System.Drawing.Drawing2D.LinearGradientBrush]::new($rect, $c1, $c2, [single]45)
  $g.FillRectangle($brush, $rect)
  $ringBrush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(110, 255, 255, 255))
  $ringW = [int]($Size * 0.11)
  $ringH = [int]($Size * 0.045)
  $g.FillRectangle($ringBrush, [int]($Size * 0.22), [int]($Size * 0.1), $ringW, $ringH)
  $g.FillRectangle($ringBrush, [int]($Size * 0.67), [int]($Size * 0.1), $ringW, $ringH)
  $font = [System.Drawing.Font]::new('Microsoft YaHei', [single]($Size * 0.5), [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $sf = [System.Drawing.StringFormat]::new()
  $sf.Alignment = [System.Drawing.StringAlignment]::Center
  $sf.LineAlignment = [System.Drawing.StringAlignment]::Center
  $textRect = [System.Drawing.RectangleF]::new(0, [single]($Size * 0.04), [single]$Size, [single]$Size)
  $text = [string][char]0x4ECA
  $g.DrawString($text, $font, [System.Drawing.Brushes]::White, $textRect, $sf)
  $bmp.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
}

New-AppIcon -Size 512 -Path 'E:\TW\TodayWell-Mobile\src\static\icons\icon-512.png'
New-AppIcon -Size 192 -Path 'E:\TW\TodayWell-Mobile\src\static\icons\icon-192.png'
New-AppIcon -Size 180 -Path 'E:\TW\TodayWell-Mobile\src\static\icons\apple-touch-icon.png'
Write-Output 'icons done'
