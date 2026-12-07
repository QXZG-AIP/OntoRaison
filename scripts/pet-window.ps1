param([string]$FrameDir, [int]$OwnerPid, [string]$SettingsDir)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationFramework
$owner = Get-Process -Id $OwnerPid
$window = New-Object Windows.Window
$window.Title = 'Raison'
$window.WindowStyle = 'None'
$window.ResizeMode = 'NoResize'
$window.AllowsTransparency = $true
$window.Background = [Windows.Media.Brushes]::Transparent
$window.Topmost = $true
$window.ShowInTaskbar = $false
$window.ShowActivated = $false
$sizes = [ordered]@{ '大' = 1.0; '中' = 0.75; '小' = 0.5 }
$position = Join-Path $SettingsDir 'position-win.json'
$point = $null
if (Test-Path -LiteralPath $position) {
    try { $point = Get-Content -Raw -LiteralPath $position | ConvertFrom-Json } catch {}
}
function Set-FaceSize([string]$name) {
    $script:sizeName = $name
    $window.Width = 216 * $sizes[$name]
    $window.Height = 136 * $sizes[$name]
}
if ($point.size -and $sizes.Contains([string]$point.size)) {
    Set-FaceSize $point.size
} else {
    Set-FaceSize '大'
}
$window.WindowStartupLocation = 'Manual'
$area = [Windows.SystemParameters]::WorkArea
$window.Left = $area.Right - $window.Width - 30
$window.Top = $area.Bottom - $window.Height - 25
if ($null -ne $point.x -and $null -ne $point.y) {
    try {
        $x = [double]$point.x
        $y = [double]$point.y
        if ($x -ge [Windows.SystemParameters]::VirtualScreenLeft -and $y -ge [Windows.SystemParameters]::VirtualScreenTop -and
            $x + 100 -lt [Windows.SystemParameters]::VirtualScreenLeft + [Windows.SystemParameters]::VirtualScreenWidth -and
            $y + 60 -lt [Windows.SystemParameters]::VirtualScreenTop + [Windows.SystemParameters]::VirtualScreenHeight) {
            $window.Left = $x
            $window.Top = $y
        }
    } catch {}
}
$image = New-Object Windows.Controls.Image
$veil = New-Object Windows.Controls.Image
$veil.IsHitTestVisible = $false
$veil.Opacity = 0
$layers = New-Object Windows.Controls.Grid
[void]$layers.Children.Add($image)
[void]$layers.Children.Add($veil)
$window.Content = $layers
function Save-Placement {
    @{x=$window.Left; y=$window.Top; size=$script:sizeName} | ConvertTo-Json | Set-Content -LiteralPath $position -Encoding UTF8
}
$image.Add_MouseLeftButtonDown({
    $window.DragMove()
    Save-Placement
})
$menu = New-Object Windows.Controls.ContextMenu
$sizeMenu = New-Object Windows.Controls.MenuItem
$sizeMenu.Header = '尺寸'
foreach ($name in $sizes.Keys) {
    $option = New-Object Windows.Controls.MenuItem
    $option.Header = $name
    $option.IsCheckable = $true
    $option.IsChecked = $name -eq $script:sizeName
    $option.Add_Click({
        param($sender, $eventArgs)
        $centerX = $window.Left + $window.Width / 2
        $centerY = $window.Top + $window.Height / 2
        Set-FaceSize $sender.Header
        $window.Left = $centerX - $window.Width / 2
        $window.Top = $centerY - $window.Height / 2
        foreach ($choice in $sizeMenu.Items) { $choice.IsChecked = $choice.Header -eq $script:sizeName }
        Save-Placement
    })
    [void]$sizeMenu.Items.Add($option)
}
[void]$menu.Items.Add($sizeMenu)
[void]$menu.Items.Add((New-Object Windows.Controls.Separator))
$hide = New-Object Windows.Controls.MenuItem
$hide.Header = '关闭 Raison'
$hide.Add_Click({ [Console]::WriteLine('dismiss'); $window.Close() })
[void]$menu.Items.Add($hide)
$image.ContextMenu = $menu

function Read-Bitmap([string]$file) {
    $stream = [IO.MemoryStream]::new([IO.File]::ReadAllBytes($file))
    try {
        $bitmap = [Windows.Media.Imaging.BitmapImage]::new()
        $bitmap.BeginInit()
        $bitmap.CacheOption = 'OnLoad'
        $bitmap.StreamSource = $stream
        $bitmap.EndInit()
        $bitmap.Freeze()
        return $bitmap
    } finally { $stream.Dispose() }
}
$blink = Read-Bitmap (Join-Path $FrameDir 'blink.png')
$veil.Source = Read-Bitmap (Join-Path $FrameDir 'glass.png')
$clock = [Diagnostics.Stopwatch]::StartNew()
$stateFile = Join-Path $FrameDir 'state.json'
$timer = New-Object Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromMilliseconds(120)
$script:transition = $null
$script:stamp = 0
function Complete-Frame($frame) {
    $image.Source = $script:normal
    $veil.Opacity = 0
    $script:transition = $null
    $timer.Interval = [TimeSpan]::FromMilliseconds(120)
    if ($window.IsVisible) { [Console]::WriteLine('shown ' + $frame.revision) }
}
$timer.Add_Tick({
    if ($null -ne $script:transition) {
        $frame = $script:transition
        $elapsed = $clock.Elapsed.TotalMilliseconds - $script:started
        if ($elapsed -ge $script:outMs + $frame.fadeInMs -or ![Windows.SystemParameters]::ClientAreaAnimation) {
            Complete-Frame $frame
            return
        }
        if ($elapsed -lt $script:outMs) {
            $t = $elapsed / $script:outMs
        } else {
            $image.Source = $script:normal
            $t = 1 - ($elapsed - $script:outMs) / $frame.fadeInMs
        }
        $veil.Opacity = $t * $t * (3 - 2 * $t)
        return
    }
    if ($owner.HasExited) { $window.Close(); return }
    if (![IO.File]::Exists($stateFile)) { return }
    $stamp = [IO.File]::GetLastWriteTimeUtc($stateFile).Ticks
    if ($stamp -ne $script:stamp) {
        $frame = [IO.File]::ReadAllText($stateFile) | ConvertFrom-Json
        $script:normal = Read-Bitmap (Join-Path $FrameDir $frame.image)
        $script:idle = $frame.idle
        $script:stamp = $stamp
        $script:outMs = $frame.fadeOutMs
        if (!$window.IsVisible) {
            $script:outMs = 0
            $image.Source = $script:normal
            $veil.Opacity = 1
            $window.Show()
        }
        if ([Windows.SystemParameters]::ClientAreaAnimation) {
            $script:started = $clock.Elapsed.TotalMilliseconds
            $script:transition = $frame
            $timer.Interval = [TimeSpan]::FromMilliseconds(16)
        } else { Complete-Frame $frame }
        return
    }
    $closed = $script:idle -and [Windows.SystemParameters]::ClientAreaAnimation -and ($clock.ElapsedMilliseconds % 7400 -ge 7240)
    if ($closed) { $image.Source = $blink } else { $image.Source = $script:normal }
})
$window.Add_Closed({ $timer.Stop(); [Windows.Threading.Dispatcher]::ExitAllFrames() })
$timer.Start()
[Windows.Threading.Dispatcher]::Run()
