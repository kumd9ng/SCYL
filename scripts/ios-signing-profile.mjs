import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Use the plist parser already required by the pinned Capacitor CLI.
const require = createRequire(import.meta.url);
const capacitorRequire = createRequire(require.resolve('@capacitor/cli/package.json'));
const plist = capacitorRequire('plist');

/** Validate a CMS-decoded profile before installing it or signing an archive. */
export function validateStoreProfile(profile, { teamId, bundleId = 'com.scyl.app', now = new Date() }) {
  if (!/^[A-Z0-9]{10}$/.test(teamId || '')) throw new Error('Apple Team ID가 필요합니다.');
  if (!/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(bundleId)) throw new Error('Bundle ID가 올바르지 않습니다.');
  if (!profile || typeof profile !== 'object') throw new Error('프로비저닝 프로필을 읽을 수 없습니다.');
  const uuid = profile.UUID;
  if (!/^[0-9A-Fa-f]{8}-(?:[0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}$/.test(uuid || '')) {
    throw new Error('프로비저닝 프로필 UUID가 올바르지 않습니다.');
  }
  const expiry = new Date(profile.ExpirationDate);
  if (!Number.isFinite(expiry.getTime()) || expiry <= now) throw new Error('프로비저닝 프로필이 만료되었습니다.');
  if (!profile.TeamIdentifier?.includes(teamId)) throw new Error('프로비저닝 프로필의 팀이 다릅니다.');
  if (!profile.Platform?.includes('iOS')) throw new Error('iOS 프로비저닝 프로필이 아닙니다.');
  const entitlements = profile.Entitlements || {};
  if (entitlements['com.apple.developer.team-identifier'] !== teamId) throw new Error('서명 권한의 팀이 다릅니다.');
  // Some legacy accounts have an App ID prefix different from their Team ID.
  const prefixes = profile.ApplicationIdentifierPrefix || [];
  if (!prefixes.some(prefix => entitlements['application-identifier'] === `${prefix}.${bundleId}`)) {
    throw new Error('프로비저닝 프로필이 SCYL의 정확한 Bundle ID와 일치하지 않습니다.');
  }
  if (entitlements['get-task-allow'] !== false || profile.ProvisionedDevices || profile.ProvisionsAllDevices) {
    throw new Error('개발·Ad Hoc·기업용 프로필은 App Store 배포에 사용할 수 없습니다.');
  }
  if (!Array.isArray(profile.DeveloperCertificates) || profile.DeveloperCertificates.length === 0) {
    throw new Error('프로비저닝 프로필에 배포 인증서가 없습니다.');
  }
  return { uuid, teamId, bundleId, expiresAt: expiry.toISOString() };
}

export function storeExportOptions({ uuid, teamId, bundleId }) {
  return {
    method: 'app-store-connect', destination: 'export', teamID: teamId,
    signingStyle: 'manual', signingCertificate: 'Apple Distribution',
    provisioningProfiles: { [bundleId]: uuid },
    manageAppVersionAndBuildNumber: false, uploadSymbols: true, stripSwiftSymbols: true,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [profilePath, optionsPath, metadataPath] = process.argv.slice(2);
  try {
    if (!profilePath || !optionsPath || !metadataPath) throw new Error('프로필·내보내기 설정·검사 결과 경로가 필요합니다.');
    const profile = plist.parse(await readFile(profilePath, 'utf8'));
    const metadata = validateStoreProfile(profile, { teamId: process.env.SCYL_APPLE_TEAM_ID });
    await writeFile(optionsPath, plist.build(storeExportOptions(metadata)), { mode: 0o600 });
    await writeFile(metadataPath, JSON.stringify(metadata), { mode: 0o600 });
    console.log('App Store 프로비저닝 프로필의 팀·앱 식별자·유효기간을 확인했습니다.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
