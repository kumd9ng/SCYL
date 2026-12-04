# Apple Music 개발자 토큰 생성

`scripts/apple-music-token.mjs`는 외부 MusicKit `.p8` 개인키로 ES256 JWT를 만들고 **토큰 파일만** 저장합니다. Apple 계정 로그인, 키 발급, 앱 로그인, 구독자 재생을 대신하지 않습니다. 실제 Apple 연결 성공을 시험한 기록이 아닙니다.

Apple 개발자 계정에서 해당 서비스의 Media ID와 Media Services 키를 만든 후, 키 ID·Team ID 및 다운로드한 `.p8`를 사용합니다. App Store Connect 업로드 API 키와 혼동하지 않습니다. 개인키는 EC P-256이어야 하고 두 ID는 대문자 영문·숫자 10자리입니다. JWT에는 `alg=ES256`, `kid`, `iss`, `iat`, `exp`가 들어가며 웹 출처 제한을 지정할 수 있습니다. [Apple 공식 개발자 토큰 문서](https://developer.apple.com/documentation/applemusicapi/generating-developer-tokens)

```powershell
node scripts/apple-music-token.mjs --private-key D:/SCYL-signing/apple-music/AuthKey.p8 --team-id TEAM123456 --key-id KEY1234567 --output D:/SCYL-signing/apple-music/scyl-developer.token --origin https://your-scyl-host.example
```

예시 ID·호스트는 실제 값으로 교체합니다. 기본 수명은 30일이며 `--lifetime-seconds`로 300~15,777,000초를 지정합니다. 여러 웹 출처는 `--origin`을 반복합니다. 출처는 실제 서비스의 HTTPS origin과 정확히 일치해야 하며 경로·와일드카드는 받지 않습니다. 출처가 필요 없는 클라이언트는 옵션을 생략할 수 있습니다.

기존 토큰 파일은 보존하며 교체할 때만 `--overwrite`를 붙입니다. 기본 생성은 배타적 생성으로 동시 실행의 덮어쓰기를 막고, 명시 교체는 같은 폴더의 임시 파일에 쓴 뒤 교체합니다. 출력 경로는 프로젝트 밖의 `.token` 파일이어야 합니다. 개인키와 연결된 파일·심볼릭 링크·디렉터리 출력은 거절합니다.

키나 토큰은 stdout/stderr로 출력하지 않습니다. 성공 시 만료 시각만 출력합니다. `.token` 내용은 기존 `SCYL_APPLE_MUSIC_DEVELOPER_TOKEN` 설정/CI 비밀에 안전하게 주입하고 다시 빌드합니다. `.p8`를 `.env`, GitHub 저장소, 앱 번들에 넣지 않습니다.

Windows에서는 `mode=0600`만으로 ACL이 제한되지 않습니다. `D:/SCYL-signing` 자체는 일반 사용자 읽기 상속이 확인됐으므로, 별도 `apple-music` 하위폴더를 만들고 현재 사용자·SYSTEM·관리자만 접근하도록 ACL을 제한한 후 키를 보관합니다. 스크립트는 기존 디렉터리 권한을 임의 변경하지 않습니다.

검증: `node --test tests/apple-music-token.test.mjs tests/apple-music-account.test.mjs`. 합성 EC 키의 실제 서명 검증, 다른 키 곡선 거절, 만료 경계, 기존 파일 보존, 링크·동시 생성 방어, 출력 비밀값 비노출을 검사합니다.
