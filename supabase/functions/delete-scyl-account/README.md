# 공통 계정 삭제 함수

SCYL과 MEOW가 사용하는 공통 인증 계정 전체를 삭제합니다. MEOW 파일이나 전용 `erase_meow_account` RPC를 변경·호출하지 않습니다. 2026-12-04 실제 스키마 읽기 감사 후 배포·활성화했습니다. 웹·iOS·Android 사전 요청과 익명·잘못된 토큰·다른 Origin 거부를 확인했으며 실제 사용자 삭제는 실행하지 않았습니다.

## 서버 설정

- Supabase 런타임 기본 비밀: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`. 브라우저에 노출하지 않습니다.
- `SCYL_SHARED_ACCOUNT_DELETION_ENABLED=true`: 실제 DB의 공통 프로필·MEOW 연결 데이터 FK/삭제 트리거 적용 여부를 확인한 후에만 활성화합니다.
- `SCYL_ACCOUNT_DELETION_ORIGINS`: 허용하는 SCYL HTTPS origin을 쉼표로 구분합니다. 경로, 와일드카드, 임의 HTTP 주소는 받지 않습니다.
- `SCYL_ACCOUNT_DELETION_NATIVE_ENABLED=true`: 현재 `capacitor.config.json`에 맞춰 설치 앱의 `capacitor://com.scyl.app`, `https://com.scyl.app`를 허용합니다.

인증된 Bearer를 서버에서 `getUser`와 `getClaims`로 검증하고, 검증된 AMR의 마지막 본인 확인이 10분 이내일 때만 처리합니다. JWT 발급·갱신 시간만으로 최근 본인 확인을 인정하지 않습니다. 요청의 `expectedUserId`는 현재 화면의 계정과 서버 계정이 일치하는지 확인하는 용도이며 삭제 대상은 항상 서버가 검증한 ID입니다.

POST JSON에는 `confirmation: "DELETE_MEOW_AND_SCYL_ACCOUNT"`, `expectedUserId` 두 필드만 받습니다. 명시 확인 없이 호출하지 않습니다. 성공은 `ACCOUNT_DELETED`, `deleted:true`, `scope:"meow-and-scyl"`; 재인증 필요는 `REAUTH_REQUIRED`입니다. 설정 누락, 다른 계정, 오래된 세션, CORS 위반은 삭제하지 않습니다.

## 적용 범위와 배포 전 확인

소스 마이그레이션 `0030_shared_companion_profile.sql`의 공통 프로필과 MEOW의 `public.profiles`, `modak_private` 연결 테이블은 Auth 계정 삭제에 연결되어 있습니다. 일부 심사 이력의 작성자는 NULL로 익명화됩니다. 실제 DB에 적용된 FK/트리거를 읽어 확인한 후 배포해야 합니다. 원본 음악 파일은 사용자 기기에 남습니다.

Supabase Storage에 해당 사용자 소유 객체가 있으면 Auth 삭제가 거절될 수 있습니다. 이 함수는 실패를 숨기거나 부분적인 임의 파일 삭제를 하지 않습니다. 현 소스에는 사용자 Storage 업로드 기능이 없지만, 배포 DB에서 소유 객체와 다른 서비스의 연동 여부를 확인해야 합니다. 이미 발급된 access token은 자체 만료 전까지 남을 수 있으므로, 공유 API가 삭제된 계정에 대해 `auth.users`/프로필 존재도 확인하는지 점검해야 합니다.

인증·삭제 정책은 [Supabase 사용자 관리](https://supabase.com/docs/guides/auth/managing-user-data), [검증된 JWT claims](https://supabase.com/docs/reference/javascript/auth-getclaims), [AMR 필드](https://supabase.com/docs/guides/auth/jwt-fields)를 기준으로 작성했습니다.

로컬 mock 검증: `node --test tests/account-deletion-handler.test.mjs tests/shared-account-deletion.test.mjs`.

## 2026-12-04 실제 DB 읽기 점검

기존 Supabase CLI 로그인으로 `db query --read-only`의 SELECT만 실행했습니다. `artifacts/store-account-deletion-db-audit-summary.json`과 원본 메타데이터 JSON에 결과를 보관했습니다. 개인 이메일·회원 ID·스토리지 경로는 조회하지 않았습니다.

- Auth 직접 참조 FK 15개: CASCADE 13개, 심사자 익명화를 위한 SET NULL 2개.
- 공통 프로필 테이블 및 `public.profiles`의 Auth CASCADE와 `erase_profile_data` 삭제 트리거가 실제 DB에서 활성화되어 있습니다.
- 사용자 소유 Storage 객체 합계는 0개였습니다. 이후 업로드가 추가되면 다시 확인해야 합니다.
- 공통 프로필 조회/저장 RPC는 Auth 사용자 존재와 예상 회원 ID를 검사합니다.
- MEOW의 일부 SELECT 정책은 `authenticated` 역할만 요구하므로 이미 발급된 JWT의 모든 데이터 접근이 즉시 폐기된다고 보고하지 않습니다. 공유 프로필은 사용자 존재 검사로 차단됩니다.
- 실제 계정 삭제, 사용자 데이터 변경, 함수 배포는 이 점검에서 실행하지 않았습니다. 삭제 트리거의 실제 실행 결과를 시험한 기록은 아닙니다.
