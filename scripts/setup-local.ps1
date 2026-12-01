param([switch]$StartServiceOnly)
$ErrorActionPreference = 'Stop'
$projectPath = Split-Path -Parent $PSScriptRoot
$serviceName = 'MSSQL$MIXCONTROL'
if ($StartServiceOnly) {
    Start-Service -Name $serviceName -ErrorAction Stop
    exit 0
}
$mutex = New-Object System.Threading.Mutex($false, 'Local\BatchWeight.Setup')
if (-not $mutex.WaitOne(0)) {
    Write-Host 'BatchWeight: запуск уже выполняется в другом окне.'
    exit 1
}
$transcribing = $false
try {
    Set-Location -LiteralPath $projectPath
    $logPath = Join-Path $projectPath 'logs'
    New-Item -ItemType Directory -Path $logPath -Force | Out-Null
    Start-Transcript -Path (Join-Path $logPath 'setup.log') -Append | Out-Null
    $transcribing = $true
    Write-Host 'BatchWeight: подготовка и запуск' -ForegroundColor Cyan
    $node = Get-Command node.exe -ErrorAction Stop
    $npm = Get-Command npm.cmd -ErrorAction Stop
    $version = & $node.Source -p 'process.versions.node'
    if ([version]$version -lt [version]'22.14.0') { throw 'Нужен Node.js 22.14 или новее: https://nodejs.org' }
    # Always repair an interrupted or incomplete installation before building.
    Write-Host '[1/4] Устанавливаю зависимости. Это может занять несколько минут.'
    & $npm.Source ci --no-audit --no-fund --fetch-retries=1 --fetch-timeout=30000
    if ($LASTEXITCODE -ne 0) { throw 'Установка зависимостей не завершилась. Подробный лог в logs\setup.log.' }
    Write-Host '[2/4] Проверяю и собираю приложение.'
    & $npm.Source test
    if ($LASTEXITCODE -ne 0) { throw 'Проверки обнаружили ошибку. Подробности: logs\setup.log.' }
    & $npm.Source run build
    if ($LASTEXITCODE -ne 0) { throw 'Сборка обнаружила ошибку. Подробности: logs\setup.log.' }

    $localService = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
    if ($localService -and $localService.Status -ne 'Running') {
        try { Start-Service -Name $serviceName -ErrorAction Stop }
        catch {
            Write-Host 'Windows запросит разрешение запустить установленный SQL Server. Нажмите «Да».'
            $engine = (Get-Process -Id $PID).Path
            $elevation = Start-Process -FilePath $engine -ArgumentList @(
                '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
                ('"' + $PSCommandPath + '"'), '-StartServiceOnly'
            ) -Verb RunAs -WindowStyle Hidden -PassThru -Wait
            if ($elevation.ExitCode -ne 0) { throw 'Не удалось запустить службу SQL Server.' }
        }
        (Get-Service -Name $serviceName).WaitForStatus('Running', [TimeSpan]::FromSeconds(30))
    }

    $envFile = Join-Path $projectPath '.env'
    if (-not (Test-Path -LiteralPath $envFile)) {
        Write-Host '[3/4] Настраиваю отдельную базу BatchWeight.'
        $sqlcmd = Get-Command sqlcmd.exe -ErrorAction Stop
        $sqlServer = 'tcp:127.0.0.1,14330'
        & $sqlcmd.Source -S $sqlServer -E -C -l 8 -b -Q 'SET NOCOUNT ON; SELECT 1 AS ready;'
        if ($LASTEXITCODE -ne 0) {
            throw 'Нет доступа к SQL Server MIXCONTROL на порту 14330 под вашей учётной записью Windows. Подробности: logs\setup.log.'
        }
        $randomBytes = New-Object byte[] 32
        $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $generator.GetBytes($randomBytes) } finally { $generator.Dispose() }
        $password = 'Bw!' + ([BitConverter]::ToString($randomBytes).Replace('-', ''))
        $login = 'batchweight_local_' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
        $sqlText = @"
SET NOCOUNT ON;
IF DB_ID(N'BatchWeight') IS NULL
    CREATE DATABASE [BatchWeight];
GO
USE [BatchWeight];
IF EXISTS(SELECT 1 FROM sys.tables WHERE is_ms_shipped=0)
   AND OBJECT_ID(N'dbo.batchweight_schema_migrations',N'U') IS NULL
    THROW 51000, 'Database BatchWeight already contains unrelated tables. Setup cancelled.', 1;
IF OBJECT_ID(N'dbo.measurements',N'U') IS NOT NULL
   AND COL_LENGTH(N'dbo.measurements',N'mms') IS NULL
    THROW 51000, 'Existing MixControl database must not be used for BatchWeight.', 1;
GO
USE [master];
BEGIN TRANSACTION;
BEGIN TRY
CREATE LOGIN [$login] WITH PASSWORD=N'$password', CHECK_POLICY=ON;
USE [BatchWeight];
CREATE USER [$login] FOR LOGIN [$login];
ALTER ROLE [db_owner] ADD MEMBER [$login];
COMMIT;
END TRY
BEGIN CATCH
IF @@TRANCOUNT>0 ROLLBACK;
THROW;
END CATCH;
"@
        $sqlFile = Join-Path $env:TEMP ('BatchWeight-' + [Guid]::NewGuid().ToString('N') + '.sql')
        try {
            [IO.File]::WriteAllText($sqlFile, $sqlText, (New-Object Text.UTF8Encoding($true)))
            & $sqlcmd.Source -S $sqlServer -E -C -l 8 -b -r 1 -i $sqlFile
            if ($LASTEXITCODE -ne 0) { throw 'Автоматическая настройка базы не завершилась. Подробности: logs\setup.log.' }
        } finally {
            if (Test-Path -LiteralPath $sqlFile) { Remove-Item -LiteralPath $sqlFile -Force }
        }
        $configuration = @"
SQLSERVER_HOST=127.0.0.1
SQLSERVER_PORT=14330
SQLSERVER_DATABASE=BatchWeight
SQLSERVER_USER=$login
SQLSERVER_PASSWORD=$password
SQLSERVER_TRUST_CERTIFICATE=true
HOST=127.0.0.1
PORT=3010
COOKIE_SECURE=false
TRUST_PROXY=0
"@
        # The generated password is local-only and is never written to the transcript.
        [IO.File]::WriteAllText($envFile, $configuration, (New-Object Text.UTF8Encoding($false)))
        $password = $null
        $configuration = $null
        $sqlText = $null
    } else {
        Write-Host '[3/4] Использую сохранённые настройки подключения.'
    }
    $values = @{}
    foreach ($line in [IO.File]::ReadAllLines($envFile)) {
        if ($line -match '^\s*([A-Z_]+)\s*=(.*)$') { $values[$matches[1]] = $matches[2].Trim().Trim('"').Trim("'") }
    }
    $port = 3010
    if ($values.ContainsKey('PORT')) { $port = [int]$values['PORT'] }
    if ($values.ContainsKey('HOST') -and $values['HOST'] -ne '127.0.0.1') {
        throw 'Локальный запуск ожидает HOST=127.0.0.1 в .env. Настройки сети не изменены.'
    }
    $url = 'http://127.0.0.1:' + $port
    $alreadyRunning = $false
    try {
        $health = Invoke-RestMethod -Uri ($url + '/api/health') -TimeoutSec 2
        $alreadyRunning = $health.application -eq 'BatchWeight'
        if (-not $alreadyRunning) { throw 'PORT_CONFLICT' }
    } catch {
        if ($_.Exception.Message -eq 'PORT_CONFLICT') {
            throw ('Порт ' + $port + ' занят другим приложением. BatchWeight не запущен; настройки других приложений не изменены.')
        }
    }
    if (-not $alreadyRunning) {
        Write-Host '[4/4] Запускаю BatchWeight.'
        $startOptions = @{
            FilePath = $node.Source
            ArgumentList = @(
                ('"' + (Join-Path $projectPath 'node_modules/tsx/dist/cli.mjs') + '"'),
                ('"' + (Join-Path $projectPath 'server/index.ts') + '"')
            )
            WorkingDirectory = $projectPath
            WindowStyle = 'Hidden'
            PassThru = $true
            RedirectStandardOutput = (Join-Path $logPath 'server.log')
            RedirectStandardError = (Join-Path $logPath 'server-error.log')
        }
        $process = Start-Process @startOptions
        $ready = $false
        for ($attempt = 0; $attempt -lt 100; $attempt++) {
            if ($process.HasExited) { break }
            try {
                $health = Invoke-RestMethod -Uri ($url + '/api/health') -TimeoutSec 1
                if ($health.application -eq 'BatchWeight') { $ready = $true; break }
            } catch {}
            Start-Sleep -Milliseconds 300
        }
        if (-not $ready) {
            if (Test-Path -LiteralPath (Join-Path $logPath 'server-error.log')) {
                Get-Content -LiteralPath (Join-Path $logPath 'server-error.log') -Tail 20
            }
            throw 'Сервер не запустился. Подробности: logs\server-error.log.'
        }
        [IO.File]::WriteAllText((Join-Path $logPath 'server.pid'), [string]$process.Id)
    }
    Write-Host ('Готово: ' + $url) -ForegroundColor Green
    Write-Host 'При первом запуске создайте свою учётную запись в открывшемся окне.'
    Start-Process $url
    exit 0
} catch {
    Write-Host ''
    Write-Host ('Не удалось завершить запуск: ' + $_.Exception.Message) -ForegroundColor Red
    Write-Host 'Сообщите в ChatGPT: «Посмотри logs\setup.log и исправь запуск».'
    exit 1
} finally {
    if ($transcribing) { Stop-Transcript | Out-Null }
    try { $mutex.ReleaseMutex() } catch {}
    $mutex.Dispose()
}

