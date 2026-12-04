import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { mkdtemp, readFile, writeFile, lstat, rm, link, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { generateAppleMusicDeveloperToken, writeAppleMusicDeveloperToken, runTokenCli, MAX_TOKEN_LIFETIME_SECONDS } from '../scripts/apple-music-token.mjs';
import { validateAppleMusicDeveloperToken } from '../scripts/apple-music-config.mjs';

const keypair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const privateKey = keypair.privateKey.export({ type: 'pkcs8', format: 'pem' });
const parameters = { privateKey, teamId: 'TEAM123456', keyId: 'KEY1234567', now: 1_800_000_000 };
async function files(run) {
  const dir = await mkdtemp(path.join(tmpdir(), 'scyl-musickit-test-'));
  try {
    const privateKeyPath = path.join(dir, 'synthetic.p8'), outputPath = path.join(dir, 'developer.token');
    await writeFile(privateKeyPath, privateKey, { mode: 0o600 });
    return await run({ dir, privateKeyPath, outputPath });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

test('ES256 토큰은 P-256 공개키로 실제 서명 검증되며 기존 빌드 검사기를 통과한다', () => {
  const { token, expiresAt } = generateAppleMusicDeveloperToken({ ...parameters, origins: ['https://scyl.example.test', 'https://scyl.example.test'] });
  const [header, payload, signature] = token.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), { alg: 'ES256', kid: parameters.keyId });
  const claims = JSON.parse(Buffer.from(payload, 'base64url'));
  assert.equal(claims.iss, parameters.teamId); assert.equal(claims.iat, parameters.now); assert.equal(claims.exp, expiresAt);
  assert.deepEqual(claims.origin, ['https://scyl.example.test']);
  const signatureBytes = Buffer.from(signature, 'base64url'); assert.equal(signatureBytes.length, 64);
  assert.equal(verify('sha256', Buffer.from(header + '.' + payload), { key: keypair.publicKey, dsaEncoding: 'ieee-p1363' }, signatureBytes), true);
  assert.equal(verify('sha256', Buffer.from(header + '.' + payload + 'tampered'), { key: keypair.publicKey, dsaEncoding: 'ieee-p1363' }, signatureBytes), false);
  assert.deepEqual(validateAppleMusicDeveloperToken(token, { now: parameters.now }), { expiresAt });
});

test('최대 6개월 경계는 허용하고 잘못된 ID·수명·시간·Origin을 거절한다', () => {
  assert.equal(generateAppleMusicDeveloperToken({ ...parameters, lifetimeSeconds: MAX_TOKEN_LIFETIME_SECONDS }).expiresAt, parameters.now + MAX_TOKEN_LIFETIME_SECONDS);
  for (const invalid of [
    { teamId: 'too-short' }, { keyId: 'key1234567' }, { teamId: 'TEAM1234567' }, { teamId: ' TEAM12345' }, { teamId: 1234567890 },
    { lifetimeSeconds: MAX_TOKEN_LIFETIME_SECONDS + 1 }, { lifetimeSeconds: 299 }, { lifetimeSeconds: 300.5 }, { lifetimeSeconds: '3600' },
    { now: NaN }, { now: -1 }, { now: 100.5 },
    { origins: ['http://app.test'] }, { origins: ['https://app.test/'] }, { origins: ['https://user:secret@app.test'] },
    { origins: ['https://app.test/path'] }, { origins: ['*'] }, { origins: 'https://app.test' },
  ]) assert.throws(() => generateAppleMusicDeveloperToken({ ...parameters, ...invalid }));
});

test('RSA·다른 EC 곡선·공개키·손상 키로는 서명하지 않는다', () => {
  for (const invalid of [
    generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
    generateKeyPairSync('ec', { namedCurve: 'secp384r1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }),
    keypair.publicKey.export({ type: 'spki', format: 'pem' }), 'SECRET_INVALID_KEY',
  ]) assert.throws(() => generateAppleMusicDeveloperToken({ ...parameters, privateKey: invalid }), error => !error.message.includes('SECRET'));
});

test('외부 파일 출력은 토큰만 기록하고 반환값에는 키·토큰을 넣지 않는다', async () => files(async paths => {
  const result = await writeAppleMusicDeveloperToken({ ...parameters, ...paths });
  const token = (await readFile(paths.outputPath, 'utf8')).trim();
  assert.deepEqual(Object.keys(result).sort(), ['expiresAt', 'outputPath']);
  assert.equal(token.split('.').length, 3); assert.equal(token.includes('PRIVATE KEY'), false);
  assert.equal((await readFile(paths.privateKeyPath, 'utf8')), privateKey);
  validateAppleMusicDeveloperToken(token, { now: parameters.now });
  if (process.platform !== 'win32') assert.equal((await lstat(paths.outputPath)).mode & 0o777, 0o600);
}));

test('기존 출력은 기본 보존하고 --overwrite에 해당하는 명시옵션만 교체한다', async () => files(async paths => {
  await writeFile(paths.outputPath, 'existing-token');
  await assert.rejects(writeAppleMusicDeveloperToken({ ...parameters, ...paths }), { code: 'OUTPUT_EXISTS' });
  assert.equal(await readFile(paths.outputPath, 'utf8'), 'existing-token');
  await writeAppleMusicDeveloperToken({ ...parameters, ...paths, overwrite: true });
  assert.notEqual(await readFile(paths.outputPath, 'utf8'), 'existing-token');
}));

test('출력 링크로 개인키 덮어쓰기를 유도할 수 없다', async () => files(async paths => {
  await link(paths.privateKeyPath, paths.outputPath);
  await assert.rejects(writeAppleMusicDeveloperToken({ ...parameters, ...paths, overwrite: true }), { code: 'UNSAFE_OUTPUT' });
  assert.equal(await readFile(paths.privateKeyPath, 'utf8'), privateKey);
}));

test('출력 심볼릭 링크와 프로젝트 내부 경로는 거절한다', async t => files(async paths => {
  const projectOutput = fileURLToPath(new URL('../blocked-developer.token', import.meta.url));
  await assert.rejects(writeAppleMusicDeveloperToken({ ...parameters, ...paths, outputPath: projectOutput }), { code: 'PROJECT_PATH_DENIED' });
  try { await symlink(paths.privateKeyPath, paths.outputPath); }
  catch (error) { if (error.code === 'EPERM') { t.diagnostic('현재 Windows 계정의 심볼릭 링크 권한이 없어 링크 항목만 생략'); return; } throw error; }
  await assert.rejects(writeAppleMusicDeveloperToken({ ...parameters, ...paths, overwrite: true }), { code: 'UNSAFE_OUTPUT' });
  assert.equal(await readFile(paths.privateKeyPath, 'utf8'), privateKey);
}));

test('잘못된 경로·크기·파일유형은 출력 파일을 만들지 않는다', async () => files(async paths => {
  for (const change of [ { privateKeyPath: 'relative.p8' }, { outputPath: 'relative.token' }, { outputPath: path.join(paths.dir, '.env.local') }, { privateKeyPath: path.join(paths.dir, 'missing.p8') },
    { outputPath: path.join(paths.dir, 'NUL.token') }, { outputPath: path.join(paths.dir, 'synthetic.p8:alternate.token') } ]) {
    await assert.rejects(writeAppleMusicDeveloperToken({ ...parameters, ...paths, ...change }));
  }
  await writeFile(paths.privateKeyPath, 'x'.repeat(16_385));
  await assert.rejects(writeAppleMusicDeveloperToken({ ...parameters, ...paths }), { code: 'INVALID_KEY_FILE' });
  await assert.rejects(lstat(paths.outputPath), { code: 'ENOENT' });
}));

test('동시 기본 출력 중 하나만 성공하고 다른 작업 파일을 지우지 않는다', async () => files(async paths => {
  const outcomes = await Promise.allSettled([writeAppleMusicDeveloperToken({ ...parameters, ...paths }), writeAppleMusicDeveloperToken({ ...parameters, ...paths })]);
  assert.equal(outcomes.filter(value => value.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(value => value.status === 'rejected').reason.code, 'OUTPUT_EXISTS');
  validateAppleMusicDeveloperToken((await readFile(paths.outputPath, 'utf8')).trim(), { now: parameters.now });
}));

test('CLI 성공·오류 출력에 개인키·개발자 토큰·민감한 인자값을 노출하지 않는다', async () => files(async paths => {
  const output = [], stdout = { write: value => output.push(value) }, stderr = stdout;
  const args = ['--private-key', paths.privateKeyPath, '--team-id', parameters.teamId, '--key-id', parameters.keyId, '--output', paths.outputPath];
  assert.equal(await runTokenCli(args, { stdout, stderr }), 0);
  const token = (await readFile(paths.outputPath, 'utf8')).trim();
  assert.equal(output.join('').includes(token), false); assert.equal(output.join('').includes(privateKey), false);
  assert.equal(await runTokenCli(['--private-key', 'SECRET_ARGUMENT', '--unexpected', 'SECRET_TOKEN'], { stdout, stderr }), 1);
  assert.equal(output.join('').includes('SECRET'), false);
  const processResult = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/apple-music-token.mjs', import.meta.url)), '--help'], { encoding: 'utf8' });
  assert.equal(processResult.status, 0); assert.match(processResult.stdout, /사용법/); assert.equal(processResult.stderr, '');
}));
