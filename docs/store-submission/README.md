# SCYL 스토어 등록 준비 자료

작성일: 2026-12-04. 소스 기준: 0.4.18, iOS/Android 빌드 번호 27. 이 폴더는 등록 문안과 실제 구현 근거이며 **스토어 등록·심사 제출·출시 완료 기록이 아니다**. 개발자 계정과 앱 레코드의 최신 상태는 실제 콘솔에서 별도로 확인한다.

## 준비된 문안

`listing.ko-en.json`은 한국어·영어 App Store/Google Play 문안이다. 영어는 스토어 설명용 번역이며 앱 화면의 영어 지원을 뜻하지 않는다. Google Play 전체 설명은 각 언어의 App Store 설명을 그대로 사용한다. 카테고리는 음악/Music & Audio를 제안한다. 확정된 공개 지원 이메일·법적 운영자·심사 연락처·개인정보 및 계정 삭제 주소는 소스에서 찾지 못했으므로 `null`로 유지했다. 로그인에 사용한 개인 이메일이나 GitHub 작성자 이메일을 공개 고객지원 주소로 자동 전용하지 않는다.

App Store 이름·부제는 각각 30자 이내이며 Google Play 이름 30자, 요약 80자, 전체 설명 4,000자 한도를 따른다. App Store 키워드는 100바이트 이내로 작성했다. 제한은 제출 직전 콘솔에서도 확인한다. [Apple 앱 정보](https://developer.apple.com/help/app-store-connect/reference/app-information/app-and-compliance-information), [Apple 버전 정보](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/), [Google Play 앱 설정](https://support.google.com/googleplay/android-developer/answer/9859152)

## 현재 구현에 근거한 제출 전 남은 항목

| 항목 | 확인한 상태 | 필요한 처리 |
| --- | --- | --- |
| 계정 삭제 | 공통 계정 삭제 Edge Function·공용 인증 API·명시 확인/재인증 UI·웹 삭제 페이지를 0.4.18에 추가. 서버/공용 API 91개 mock·SDK 회귀 검증 및 실제 DB FK/트리거 읽기 점검 완료. 실제 사용자 삭제는 실행하지 않음 | 함수 배포·허용 Origin·기능 활성화와 앱/웹 경로 통합 확인 후 제출. 공통 MEOW/SCYL 계정과 연결 데이터의 삭제 범위를 표시하며 운영 중인 MEOW 데이터를 임의 삭제하지 않음 |
| 개인정보처리방침 | `privacy.html`은 개발 시제품 안내이며 운영 주체·문의 연락처·확정 공개 주소가 없음 | 실제 운영 정보, 수집·보유·삭제 정책, 제3자 처리를 반영하고 앱과 공개 URL에서 확인 |
| 고객지원 | 지원 페이지·공개 지원 연락처 근거 없음 | 실제 연락 가능한 운영 주체의 연락처를 확정한 지원 페이지 필요 |
| 심사자 접근 | 회원 인증이 있는 빌드에는 로그인 필요 | 실제 작동하는 심사 전용 계정 또는 적법한 심사 접근 제공. 사용자 계정 자격 증명이나 임의 인증 우회를 쓰지 않음 |
| YouTube 동시 자동재생 | 현재 소스는 두 공식 플레이어의 10% 겹침을 요청. README에도 공식 요건 충돌을 기록 | 두 플레이어의 동시 자동재생을 금지하는 YouTube 요건과 충돌을 해소하고 실제 제출 빌드 확인. 문안만 바꾸어 해결로 간주하지 않음 |
| Apple Music | 공개 검색·공식 임베드 및 MusicKit 어댑터 존재. 배포 토큰/승인·구독 재생은 별도 확인 대상 | 실제 계정 연결 성공 전 개인 보관함·맞춤 추천·구독자 전체곡 재생을 제공한다고 기재하지 않음. Apple Music 비트매칭은 구현되지 않음 |
| 파일 믹싱 | PCM 기반 BPM·박자 추정, 재생 속도 조절, 크로스페이드, 필터/에코 구현 | 임의 곡의 정확한 다운비트·악구 자동 인식이나 음높이 보존을 광고하지 않음 |
| 모바일 동작 | 네이티브 컴파일 기록과 웹 테스트 기록은 있음 | 실제 iPhone·Android에서 인증·파일 선택·듀얼 재생·중단/복귀·공유·삭제 확인 |
| 스토어 자산 | 원본 아이콘 존재. 최신 QA 이미지는 PC 데스크톱 캡처 | 실제 제출 빌드의 iPhone/iPad/Android 화면을 적합한 규격으로 캡처 |
| 번들 ID | 코드의 ID는 `com.scyl.app`; 기존 `docs/native-build.md`는 임시 ID로 명시 | 실제 개발자 계정의 소유/등록 가능 여부 확인 후 앱 레코드와 일치시킴 |

Apple은 앱 내 가입을 제공하면 앱 내에서 계정 삭제를 시작할 수 있어야 한다. 일반 음악 앱의 경우 이메일 문의만으로 삭제를 대체하지 않는다. Google Play도 앱 내 삭제 경로와 앱 밖에서 사용할 수 있는 삭제 요청 웹 링크를 요구한다. 현재 기기 데이터 삭제 버튼은 이 요건을 충족하는 서버 계정 삭제가 아니다. [Apple 계정 삭제](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion), [Google 계정 삭제](https://support.google.com/googleplay/android-developer/answer/13327111)

YouTube는 한 화면에서 둘 이상의 임베디드 플레이어가 동시에 자동재생되지 않도록 요구한다. 현재 겹침 재생의 구현 성공 여부와 서비스 정책 적합성은 다른 항목이다. [YouTube 최소 기능 요건](https://developers.google.com/youtube/terms/required-minimum-functionality#autoplay-and-scripted-playbacks)

## 심사 메모 초안 — 한국어

SCYL은 기기의 오디오 파일 및 오디오가 포함된 MP4를 분석하여 두 곡을 이어 재생하는 음악 앱입니다. 파일 음원은 기기에서 처리되며 서버에 업로드하지 않습니다. YouTube 영상은 공식 플레이어에서 재생하고 음원을 추출하지 않습니다. Apple의 공개 음악 검색과 공식 플레이어는 파일 믹싱 엔진과 별개의 기능이며 Apple Music 음원에 비트매칭을 적용하지 않습니다.

파일 기능 확인: 로그인 및 공통 프로필 선택을 마친 뒤 ‘파일로 자동 믹싱’에서 ‘MP4 두 곡 데모’를 누릅니다. 앱에 포함된 두 개의 자체 제작 MP4는 114/126 BPM이며 외부 음악 구매나 파일 업로드가 필요하지 않습니다. ‘전환 구간 듣기’로 예정된 전환 직전부터 들을 수 있습니다. 두 원 사이의 그래프로 탐색하고 필터·에코를 조절할 수 있습니다. 앱이 백그라운드로 이동하면 재생이 일시정지됩니다.

**제출 전에 추가해야 할 내용:** 실제 심사 계정, 새 계정 삭제 경로, 지원 연락처, YouTube 재생 정책 수정 내용 및 실제 제출 빌드의 검증 결과. 계정 비밀번호는 이 문서나 공개 저장소에 넣지 않고 콘솔의 비공개 심사자 접근 필드에만 입력합니다.

## Review notes draft — English

SCYL analyzes local audio files and audio-bearing MP4 files to play transitions between two tracks. These files are processed on the device and are not uploaded. YouTube videos use official players without audio extraction. Apple's public catalog search and official player are separate from the local-file mixing engine; SCYL does not beatmatch Apple Music audio.

To test file playback, sign in, complete the companion profile, and open “파일로 자동 믹싱” (local-file mixing). Select “MP4 두 곡 데모” (two-MP4 demo). Two original bundled MP4 tracks at 114 and 126 BPM are included, so no music purchase or upload is needed. “전환 구간 듣기” previews the planned transition. Use the graph between the dials to seek and the filter/echo controls to change the local audio. Playback pauses when the app leaves the foreground. The app interface is currently in Korean.

Before submission, supply a working review account in the console's private access field and update these notes with the implemented account-deletion path, support contact, corrected YouTube playback behavior, and checks on the submitted native build. Do not submit these notes as evidence that those missing items are complete.

## 이미지 준비 상태

| 기존 파일/필요 자산 | 확인 | 사용 판단 |
| --- | --- | --- |
| `assets/scyl-icon-512.png` | 512×512, 14,337바이트, 32비트 PNG, 원본 SCYL 다이얼 로고 육안 확인 | Google Play 아이콘 후보. 원본 디자인 유지 |
| `assets/scyl-icon-1024.png` | 1024×1024, 33,783바이트, 32비트 PNG, 원본 SCYL 다이얼 로고 육안 확인 | iOS 원본 아이콘. 채널·투명도 및 Asset Catalog 수락 여부는 최종 네이티브 업로드에서 확인 |
| `artifacts/mp4-v0417-{initial,playing-controls,overlap,complete}.png` | 모두 1920×1080; 데스크톱·브라우저·테스트 패널이 포함됨 | 스토어 스크린샷으로 제출하지 않음. QA 증거로만 유지 |
| iPhone | 실제 앱 사용 화면 필요 | 공식 표의 허용 세로 예: 1179×2556 또는 1206×2622. 화면 크기별 최소 1장, 최대 10장. 최종 콘솔 요구 크기를 따름 |
| iPad | 현재 타깃 `TARGETED_DEVICE_FAMILY = "1,2"` | 13인치용 2064×2752 또는 2048×2732 실제 앱 화면 필요 |
| Google Play 휴대폰 | 실제 앱 화면 최소 2장 필요 | 세로 플레이어·전환·고양이 프로필 순으로 캡처. PC 창이나 테스트 JSON 포함 금지 |
| Google Play 대표 이미지 | 준비된 전용 자산을 찾지 못함 | 1024×500 규격. 기존 SCYL 로고·회색/주황 톤 사용. 미구현 기능 광고 금지 |

스크린샷은 실제 앱 사용 모습을 보여야 하며, Apple 제출 이미지는 알파 채널·투명도를 포함하지 않아야 한다. 원본 고양이나 로고를 새로 생성하거나 다른 디자인으로 교체하지 않는다. [Apple 스크린샷 규격](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications), [Google 미리보기 자산](https://support.google.com/googleplay/android-developer/answer/9866151)

## 제출 완료로 판단할 증거

자료 작성이나 빌드 성공만으로 등록 완료라고 보고하지 않는다. 앱 레코드 ID, 실제 업로드한 빌드 ID/버전, 필수 항목 저장 결과, 심사 제출 상태를 두 콘솔에서 각각 확인한다. 공개 출시 완료는 고객용 스토어 페이지에 앱이 실제 표시되는 단계이며, 심사 대기와 구분한다.


## 2026-12-04 최종 진행 갱신

공통 계정 삭제 함수 배포·활성화 및 웹 버전 33 반영을 마쳤다. 실제 DB 읽기 감사, 서버의 출처·인증 거부 검사 6개와 전체 자동 검사 341개가 통과했다. 실제 회원 삭제는 수행하지 않았다. 앱 내 삭제 메뉴와 웹 삭제 주소를 추가했으며 iOS 아이콘의 알파 채널도 제거했다. Android 0.4.18(27) 서명 AAB와 iOS 같은 버전 무서명 실기기 archive 빌드가 성공했다. 아래 초기 준비표보다 이 갱신 내용을 우선한다.

스토어 등록과 심사 제출은 아직 하지 못했다. Apple 계정은 Pending/INVALIDITCUSER, Google은 본인 정보 입력 단계다. 공개 지원 연락처·정식 방침·심사 계정·모바일 스크린샷·YouTube 동시 자동재생 요건 충돌은 계속 남아 있다. iOS 무서명 archive는 설치 또는 App Store 업로드 가능한 IPA가 아니다.
