# Android 출시 빌드

`Android signed release` 워크플로는 수동 실행하며 업로드키로 서명한 AAB와 검증 결과를 만듭니다. 자동 스토어 업로드·공개는 하지 않습니다. 기존 `Native build`의 디버그 APK와 별개입니다.

- 앱 ID: `com.scyl.app` — 실제 Play Console 등록과 대조한 뒤 첫 업로드에 사용합니다.
- Android 최소 API 24, 대상 API 36, JDK 21.
- 출시 빌드에는 공통 회원 인증 설정이 필수입니다.
- 업로드키가 없으면 빌드를 중단하며 디버그 키·미서명 파일로 대체하지 않습니다.

## 비밀 설정

개인 업로드키는 공개 저장소 밖에 보관합니다. 비밀번호와 키 파일을 커밋하거나 공개 아티팩트에 포함하지 않습니다. GitHub 저장소에는 다음 비밀 설정을 사용합니다.

| 이름 | 내용 |
| --- | --- |
| `SCYL_ANDROID_KEYSTORE_BASE64` | 업로드키 PKCS#12 파일의 base64 |
| `SCYL_ANDROID_KEYSTORE_PASSWORD` | 키 저장소 비밀번호 |
| `SCYL_ANDROID_KEY_ALIAS` | 업로드키 별칭 |
| `SCYL_ANDROID_KEY_PASSWORD` | 개인키 비밀번호 |

회원 인증 공개 설정은 기존 `SCYL_SUPABASE_URL`, `SCYL_SUPABASE_ANON_KEY` 저장소 변수를 사용합니다. Apple Music 개발자 토큰은 설정된 경우 `SCYL_APPLE_MUSIC_DEVELOPER_TOKEN` 비밀에서 주입합니다. Apple 개인 서명키는 앱에 넣지 않습니다.

로컬에서는 `SCYL_ANDROID_KEYSTORE_PATH`를 저장소 밖 키 파일의 절대 경로로 설정합니다. 나머지 세 서명 환경변수를 비밀 보관소에서 읽어 설정한 뒤 다음을 실행합니다.

```sh
node scripts/android-release.mjs
npm run native:android
cd android
./gradlew --no-daemon bundleRelease
cd ..
node scripts/android-release.mjs --bundle android/app/build/outputs/bundle/release/app-release.aab
```

Windows에서는 Gradle 실행을 `android/gradlew.bat`으로 바꿉니다. 검증기는 전체 AAB 내용이 지정한 업로드 인증서로 서명되었는지 확인하고 SHA-256을 출력합니다. 비밀번호나 키 내용은 출력하지 않습니다.

## 스토어 제출과의 구분

서명된 AAB 생성만으로 Play 등록이 완료되지는 않습니다. 콘솔에서 계정 본인 확인, 앱 ID, Play App Signing, 스토어 설명·이미지, 개인정보처리방침·계정 삭제, 앱 접근 안내·콘텐츠 등급·데이터 보안, 필요한 테스트 및 출시 절차를 실제로 완료해야 합니다.

2026-12-04 기준 공식 문서:

- [Google Play 대상 API 요건](https://support.google.com/googleplay/android-developer/answer/11926878?hl=en): 신규 앱과 업데이트는 API 36 이상.
- [Android 앱 서명](https://developer.android.com/studio/publish/app-signing): 업로드키와 Google Play 앱 서명키는 별개.
- [명령줄 출시 빌드](https://developer.android.com/build/building-cmdline): 서명 설정 후 `bundleRelease`로 AAB 생성.
