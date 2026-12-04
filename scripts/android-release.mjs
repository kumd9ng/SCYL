import { createHash, X509Certificate } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readAccountBuildConfig } from './account-config.mjs';

const rootUrl = new URL('../', import.meta.url);
const root = fileURLToPath(rootUrl);
const required = ['SCYL_ANDROID_KEYSTORE_PATH', 'SCYL_ANDROID_KEYSTORE_PASSWORD', 'SCYL_ANDROID_KEY_ALIAS', 'SCYL_ANDROID_KEY_PASSWORD'];
const tool = name => process.env.JAVA_HOME
  ? path.join(process.env.JAVA_HOME, 'bin', name + (process.platform === 'win32' ? '.exe' : ''))
  : name;
function run(name, args) {
  const result = spawnSync(tool(name), args, { encoding: null, windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
  // Tool output may contain certificate or account details. Do not echo it on failure.
  if (result.error || result.status !== 0) throw new Error(`${name} 검증 실패 (종료 코드 ${result.status ?? '실행 불가'}). 서명 설정을 확인하세요.`);
  return result.stdout;
}

try {
  if (required.some(name => !process.env[name]?.trim())) throw new Error('출시 업로드키 설정 4개가 모두 필요합니다. 디버그 키로 대체하지 않습니다.');
  const keyPath = await realpath(process.env.SCYL_ANDROID_KEYSTORE_PATH);
  const relative = path.relative(root, keyPath);
  if (!relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) throw new Error('업로드키는 공개 소스 저장소 밖에 보관해야 합니다.');
  if (!(await readAccountBuildConfig(rootUrl))) throw new Error('출시 빌드에는 MEOW·SCYL 공통 회원 인증 설정이 필요합니다.');
  const gradle = await readFile(new URL('../android/app/build.gradle', import.meta.url), 'utf8');
  const variables = await readFile(new URL('../android/variables.gradle', import.meta.url), 'utf8');
  const capacitor = JSON.parse(await readFile(new URL('../capacitor.config.json', import.meta.url), 'utf8'));
  const appId = gradle.match(/applicationId\s+"([^"]+)"/)?.[1];
  const versionCode = Number(gradle.match(/versionCode\s+(\d+)/)?.[1]);
  const versionName = gradle.match(/versionName\s+"([^"]+)"/)?.[1];
  const targetSdk = Number(variables.match(/targetSdkVersion\s*=\s*(\d+)/)?.[1]);
  if (!appId || appId !== capacitor.appId || !Number.isSafeInteger(versionCode) || versionCode < 1 || !versionName || targetSdk < 36) {
    throw new Error('앱 ID·버전·대상 Android API 설정이 출시 조건과 맞지 않습니다.');
  }
  const keyArgs = ['-keystore', keyPath, '-alias', process.env.SCYL_ANDROID_KEY_ALIAS, '-storepass:env', 'SCYL_ANDROID_KEYSTORE_PASSWORD'];
  const entry = run('keytool', ['-J-Duser.language=en', '-list', '-v', ...keyArgs]).toString('utf8');
  if (!entry.includes('PrivateKeyEntry') || /CN=Android Debug/i.test(entry)) throw new Error('유효한 출시용 개인 업로드키가 필요합니다. Android 디버그 인증서는 허용하지 않습니다.');
  const cert = new X509Certificate(run('keytool', ['-exportcert', ...keyArgs]));
  if (Date.parse(cert.validTo) < Date.now() + 365 * 24 * 60 * 60 * 1000) throw new Error('업로드키 인증서의 남은 유효기간이 1년 미만입니다.');
  const fingerprint = createHash('sha256').update(cert.raw).digest('hex');
  const bundleIndex = process.argv.indexOf('--bundle');
  let bundle;
  if (bundleIndex !== -1) {
    if (!process.argv[bundleIndex + 1]) throw new Error('--bundle 뒤에 AAB 파일 경로가 필요합니다.');
    bundle = await realpath(process.argv[bundleIndex + 1]);
    if (path.extname(bundle).toLowerCase() !== '.aab') throw new Error('검증 대상은 Android App Bundle(.aab)이어야 합니다.');
    run('java', [fileURLToPath(new URL('./VerifyAndroidBundle.java', import.meta.url)), bundle, fingerprint]);
  }
  console.log(JSON.stringify({ appId, versionName, versionCode, targetSdk, uploadCertificateSha256: fingerprint,
    signingConfigured: true, accountConfigured: true, bundleVerified: Boolean(bundle),
    ...(bundle ? { bundle, bundleSha256: createHash('sha256').update(await readFile(bundle)).digest('hex') } : {}) }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
