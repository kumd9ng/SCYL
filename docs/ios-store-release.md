# iOS App Store 빌드

현재 앱 식별자는 `com.scyl.app`입니다. 이 식별자의 App ID와 App Store Connect 앱 레코드를 같은 개발자 팀에 등록한 뒤 서명해야 합니다. 기존 `Native build` 워크플로는 시뮬레이터 검사이고 App Store 배포물이 아닙니다.

새 `iOS App Store build` 워크플로는 수동 실행하며 세 모드를 구분합니다.

- `unsigned-archive`: iOS 실기기용 Release 컴파일 검사. 인증서 없이 실행되며 결과는 설치·업로드용 IPA가 아닙니다.
- `signed-ipa`: 실제 Apple Distribution 인증서/개인키와 App Store 프로필을 검사하고 서명된 IPA를 만듭니다.
- `upload`: 같은 IPA를 검증하고 App Store Connect에 업로드합니다. 빌드 처리, 심사 제출, 공개 출시를 자동 완료하지 않습니다.

GitHub 저장소 설정에서 다음 값을 등록합니다. 비밀 원문을 커밋·로그·Telegram·공개 파일에 넣지 않습니다.

| 종류 | 이름 | 내용 |
| --- | --- | --- |
| 변수 | `SCYL_APPLE_TEAM_ID` | 실제 개발자 계정의 Team ID |
| 비밀 | `SCYL_IOS_P12_BASE64` | 배포 인증서와 개인키를 포함한 암호화 P12의 base64 |
| 비밀 | `SCYL_IOS_P12_PASSWORD` | P12 암호 |
| 비밀 | `SCYL_IOS_PROFILE_BASE64` | `com.scyl.app`용 App Store 프로필의 base64 |
| 비밀 | `SCYL_ASC_KEY_ID` | App Store Connect API 키 ID |
| 비밀 | `SCYL_ASC_ISSUER_ID` | API 발급자 ID |
| 비밀 | `SCYL_ASC_PRIVATE_KEY` | App Store Connect API 개인키 PEM 원문 |

API 키 세 항목은 `upload`에만 필요합니다. MusicKit 키와 App Store Connect API 키는 서로 다릅니다. `SCYL_APPLE_MUSIC_DEVELOPER_TOKEN`은 실제 MusicKit 설정이 있을 때만 웹 빌드에 제공하며 개인키를 넣지 않습니다.

빌드는 macOS 26 GitHub 실행기에서 Xcode와 iOS SDK가 26 이상인지 확인합니다. 서명 파일은 임시 폴더·전용 키체인에만 풀고 종료 시 삭제합니다. 기존 기기의 동일 UUID 프로필은 덮어쓰지 않습니다. 만료·다른 팀·다른 앱·개발/Ad Hoc/기업용 프로필은 서명 전에 거부합니다. 버전과 빌드 번호는 소스 값을 유지하므로 이미 업로드한 빌드 번호를 재사용해서는 안 됩니다.

소스 점검 기준:

- iPhone/iPad를 지원하며 최소 iOS 버전은 15.4입니다. 스토어 스크린샷도 두 기기군에 맞춰 준비합니다.
- iOS 아이콘은 원본의 모든 픽셀이 불투명한지 검사한 뒤 알파 채널 없는 RGB PNG로 저장합니다. 원본 로고·RGB 색상·Android 아이콘은 변경하지 않습니다. 투명 픽셀이 발견되면 그림을 임의로 바꾸지 않고 중단합니다.
- 파일 공유용 Filesystem 플러그인의 파일 시간 API 사유 `C617.1`을 앱 개인정보 매니페스트에 포함하고 리소스로 연결했습니다.
- 현재 네이티브 코드는 별도 암호 알고리즘을 구현하지 않고 플랫폼의 HTTPS/Web Crypto를 이용합니다. `ITSAppUsesNonExemptEncryption=false`를 명시했습니다. 암호 라이브러리 추가 시 재검토합니다.
- 현재 MusicKit은 웹 어댑터이며 네이티브 MusicKit entitlement·보관함 권한을 요청하지 않습니다. 네이티브 라이브러리 접근으로 바뀌면 별도 capability와 사용 목적 안내가 필요합니다.
- 백그라운드 재생 capability는 없습니다. 현재 생명주기 코드는 앱이 비활성화되면 재생을 멈춥니다. 스토어에 백그라운드 재생을 지원한다고 표기하지 않습니다.
- 서버 공통 계정 삭제, 확정된 개인정보처리방침과 지원 연락처, 실제 기기 인증/파일 선택/재생 검사는 스토어 제출 전에 완료해야 합니다. 기기 데이터 지우기는 서버 계정 삭제를 대신하지 않습니다.

확인한 공식 자료:

- https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/
- https://developer.apple.com/help/account/provisioning-profiles/create-an-app-store-provisioning-profile/
- https://developer.apple.com/support/upcoming-requirements/requirement-20260428a/
- https://developer.apple.com/support/offering-account-deletion-in-your-app/
- https://developer.apple.com/help/app-store-connect/reference/app-information/export-compliance-documentation-for-encryption

이 문서는 빌드 경로와 제출 조건을 기록하며 계정 활성화·인증서 발급·스토어 등록 완료 증거가 아닙니다.
