try {
    $c = New-Object System.Net.Sockets.TcpClient
    $t = $c.ConnectAsync('127.0.0.1', 8000)
    $ok = $t.Wait(1200)
    Write-Host "tcp8000 wait=$ok connected=$($c.Connected)"
    $c.Close()
} catch { Write-Host "tcp8000 err: $($_.Exception.Message)" }
try {
    $c2 = New-Object System.Net.Sockets.TcpClient
    $t2 = $c2.ConnectAsync('127.0.0.1', 59999)
    $ok2 = $t2.Wait(800)
    Write-Host "tcp59999 wait=$ok2 connected=$($c2.Connected)"
    $c2.Close()
} catch { Write-Host "tcp59999 err: $($_.Exception.Message)" }
netstat -ano | Select-String ':8000 ' | Select-Object -First 2 | ForEach-Object { Write-Host ("netstat: " + $_.Line.Trim()) }
