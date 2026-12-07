/**
 * Unit Tests for AES-256-GCM Encryption with APP_MASTER_KEY
 */

process.env.NODE_ENV = 'test';

import { encrypt, decrypt, getMasterKey, rotateCiphertext } from '../src/utils/encryption';
import crypto from 'crypto';

let passed = 0;
let failed = 0;

function assert(condition: boolean, desc: string) {
  if (condition) {
    console.log(`  ✓ ${desc}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${desc}`);
    failed++;
  }
}

async function runTests() {
  console.log('============================================================');
  console.log('AES-256-GCM (APP_MASTER_KEY) Unit Tests');
  console.log('============================================================');

  // 1. Basic Key Generation
  const masterKey = getMasterKey();
  assert(masterKey.length === 32, 'Master key resolves to exactly 32 bytes');

  // 2. Round-trip Encryption & Decryption
  const testAadhaar = '548912345678';
  const encResult = encrypt(testAadhaar);
  assert(encResult.packed.startsWith('v2:') && encResult.packed.split(':').length === 5, 'Packed format contains v2:keyId:iv:tag:ciphertext');
  assert(encResult.ciphertext !== testAadhaar, 'Ciphertext is not plaintext');

  const decrypted = decrypt(encResult.packed);
  assert(decrypted === testAadhaar, 'Decrypted packed string matches original plaintext');

  const decryptedFromParts = decrypt({
    iv: encResult.iv,
    tag: encResult.tag,
    ciphertext: encResult.ciphertext,
  });
  assert(decryptedFromParts === testAadhaar, 'Decrypted from parts object matches original plaintext');

  // 3. Random IV Uniqueness
  const enc1 = encrypt(testAadhaar);
  const enc2 = encrypt(testAadhaar);
  assert(enc1.iv !== enc2.iv, 'Two encryptions of identical plaintext produce distinct IVs');
  assert(enc1.ciphertext !== enc2.ciphertext, 'Two encryptions of identical plaintext produce distinct ciphertexts');

  // 4. Tamper Resistance (GCM auth tag verification)
  let tamperedCaught = false;
  try {
    // Change last char of ciphertext
    const tamperedCipher = encResult.ciphertext.slice(0, -2) + (encResult.ciphertext.slice(-2) === 'aa' ? 'bb' : 'aa');
    decrypt({
      iv: encResult.iv,
      tag: encResult.tag,
      ciphertext: tamperedCipher,
    });
  } catch (err) {
    tamperedCaught = true;
  }
  assert(tamperedCaught, 'Tampered ciphertext fails auth tag verification');

  // 5. Tampered Tag Resistance
  let tamperedTagCaught = false;
  try {
    const tamperedTag = encResult.tag.slice(0, -2) + (encResult.tag.slice(-2) === '00' ? '11' : '00');
    decrypt({
      iv: encResult.iv,
      tag: tamperedTag,
      ciphertext: encResult.ciphertext,
    });
  } catch (err) {
    tamperedTagCaught = true;
  }
  assert(tamperedTagCaught, 'Tampered auth tag is rejected by decipher');

  // 6. Unicode and Special Characters (Devanagari names, symbols)
  const unicodeSample = 'आदरणीय प्रधानाचार्य महोदय 🎓 School ERP 100% Secure!';
  const encUnicode = encrypt(unicodeSample);
  const decUnicode = decrypt(encUnicode.packed);
  assert(decUnicode === unicodeSample, 'Unicode and Devanagari text correctly round-tripped');

  // 7. Large payload (Secrets, JSON tokens)
  const secretPayload = JSON.stringify({
    razorpay_key_secret: 'sec_test_1234567890abcdef',
    google_tokens: { access: 'ya29.xyz', refresh: '1//abc' },
  });
  const encSecret = encrypt(secretPayload);
  const decSecret = decrypt(encSecret.packed);
  assert(decSecret === secretPayload, 'JSON and API secrets payload round-trip preserved');

  // 8. Production missing / invalid APP_MASTER_KEY fails closed + legacy key rotation
  const prevEnv = process.env.NODE_ENV;
  const prevMasterKey = process.env.APP_MASTER_KEY;
  const prevPrevKey = process.env.APP_MASTER_KEY_PREVIOUS;
  try {
    process.env.NODE_ENV = 'production';
    delete process.env.APP_MASTER_KEY;
    let missingThrew = false;
    try {
      getMasterKey();
    } catch {
      missingThrew = true;
    }
    assert(missingThrew, 'Production fails closed when APP_MASTER_KEY is missing');

    process.env.APP_MASTER_KEY = Buffer.from('too-short').toString('base64');
    let shortThrew = false;
    try {
      getMasterKey();
    } catch {
      shortThrew = true;
    }
    assert(shortThrew, 'Rejects APP_MASTER_KEY shorter than 32 bytes');

    // Legacy 3-part iv:tag:ciphertext + APP_MASTER_KEY_PREVIOUS rotation check
    const legacyKey = crypto.randomBytes(32);
    const newKey = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', legacyKey, iv);
    const ct = Buffer.concat([cipher.update('legacy-secret-value', 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const legacyPacked = `${iv.toString('hex')}:${tag.toString('hex')}:${ct.toString('hex')}`;

    process.env.APP_MASTER_KEY = newKey.toString('base64');
    process.env.APP_MASTER_KEY_PREVIOUS = legacyKey.toString('base64');
    assert(decrypt(legacyPacked) === 'legacy-secret-value', 'Decrypts legacy ciphertext via APP_MASTER_KEY_PREVIOUS');
    const rotated = rotateCiphertext(legacyPacked);
    delete process.env.APP_MASTER_KEY_PREVIOUS;
    assert(decrypt(rotated.packed) === 'legacy-secret-value', 'Rotated v2 ciphertext decrypts with active key alone');
  } finally {
    process.env.NODE_ENV = prevEnv;
    if (prevMasterKey !== undefined) process.env.APP_MASTER_KEY = prevMasterKey;
    else delete process.env.APP_MASTER_KEY;
    if (prevPrevKey !== undefined) process.env.APP_MASTER_KEY_PREVIOUS = prevPrevKey;
    else delete process.env.APP_MASTER_KEY_PREVIOUS;
  }

  console.log('============================================================');
  console.log(`Results: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Test execution error:', err);
  process.exit(1);
});
