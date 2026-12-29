# 내 PC를 마피아 게임 서버로 실행 (같은 와이파이의 폰에서 접속)
# 폴더 구조:  아무폴더\server (이 파일)  +  아무폴더\client
# 실행은 start.bat 더블클릭
param([switch]$SkipFirewall)

$srv = $PSScriptRoot
$cli = [IO.Path]::GetFullPath((Join-Path $srv '..\client'))

function Show-ErrorAndExit([string[]]$lines) {
    $lines | ForEach-Object { Write-Host "  $_" -ForegroundColor Yellow }
    exit 1
}

# 1) Node.js 확인
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Show-ErrorAndExit '[오류] Node.js가 설치되어 있지 않습니다.', 'https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행하세요.'
}

# 2) 이미 실행 중인지 확인
if (Get-NetTCPConnection -LocalPort 4000, 5173 -State Listen -ErrorAction SilentlyContinue) {
    Show-ErrorAndExit '[안내] 이미 게임 서버가 실행 중입니다. (4000 또는 5173 포트 사용 중)', '열려 있는 서버/클라이언트 창을 모두 닫고 다시 실행하세요.'
}

# 3) client 폴더 확인 (없으면 git 으로 내려받기)
if (-not (Test-Path (Join-Path $cli 'package.json'))) {
    if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
        Show-ErrorAndExit "[오류] client 폴더가 없습니다: $cli", 'https://github.com/elimmafia/client 를 내려받아 server 폴더 옆에 client 라는 이름으로 두세요.'
    }
    Write-Host '  client 내려받는 중...'
    & git clone https://github.com/elimmafia/client.git $cli
    if ($LASTEXITCODE -ne 0) { Show-ErrorAndExit '[오류] client 내려받기에 실패했습니다. 인터넷 연결을 확인하세요.' }
}

# 4) 패키지 설치 (처음 한 번만)
foreach ($dir in $srv, $cli) {
    if (-not (Test-Path (Join-Path $dir 'node_modules'))) {
        Write-Host "  $dir 패키지 설치 중... (처음 한 번만, 1~2분)"
        Push-Location $dir
        & npm install
        $code = $LASTEXITCODE
        Pop-Location
        if ($code -ne 0) { Show-ErrorAndExit '[오류] 패키지 설치에 실패했습니다. 인터넷 연결을 확인하세요.' }
    }
}

# 5) 방화벽 허용 (PC마다 처음 한 번만, 관리자 승인 필요)
if (-not $SkipFirewall -and -not (Get-NetFirewallRule -DisplayName 'Mafia game' -ErrorAction SilentlyContinue)) {
    Write-Host "  방화벽 허용 규칙을 추가합니다. 관리자 권한 창이 뜨면 '예'를 눌러주세요."
    try {
        Start-Process powershell -Verb RunAs -Wait -ArgumentList '-NoProfile', '-Command',
            "New-NetFirewallRule -DisplayName 'Mafia game' -Direction Inbound -Protocol TCP -LocalPort 4000,5173 -Action Allow"
    } catch {
        Write-Host '  방화벽 추가가 취소되었습니다. 폰에서 접속이 안 되면 다시 실행해 주세요.' -ForegroundColor Yellow
    }
}

# 6) 서버 / 클라이언트 실행 (각각 새 창)
$env:CLIENT_ORIGIN = '*'
Start-Process cmd -WorkingDirectory $srv -ArgumentList '/k', 'title Mafia SERVER (4000) & npm run dev'
Start-Process cmd -WorkingDirectory $cli -ArgumentList '/k', 'title Mafia CLIENT (5173) & npm run dev'

Write-Host ''
Write-Host '  서버/클라이언트 창 2개가 열렸습니다.' -ForegroundColor Green
Write-Host '  핸드폰(같은 와이파이)에서 아래 주소 중 하나로 접속:'
Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
    ForEach-Object { Write-Host "     http://$($_.IPAddress):5173" -ForegroundColor Cyan }
Write-Host ''
Write-Host '  ※ 이 창을 열어두는 동안 PC가 절전모드로 들어가지 않습니다. (화면은 꺼져도 OK)'
Write-Host '     게임이 끝나면 서버/클라이언트 창과 함께 이 창도 닫으세요.'

# 7) 절전 방지: 이 창이 열려 있는 동안만 (ES_CONTINUOUS | ES_SYSTEM_REQUIRED)
$k = Add-Type -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);' -Name Power -Namespace Win32 -PassThru
[void]$k::SetThreadExecutionState([uint32]2147483649)
try { while ($true) { Start-Sleep -Seconds 60 } }
finally { [void]$k::SetThreadExecutionState([uint32]2147483648) }
