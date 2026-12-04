import { createPrivateKey, sign, randomUUID } from 'node:crypto';
import { open, lstat, realpath, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { validateAppleMusicDeveloperToken } from './apple-music-config.mjs';

export const MAX_TOKEN_LIFETIME_SECONDS = 15_777_000;
export const DEFAULT_TOKEN_LIFETIME_SECONDS = 30 * 24 * 60 * 60;
const PROJECT_ROOT = fileURLToPath(new URL('../', import.meta.url));
const ID = /^[A-Z0-9]{10}$/;
const fail = code => { throw Object.assign(new Error(code), { code }); };
const inside = (parent, child) => { const relative = path.relative(parent, child); return !relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)); };

function tokenParameters({ teamId, keyId, lifetimeSeconds = DEFAULT_TOKEN_LIFETIME_SECONDS, origins = [], now = Math.floor(Date.now() / 1000) }) {
  if (typeof teamId !== 'string' || typeof keyId !== 'string' || !ID.test(teamId) || !ID.test(keyId)) fail('INVALID_IDENTIFIER');
  if (!Number.isSafeInteger(now) || now <= 0 || !Number.isSafeInteger(lifetimeSeconds)
    || lifetimeSeconds < 300 || lifetimeSeconds > MAX_TOKEN_LIFETIME_SECONDS || !Number.isSafeInteger(now + lifetimeSeconds)) fail('INVALID_LIFETIME');
  if (!Array.isArray(origins) || origins.length > 20) fail('INVALID_ORIGIN');
  const accepted = [...new Set(origins.map(value => {
    try {
      const url = new URL(value);
      if (typeof value !== 'string' || url.protocol !== 'https:' || url.origin !== value || url.username || url.password) fail('INVALID_ORIGIN');
      return url.origin;
    } catch { fail('INVALID_ORIGIN'); }
  }))];
  return { teamId, keyId, lifetimeSeconds, origins: accepted, now };
}

