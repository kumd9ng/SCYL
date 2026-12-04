# 개인정보·콘텐츠 등급 입력 근거

2026-12-04, 0.4.18 소스 기준. 아래는 실제 코드로 확인한 흐름과 아직 확인되지 않은 항목이다. 그대로 ‘수집 없음’ 또는 ‘전체 이용가’로 제출하는 답안이 아니다. 제출 빌드와 운영 서버, 포함된 제3자 서비스의 처리까지 확인한 후 각 콘솔의 현재 질문에 답한다.

## 데이터 흐름

| 데이터 | 기기 밖 전송/저장 | 목적·연결 관계 | 근거 |
| --- | --- | --- | --- |
| 이메일·회원 ID | Supabase 공통 인증 서비스에서 처리 | 계정 관리, 사용자에게 연결됨 | `lib/shared-account.mjs`의 `signInWithOtp`, `signInWithPassword`, `get_shared_profile` |
| 비밀번호·메일 인증 정보 | HTTPS 인증 서비스로 전송; 앱 프로필이나 일반 기기 설정에는 비밀번호 저장 안 함 | 본인 인증 | `lib/shared-account.mjs`, `privacy.html` |
| 고양이 종류·MBTI | 공통 서버 프로필 한곳에 저장 | 앱 개인화, 회원 ID에 연결됨 | `save_shared_profile`, `supabase/migrations/0030_shared_companion_profile.sql` |
| 로그인 세션·기억한 이메일 | 기기 저장소와 인증 서비스에서 처리 | 로그인 유지, 입력 편의 | `lib/shared-account.mjs`, `lib/account-links.mjs`, `privacy.html` |
| YouTube 목록·재생 순서·음량·동의·14곡 체험 기록 | 앱 기기 저장소. 공유를 선택하면 JSON이 다른 앱으로 전달 | 앱 기능·사용자 요청 공유 | `app.mjs`, `lib/native-export.mjs`, `privacy.mjs` |
| 기기의 음악·MP4·분석 파형·추정 BPM | 앱은 서버에 업로드하지 않음. 재생/분석 중 메모리 사용 | 로컬 재생·분석 | `lib/audio-files.mjs`, `audio-analysis-worker.mjs`, `lib/audio-engine.mjs` |
| Apple 음악 검색어·곡 요청 | 검색 버튼을 누르면 Apple 공개 검색 API, 곡 선택 시 공식 플레이어에 전달 | 음악 검색·재생 | `lib/apple-music-search.mjs`, `lib/apple-music-panel.mjs` |
| Apple 검색 임시 캐시·담은 곡 | 페이지 메모리; 검색 캐시 최대 2분, 담은 곡은 재로드/계정 잠김 시 제거 | 일시적 검색·재생 | `lib/apple-music-search.mjs`, `privacy.html` |
| YouTube 요청·IP·기기/브라우저·쿠키 | 동의 후 Google/YouTube와 통신 | 임베드·썸네일·영상 정보·재생. 제공자의 추가 처리는 별도 확인 필요 | `app.mjs`, `server.mjs`, `privacy.html` |
| Apple 플레이어 요청·IP·기기/브라우저·쿠키 | Apple 서비스와 통신 | 검색·임베드 재생. 제공자의 추가 처리는 별도 확인 필요 | `lib/apple-music-account.mjs`, `lib/apple-music-panel.mjs`, `privacy.html` |
| 위치·마이크·카메라·연락처 | SCYL 소스와 현재 Android Manifest에서 수집 경로/권한 찾지 못함 | 고양이 선택만으로 MEOW 위치 공개를 켜지 않음 | `android/app/src/main/AndroidManifest.xml`, `docs/shared-account.md` |

