/**
 * AES-256-GCM encryption for secrets at rest. Key derived from INVENTORY_SECRET via HKDF.
 * Ciphertext format: v1:<iv b64>:<tag b64>:<data b64>
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, createHash } from 'node:crypto';

export class SecretBox {
  private key: Buffer;
  /** short fingerprint of the key so we can detect a changed INVENTORY_SECRET */
  readonly fingerprint: string;

  constructor(secret: string) {
    this.key = Buffer.from(hkdfSync('sha256', secret, 'inventory-settings', 'aes-256-gcm', 32));
    this.fingerprint = createHash('sha256').update(this.key).digest('hex').slice(0, 16);
  }

  encrypt(plain: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${data.toString('base64')}`;
  }

  decrypt(cipherText: string): string {
    const [v, ivB, tagB, dataB] = cipherText.split(':');
    if (v !== 'v1' || !ivB || !tagB || !dataB) throw new Error('bad ciphertext');
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(ivB, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(dataB, 'base64')), decipher.final()]).toString('utf8');
  }
}