/** Pure signer. Never logs key material or token contents. No network calls. */
export function generateAppleMusicDeveloperToken(options = {}) {
  const { teamId, keyId, lifetimeSeconds, origins, now } = tokenParameters(options);
  let key;
  try { key = createPrivateKey(options.privateKey); } catch { fail('INVALID_PRIVATE_KEY'); }
  if (key.type !== 'private' || key.asymmetricKeyType !== 'ec'
    || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') fail('INVALID_KEY_CURVE');
  const header = { alg: 'ES256', kid: keyId };
  const claims = { iss: teamId, iat: now, exp: now + lifetimeSeconds, ...(origins.length ? { origin: origins } : {}) };
  const encode = value => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  const input = encode(header) + '.' + encode(claims);
  let signature;
  try { signature = sign('sha256', Buffer.from(input), { key, dsaEncoding: 'ieee-p1363' }); }
  catch { fail('SIGNING_FAILED'); }
  if (signature.byteLength !== 64) fail('SIGNING_FAILED');
  const token = input + '.' + signature.toString('base64url');
  validateAppleMusicDeveloperToken(token, { now });
  return { token, expiresAt: claims.exp };
}

async function externalPath(filename, { output = false } = {}) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename)) fail('ABSOLUTE_PATH_REQUIRED');
  const basename = path.basename(filename);
  // Reject Windows device names and alternate data streams, even on POSIX tests.
  if (/[<>:"|?*\u0000-\u001f]/.test(basename) || /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i.test(basename)) fail('UNSAFE_OUTPUT');
  let resolved;
  try { resolved = output ? path.join(await realpath(path.dirname(filename)), path.basename(filename)) : await realpath(filename); }
  catch { fail(output ? 'OUTPUT_DIRECTORY_UNAVAILABLE' : 'KEY_FILE_UNAVAILABLE'); }
  // The private key and generated bearer must not be added to source/bundles.
  if (inside(await realpath(PROJECT_ROOT), resolved)) fail('PROJECT_PATH_DENIED');
  return resolved;
}

async function inspectOutput(filename) {
  try {
    const info = await lstat(filename);
    if (!info.isFile() || info.isSymbolicLink()) fail('UNSAFE_OUTPUT');
    return info;
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function writeTokenFile(filename, content, overwrite) {
  const prior = await inspectOutput(filename);
  if (prior && !overwrite) fail('OUTPUT_EXISTS');
  if (!overwrite) {
    let handle;
    try { handle = await open(filename, 'wx', 0o600); }
    catch (error) { fail(error.code === 'EEXIST' ? 'OUTPUT_EXISTS' : 'OUTPUT_WRITE_FAILED'); }
    let complete = false;
    try { await handle.writeFile(content, 'utf8'); await handle.sync(); complete = true; }
    finally { await handle.close(); if (!complete) await unlink(filename).catch(() => {}); }
    return;
  }
  const temporary = path.join(path.dirname(filename), '.' + path.basename(filename) + '.' + randomUUID() + '.tmp');
  let created = false;
  try {
    const handle = await open(temporary, 'wx', 0o600); created = true;
    try { await handle.writeFile(content, 'utf8'); await handle.sync(); } finally { await handle.close(); }
    const current = await inspectOutput(filename);
    if (Boolean(prior) !== Boolean(current) || prior && (prior.ino !== current.ino || prior.dev !== current.dev
      || prior.size !== current.size || prior.mtimeMs !== current.mtimeMs)) fail('OUTPUT_CHANGED');
    await rename(temporary, filename); created = false;
  } finally { if (created) await unlink(temporary).catch(() => {}); }
}

/** Reads only the caller's explicit external .p8 file and emits a token file. */
export async function writeAppleMusicDeveloperToken({ privateKeyPath, outputPath, overwrite = false, ...options } = {}) {
  tokenParameters(options);
  if (typeof overwrite !== 'boolean') fail('INVALID_ARGUMENT');
  if (typeof privateKeyPath !== 'string' || path.extname(privateKeyPath).toLowerCase() !== '.p8') fail('P8_FILE_REQUIRED');
  if (typeof outputPath !== 'string' || path.extname(outputPath).toLowerCase() !== '.token') fail('TOKEN_FILE_REQUIRED');
  const keyFile = await externalPath(privateKeyPath), outputFile = await externalPath(outputPath, { output: true });
  if (keyFile === outputFile) fail('UNSAFE_OUTPUT');
  // Reject symlinks/hard links to the signing key before any output mutation.
  const outputInfo = await inspectOutput(outputFile);
  if (outputInfo && !overwrite) fail('OUTPUT_EXISTS');
  let handle;
  try { handle = await open(keyFile, 'r'); } catch { fail('KEY_FILE_UNAVAILABLE'); }
  let keyBytes;
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size < 32 || info.size > 16_384) fail('INVALID_KEY_FILE');
    if (outputInfo && info.ino === outputInfo.ino && info.dev === outputInfo.dev) fail('UNSAFE_OUTPUT');
    // Bound the read as well as stat: a concurrently grown file must not cause
    // unbounded memory allocation or accidental loading of unrelated material.
    const buffer = Buffer.alloc(16_385); let length = 0;
    try {
      while (length < buffer.byteLength) {
        const { bytesRead } = await handle.read(buffer, length, buffer.byteLength - length, null);
        if (!bytesRead) break; length += bytesRead;
      }
      if (length > 16_384) fail('INVALID_KEY_FILE');
      keyBytes = Buffer.from(buffer.subarray(0, length));
    } finally { buffer.fill(0); }
  } finally { await handle.close(); }
  let signed;
  try { signed = generateAppleMusicDeveloperToken({ ...options, privateKey: keyBytes }); }
  finally { keyBytes?.fill(0); }
  await writeTokenFile(outputFile, signed.token + '\n', overwrite);
  // Only non-secret metadata leaves the file-writing API.
  return { outputPath: outputFile, expiresAt: signed.expiresAt };
}

export function parseTokenArguments(argv) {
  const options = { origins: [] }, seen = new Set();
  const names = { '--private-key': 'privateKeyPath', '--team-id': 'teamId', '--key-id': 'keyId', '--output': 'outputPath', '--lifetime-seconds': 'lifetimeSeconds' };
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i];
    if (name === '--overwrite') { if (seen.has(name)) fail('INVALID_ARGUMENT'); options.overwrite = true; seen.add(name); continue; }
    if (name === '--origin') { if (!argv[i + 1] || argv[i + 1].startsWith('--')) fail('INVALID_ARGUMENT'); options.origins.push(argv[++i]); continue; }
    if (!names[name] || seen.has(name) || !argv[i + 1] || argv[i + 1].startsWith('--')) fail('INVALID_ARGUMENT');
    seen.add(name); const value = argv[++i];
    options[names[name]] = name === '--lifetime-seconds' && /^\d+$/.test(value) ? Number(value) : value;
  }
  return options;
}

