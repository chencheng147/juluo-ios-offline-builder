import fs from 'node:fs';
import { createDecipheriv } from 'node:crypto';

try {
  const [input, output, ...extra] = process.argv.slice(2);
  const key = process.env.ANDROID_BASE_APK_KEY;
  if (!input || !output || extra.length || !/^[a-f0-9]{64}$/.test(key ?? '')) throw Error();
  const encrypted = fs.readFileSync(input);
  if (encrypted.length <= 28) throw Error();
  const cipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), encrypted.subarray(0, 12));
  cipher.setAuthTag(encrypted.subarray(12, 28));
  const plaintext = Buffer.concat([cipher.update(encrypted.subarray(28)), cipher.final()]);
  fs.writeFileSync(output, plaintext, { flag: 'wx', mode: 0o600 });
  console.log('Base APK authenticated and decrypted');
} catch {
  console.error('BASE_APK_DECRYPTION_FAILED');
  process.exitCode = 2;
}
