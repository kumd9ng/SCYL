#!/usr/bin/env bash
# Run only on a macOS build host; credentials remain outside the repository.
set -euo pipefail
umask 077

mode="${1:-unsigned-archive}"
case "$mode" in unsigned-archive|signed-ipa|upload) ;; *) echo '지원하지 않는 iOS 출시 모드입니다.' >&2; exit 1 ;; esac
if [[ "$(uname -s)" != Darwin ]]; then echo 'iOS archive 빌드에는 macOS와 Xcode가 필요합니다.' >&2; exit 1; fi
cd "$(dirname "$0")/.."
major="$(xcodebuild -version | awk '/Xcode/{split($2,v,"."); print v[1]}')"
sdk="$(xcrun --sdk iphoneos --show-sdk-version)"
if [[ "$major" -lt 26 || "${sdk%%.*}" -lt 26 ]]; then echo 'App Store 업로드에는 Xcode 26 및 iOS SDK 26 이상이 필요합니다.' >&2; exit 1; fi

release_dir="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/scyl-ios-release.XXXXXX")"
private_dir="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/scyl-ios-signing.XXXXXX")"
keychain_path="$private_dir/signing.keychain-db"
profile_path=''
original_keychains=()
keychain_list_changed=false
cleanup() {
  if [[ "$keychain_list_changed" == true ]]; then
    security list-keychains -d user -s "${original_keychains[@]}" >/dev/null 2>&1 || true
  fi
  if [[ -e "$keychain_path" ]]; then security delete-keychain "$keychain_path" >/dev/null 2>&1 || true; fi
  if [[ -n "$profile_path" ]]; then rm -f -- "$profile_path"; fi
  # Both directories were created by mktemp above. Keep only build artifacts.
  rm -rf -- "$private_dir"
}
trap cleanup EXIT
archive_path="$release_dir/SCYL.xcarchive"
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then echo "artifact_directory=$release_dir" >> "$GITHUB_OUTPUT"; fi

build_args=(-project ios/App/App.xcodeproj -scheme App -configuration Release -sdk iphoneos
  -destination 'generic/platform=iOS' -archivePath "$archive_path"
  -derivedDataPath "$release_dir/DerivedData" ONLY_ACTIVE_ARCH=NO)
if [[ "$mode" == unsigned-archive ]]; then
  xcodebuild "${build_args[@]}" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO archive
  ditto -c -k --sequesterRsrc --keepParent "$archive_path" "$release_dir/SCYL-ios-device-unsigned.xcarchive.zip"
  echo '무서명 실기기 archive를 만들었습니다. 이 파일은 App Store에 업로드할 수 없습니다.'
  exit 0
fi

for name in SCYL_APPLE_TEAM_ID SCYL_IOS_P12_BASE64 SCYL_IOS_P12_PASSWORD SCYL_IOS_PROFILE_BASE64; do
  if [[ -z "${!name:-}" ]]; then echo "필수 서명 설정이 없습니다: $name" >&2; exit 1; fi
done
if [[ "$mode" == upload ]]; then
  for name in SCYL_ASC_KEY_ID SCYL_ASC_ISSUER_ID SCYL_ASC_PRIVATE_KEY; do
    if [[ -z "${!name:-}" ]]; then echo "필수 업로드 설정이 없습니다: $name" >&2; exit 1; fi
  done
  if [[ ! "$SCYL_ASC_KEY_ID" =~ ^[A-Z0-9]{10}$ || ! "$SCYL_ASC_ISSUER_ID" =~ ^[a-fA-F0-9-]{36}$ ]]; then
    echo 'App Store Connect API 키 식별자가 올바르지 않습니다.' >&2; exit 1
  fi
fi
printf '%s' "$SCYL_IOS_P12_BASE64" | base64 --decode > "$private_dir/distribution.p12"
printf '%s' "$SCYL_IOS_PROFILE_BASE64" | base64 --decode > "$private_dir/profile.mobileprovision"
security cms -D -i "$private_dir/profile.mobileprovision" > "$private_dir/profile.plist"
node scripts/ios-signing-profile.mjs "$private_dir/profile.plist" "$private_dir/ExportOptions.plist" "$private_dir/profile.json"
profile_uuid="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).uuid" "$private_dir/profile.json")"
profile_directory="$HOME/Library/MobileDevice/Provisioning Profiles"
mkdir -p "$profile_directory"
profile_path="$profile_directory/$profile_uuid.mobileprovision"
if [[ -e "$profile_path" ]]; then
  # Never overwrite an existing profile on a developer's workstation.
  profile_path=''
  echo '동일한 UUID의 프로필이 이미 설치되어 있습니다. 전용 임시 빌드 호스트에서 실행하세요.' >&2
  exit 1
fi
cp "$private_dir/profile.mobileprovision" "$profile_path"
keychain_password="$(openssl rand -hex 24)"
while IFS= read -r existing_keychain; do
  existing_keychain="${existing_keychain#*\"}"
  existing_keychain="${existing_keychain%\"*}"
  if [[ -n "$existing_keychain" ]]; then original_keychains+=("$existing_keychain"); fi
done < <(security list-keychains -d user)
security create-keychain -p "$keychain_password" "$keychain_path"
security set-keychain-settings -lut 21600 "$keychain_path"
security unlock-keychain -p "$keychain_password" "$keychain_path"
security import "$private_dir/distribution.p12" -P "$SCYL_IOS_P12_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security -t cert -f pkcs12 -k "$keychain_path" >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -k "$keychain_password" "$keychain_path" >/dev/null
keychain_list_changed=true
security list-keychains -d user -s "$keychain_path" "${original_keychains[@]}"
if ! security find-identity -v -p codesigning "$keychain_path" | grep -q 'Apple Distribution:'; then
  echo '유효한 Apple Distribution 인증서와 개인키가 없습니다.' >&2; exit 1
fi
xcodebuild "${build_args[@]}" DEVELOPMENT_TEAM="$SCYL_APPLE_TEAM_ID" CODE_SIGN_STYLE=Manual \
  CODE_SIGN_IDENTITY='Apple Distribution' PROVISIONING_PROFILE_SPECIFIER="$profile_uuid" \
  "OTHER_CODE_SIGN_FLAGS=--keychain $keychain_path" archive
xcodebuild -exportArchive -archivePath "$archive_path" -exportOptionsPlist "$private_dir/ExportOptions.plist" \
  -exportPath "$release_dir/export"
ipa_path="$release_dir/export/App.ipa"
if [[ ! -s "$ipa_path" ]]; then echo 'App Store IPA 파일이 생성되지 않았습니다.' >&2; exit 1; fi
echo '서명된 App Store IPA를 만들었습니다.'
if [[ "$mode" == upload ]]; then
  mkdir "$private_dir/private_keys"
  printf '%s' "$SCYL_ASC_PRIVATE_KEY" > "$private_dir/private_keys/AuthKey_$SCYL_ASC_KEY_ID.p8"
  # altool looks for API keys under ./private_keys. Do not copy them into HOME.
  (cd "$private_dir" && xcrun altool --validate-app -f "$ipa_path" -t ios --apiKey "$SCYL_ASC_KEY_ID" --apiIssuer "$SCYL_ASC_ISSUER_ID")
  (cd "$private_dir" && xcrun altool --upload-app -f "$ipa_path" -t ios --apiKey "$SCYL_ASC_KEY_ID" --apiIssuer "$SCYL_ASC_ISSUER_ID")
  echo 'App Store Connect에 빌드를 전달했습니다. 처리 완료·심사 제출·공개 출시는 별도 단계입니다.'
fi
