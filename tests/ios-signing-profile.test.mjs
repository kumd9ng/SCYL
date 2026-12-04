import test from 'node:test';
import assert from 'node:assert/strict';
import { validateStoreProfile, storeExportOptions } from '../scripts/ios-signing-profile.mjs';

const teamId = 'TESTTEAM01';
const now = new Date('2026-12-04T00:00:00Z');
function profile() {
  return {
    UUID: '12345678-1234-1234-1234-123456789abc',
    TeamIdentifier: [teamId], ApplicationIdentifierPrefix: ['OLDPREFIX1'], Platform: ['iOS'],
    ExpirationDate: new Date('2027-12-04T00:00:00Z'),
    DeveloperCertificates: [Buffer.from('fixture-only-not-a-certificate')],
    Entitlements: {
      'com.apple.developer.team-identifier': teamId,
      'application-identifier': 'OLDPREFIX1.com.scyl.app', 'get-task-allow': false,
    },
  };
}
const validate = value => validateStoreProfile(value, { teamId, now });
test('App Store profile accepts an explicit legacy prefix and preserves the build number', () => {
  const options = storeExportOptions(validate(profile()));
  assert.equal(options.method, 'app-store-connect');
  assert.equal(options.manageAppVersionAndBuildNumber, false);
  assert.equal(options.provisioningProfiles['com.scyl.app'], profile().UUID);
});
test('expired profiles are rejected before signing', () => {
  assert.throws(() => validate({ ...profile(), ExpirationDate: now }), /만료/);
});
test('other accounts and other apps cannot sign SCYL accidentally', () => {
  assert.throws(() => validate({ ...profile(), TeamIdentifier: ['OTHERTEAM1'] }), /팀/);
  const other = profile(); other.Entitlements['application-identifier'] = 'OLDPREFIX1.com.other.app';
  assert.throws(() => validate(other), /Bundle ID/);
});
test('development, Ad Hoc, and enterprise profiles are rejected', () => {
  for (const changed of [{ ProvisionedDevices: ['device'] }, { ProvisionsAllDevices: true }]) {
    assert.throws(() => validate({ ...profile(), ...changed }), /App Store/);
  }
  const development = profile(); development.Entitlements['get-task-allow'] = true;
  assert.throws(() => validate(development), /App Store/);
});
test('wildcard profiles, wrong platforms, and missing certificates are rejected', () => {
  const wildcard = profile(); wildcard.Entitlements['application-identifier'] = 'OLDPREFIX1.*';
  assert.throws(() => validate(wildcard), /Bundle ID/);
  assert.throws(() => validate({ ...profile(), Platform: ['OSX'] }), /iOS/);
  assert.throws(() => validate({ ...profile(), DeveloperCertificates: [] }), /인증서/);
});
test('profile UUID cannot escape the provisioning directory', () => {
  assert.throws(() => validate({ ...profile(), UUID: '../../wrong' }), /UUID/);
});
