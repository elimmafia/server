# Mafia server

## 내 PC를 서버로 실행하기 (Windows)

같은 와이파이에 연결된 핸드폰으로 접속해서 플레이하는 방식입니다.

1. [Node.js](https://nodejs.org) LTS 설치 (처음 한 번만)
2. 이 저장소 받기
   ```
   git clone https://github.com/elimmafia/server.git
   ```
3. `server\start.bat` 더블클릭
   - `client` 저장소가 옆에 없으면 자동으로 받아옵니다 (git 필요).
     git이 없으면 [client](https://github.com/elimmafia/client)를 받아 `server` 옆에 `client` 이름으로 두세요.
   - 처음 실행 시 패키지 설치(1~2분)와 방화벽 허용(관리자 승인 '예')을 자동으로 진행합니다.
4. 창에 나온 주소(`http://PC-IP:5173`)로 핸드폰에서 접속

- 실행 창이 열려 있는 동안 PC가 절전모드로 들어가지 않습니다. 게임이 끝나면 창 3개를 모두 닫으세요.
- 업데이트: `server`, `client` 폴더에서 각각 `git pull`
- 회사 와이파이에서 폰끼리 접속이 막히면 핸드폰 핫스팟을 이용하세요.

## 개발

```
npm install
npm run dev     # tsx watch, 포트 4000 (PORT), 허용 출처 CLIENT_ORIGIN
npm test        # 시뮬레이션 테스트
```