스토어의 ‘수집’·‘공유’ 정의는 단순 서버 저장 여부와 같지 않다. 공통 인증/서버 프로필은 개인정보를 처리하므로 ‘어떤 데이터도 수집하지 않음’으로 답할 수 없다. 제3자 WebView/SDK도 범위에 포함되는지 평가해야 한다. [Apple 개인정보 표시](https://developer.apple.com/app-store/app-privacy-details/), [Google 데이터 보안](https://support.google.com/googleplay/android-developer/answer/10787469)

## 콘솔 답안 준비

- 이메일 주소와 회원 ID: 확인됨. 계정 관리·앱 기능 목적이며 회원에게 연결된다.
- 고양이·MBTI: 확인됨. 앱 개인화 목적의 사용자 제공 프로필이다. 현재 콘솔 분류에서 ‘기타 사용자 콘텐츠/기타 개인정보’ 중 실제 정의에 맞게 선택한다. MBTI를 의료·건강 진단으로 표시하지 않는다.
- 로컬 오디오 파일: 네트워크 업로드는 구현되지 않았다. 기기 안에서만 처리하는 데이터와 네트워크 수집을 구분한다.
- 음악 검색어·영상 요청: Apple/Google에 전달된다. 검색 기록·앱 활동 등 해당 제공자 처리와 보유 여부를 확인해야 한다.
- 분석/광고 SDK: SCYL의 별도 분석·광고 SDK는 현재 의존성과 소스에서 찾지 못했다. 하지만 YouTube 영상 광고는 있을 수 있어 ‘광고 없음’을 무조건 선택하지 않는다.
- 전송 암호화: 앱에서 확인된 인증·검색·임베드 URL은 HTTPS이며 Android cleartext는 꺼져 있다. 이것만으로 제공자의 모든 내부 보관·암호화 방식까지 확인했다고 말하지 않는다.
- 삭제: 기기 데이터 삭제와 별도로 공통 계정 삭제 함수·공용 인증 API 및 UI/웹 경로를 준비했다. 최근 인증 10분·명시 확인·검증된 본인 ID만 삭제한다. 실제 DB에서 공통/MEOW 프로필 FK와 삭제 트리거, 소유 Storage 객체 0개를 읽기 점검했다. 실제 계정 삭제는 실행하지 않았다. 양쪽 스토어의 계정 삭제 질문에 ‘지원함’으로 답하기 전에 배포와 앱/웹 연결을 확인해야 한다.
- 개인정보처리방침: 지금 `privacy.html`은 시제품 안내이다. 운영자, 공개 문의 경로, 보유/삭제 절차를 정식 정책에 반영해야 한다. 공급자 일반 정책으로 SCYL 자체 정책을 대신하지 않는다.

## 콘텐츠 등급 근거

| 질문 영역 | 실제 확인한 점 | 답변 시 주의 |
| --- | --- | --- |
| 사용자 간 채팅·공개 피드 | SCYL에는 없음 | 다른 MEOW 기능을 SCYL 기능으로 간주하지 않음 |
| 위치 공유 | SCYL 가입·고양이 선택은 위치 공유를 켜지 않음 | MEOW 별도 공개 등록과 구분 |
| 도박·확률형 보상·콘테스트 | SCYL 소스에서 없음 | 무작위 고양이 선택을 도박으로 분류하지 않음 |
| 의료·건강 조언 | MBTI 선택과 음악 재생만 있음 | 치료·정신건강 효과를 주장하지 않음 |
| 외부 콘텐츠 | 개별 YouTube URL과 음악 검색을 통해 외부 영상/음악에 접근 | 앱 자체의 깔끔한 화면만 보고 욕설·성인 주제 등 모든 콘텐츠를 ‘없음’으로 기입하지 않음 |
| 웹 접근 | 일반 URL 검색 브라우저는 구현되지 않았지만 공식 임베드 안 링크 동작은 확인 필요 | 최종 네이티브 앱에서 링크 이동 범위를 확인한 뒤 unrestricted web access 답변 |
| 사용자 제작 콘텐츠 | SCYL 자체 업로드·공개 소셜 피드는 없음. YouTube는 외부 사용자 콘텐츠를 포함 | 콘솔의 서비스별 질문 정의에 따라 답변, 자동으로 전부 ‘없음’ 선택 금지 |
| 어린이 대상 | 어린이 전용 기획·보호자 통제·연령 확인 구현 근거 없음 | Kids/가족 대상 선택이나 최저 연령을 임의 확정하지 않음 |
| 광고 | SCYL 자체 광고 SDK 없음, YouTube 광고 가능 | 실제 제공자 광고를 포함하여 평가 |

Apple과 Google은 설문 응답을 바탕으로 등급을 산정한다. 현재 소스 확인만으로 특정 국가의 최종 연령등급을 확정하지 않았다. 실제 포함 콘텐츠·기능을 기준으로 설문을 저장하고 결과를 다시 읽어야 한다. [Apple 등급 정의](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/), [Google 콘텐츠 등급](https://support.google.com/googleplay/android-developer/answer/9859655)

## 개인정보를 추가 공개하지 않는 제출 원칙

심사 계정 비밀번호, Apple/Google 키, 서명 인증서, 서버 서비스 키, 개인 전화번호·청구지 주소를 공개 저장소나 스크린샷에 넣지 않는다. 계정 연락처와 고객용 공개 지원 연락처는 용도가 다르므로 혼용하지 않는다. 제출용 화면은 원본 앱 로고와 MEOW 고양이를 유지하되 실제 사용자의 이메일·주문·결제 정보가 보이지 않도록 전용 테스트 계정으로 새로 캡처한다.


## 2026-12-04 최종 진행 갱신

공통 계정 삭제 함수 배포·활성화 및 웹 버전 33 반영을 마쳤다. 실제 DB 읽기 감사, 서버의 출처·인증 거부 검사 6개와 전체 자동 검사 341개가 통과했다. 실제 회원 삭제는 수행하지 않았다. 앱 내 삭제 메뉴와 웹 삭제 주소를 추가했으며 iOS 아이콘의 알파 채널도 제거했다. Android 0.4.18(27) 서명 AAB와 iOS 같은 버전 무서명 실기기 archive 빌드가 성공했다. 아래 초기 준비표보다 이 갱신 내용을 우선한다.

스토어 등록과 심사 제출은 아직 하지 못했다. Apple 계정은 Pending/INVALIDITCUSER, Google은 본인 정보 입력 단계다. 공개 지원 연락처·정식 방침·심사 계정·모바일 스크린샷·YouTube 동시 자동재생 요건 충돌은 계속 남아 있다. iOS 무서명 archive는 설치 또는 App Store 업로드 가능한 IPA가 아니다.