const messages = {
  INVALID_IDENTIFIER: 'Team ID와 Key ID는 각각 대문자 영문·숫자 10자리여야 합니다.',
  INVALID_LIFETIME: '토큰 수명은 300초 이상, 15,777,000초 이하여야 합니다.',
  INVALID_ORIGIN: '허용 출처에는 경로 없는 HTTPS origin을 입력해 주세요.',
  INVALID_PRIVATE_KEY: '개인키를 읽지 못했습니다. Apple에서 받은 암호화되지 않은 MusicKit .p8 키를 확인해 주세요.',
  INVALID_KEY_CURVE: 'MusicKit 키는 EC P-256 개인키여야 합니다.',
  ABSOLUTE_PATH_REQUIRED: '키와 출력 파일은 절대 경로로 지정해 주세요.',
  KEY_FILE_UNAVAILABLE: '지정한 개인키 파일을 열 수 없습니다.',
  OUTPUT_DIRECTORY_UNAVAILABLE: '출력 폴더가 없습니다. 접근 권한을 제한한 외부 폴더를 먼저 준비해 주세요.',
  PROJECT_PATH_DENIED: '개인키와 토큰 파일은 프로젝트 밖에 보관해 주세요.',
  P8_FILE_REQUIRED: '외부 .p8 개인키 파일 경로를 지정해 주세요.',
  TOKEN_FILE_REQUIRED: '출력은 외부 .token 파일 경로로 지정해 주세요.',
  INVALID_KEY_FILE: '개인키 파일의 종류 또는 크기가 올바르지 않습니다.',
  OUTPUT_EXISTS: '출력 파일이 이미 있습니다. 교체하려면 --overwrite를 명시해 주세요.',
  UNSAFE_OUTPUT: '출력 경로가 일반 파일이 아니거나 개인키와 연결되어 있어 중단했습니다.',
  OUTPUT_CHANGED: '작업 중 출력 파일이 변경되어 교체를 중단했습니다.',
  INVALID_ARGUMENT: '실행 인자를 확인해 주세요. --help로 사용법을 볼 수 있습니다.',
};

export async function runTokenCli(argv, { stdout = process.stdout, stderr = process.stderr } = {}) {
  if (argv.length === 1 && argv[0] === '--help') {
    stdout.write('사용법: node scripts/apple-music-token.mjs --private-key <외부 절대경로.p8> --team-id <10자리> --key-id <10자리> --output <외부 절대경로.token> [--origin https://서비스주소] [--lifetime-seconds 2592000] [--overwrite]\n토큰이나 개인키는 화면에 출력하지 않습니다. 기본 수명은 30일입니다.\n'); return 0;
  }
  try {
    const result = await writeAppleMusicDeveloperToken(parseTokenArguments(argv));
    stdout.write(`Apple Music 개발자 토큰 파일을 저장했습니다. 만료: ${new Date(result.expiresAt * 1000).toISOString()}\n`);
    return 0;
  } catch (error) {
    stderr.write((messages[error?.code] ?? '토큰 파일 생성에 실패했습니다. 키 형식·출력 폴더 권한을 확인해 주세요.') + '\n');
    return 1;
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) process.exitCode = await runTokenCli(process.argv.slice(2));
