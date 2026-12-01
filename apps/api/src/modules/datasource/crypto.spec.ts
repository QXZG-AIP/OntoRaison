import {
  decryptCredential,
  encryptCredential,
  isEncryptedCredential,
  redactSecrets,
  resetDatasourceKeyCache,
} from './crypto';

describe('datasource crypto', () => {
  const previousKey = process.env.DATASOURCE_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.DATASOURCE_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    resetDatasourceKeyCache();
  });

  afterAll(() => {
    if (previousKey == null) {
      delete process.env.DATASOURCE_ENCRYPTION_KEY;
    } else {
      process.env.DATASOURCE_ENCRYPTION_KEY = previousKey;
    }
    resetDatasourceKeyCache();
  });

  it('round-trips AES-256-GCM credentials', async () => {
    const ciphertext = await encryptCredential('s3cret!');
    expect(isEncryptedCredential(ciphertext)).toBe(true);
    await expect(decryptCredential(ciphertext)).resolves.toBe('s3cret!');
  });

  it('redacts password-like fragments', () => {
    expect(redactSecrets('password=hunter2 failed')).toContain('******');
    expect(redactSecrets('postgres://u:secret@host/db')).toContain('******');
  });
});
