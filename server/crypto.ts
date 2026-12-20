import crypto from 'node:crypto'

export interface EnvelopeEncryptedPayload {
  ciphertext: Buffer
  iv: Buffer
  authTag: Buffer
  wrappedDek: Buffer
  dekIv: Buffer
  dekAuthTag: Buffer
  kmsKeyVersion: string
}

export interface Keyring {
  activeVersion: string
  keysByVersion: Map<string, Buffer>
}

export function parseBase64Key32(raw: string, label: string): Buffer {
  const buf = Buffer.from(raw.trim(), 'base64')
  if (buf.length !== 32) {
    throw new Error(`${label} must decode to exactly 32 bytes (256-bit AES key).`)
  }
  return buf
}

export function loadKeyringFromEnv(env: NodeJS.ProcessEnv = process.env): Keyring | null {
  const rawActive = env.TOKENTRIM_ENCRYPTION_KEY?.trim()
  if (!rawActive) return null

  const activeVersion = env.TOKENTRIM_ENCRYPTION_KEY_VERSION?.trim() || 'v1'
  const keysByVersion = new Map<string, Buffer>()
  keysByVersion.set(activeVersion, parseBase64Key32(rawActive, 'TOKENTRIM_ENCRYPTION_KEY'))

  const previousRaw = env.TOKENTRIM_PREVIOUS_ENCRYPTION_KEYS?.trim()
  if (previousRaw) {
    for (const pair of previousRaw.split(',')) {
      const trimmed = pair.trim()
      if (!trimmed) continue
      const sepIdx = trimmed.indexOf(':')
      if (sepIdx <= 0) {
        throw new Error(
          'TOKENTRIM_PREVIOUS_ENCRYPTION_KEYS entries must follow version:base64key format.',
        )
      }
      const ver = trimmed.slice(0, sepIdx).trim()
      const key = parseBase64Key32(trimmed.slice(sepIdx + 1), `Previous key ${ver}`)
      keysByVersion.set(ver, key)
    }
  }

  return { activeVersion, keysByVersion }
}

/**
 * AES-256-GCM Envelope Encryption:
 * - Random 32-byte DEK encrypts the credential JSON (12-byte random IV + 16-byte tag).
 * - Master KEK wraps the DEK (separate 12-byte random IV + 16-byte tag).
 * - Supports key rotation via kmsKeyVersion and rewrapEnvelopeDek().
 */
export function encryptSecretEnvelope(
  plaintext: string,
  keyring: Keyring,
): EnvelopeEncryptedPayload {
  const kek = keyring.keysByVersion.get(keyring.activeVersion)
  if (!kek) {
    throw new Error(`Active encryption key version "${keyring.activeVersion}" not found.`)
  }

  const dek = crypto.randomBytes(32)
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', dek, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const authTag = cipher.getAuthTag()

  const dekIv = crypto.randomBytes(12)
  const dekCipher = crypto.createCipheriv('aes-256-gcm', kek, dekIv)
  const wrappedDek = Buffer.concat([dekCipher.update(dek), dekCipher.final()])
  const dekAuthTag = dekCipher.getAuthTag()

  dek.fill(0)

  return {
    ciphertext,
    iv,
    authTag,
    wrappedDek,
    dekIv,
    dekAuthTag,
    kmsKeyVersion: keyring.activeVersion,
  }
}

export function decryptSecretEnvelope(
  envelope: EnvelopeEncryptedPayload,
  keyring: Keyring,
): string {
  const kek = keyring.keysByVersion.get(envelope.kmsKeyVersion)
  if (!kek) {
    throw new Error(
      `Decryption key version "${envelope.kmsKeyVersion}" is not present in keyring.`,
    )
  }

  const dekDecipher = crypto.createDecipheriv('aes-256-gcm', kek, envelope.dekIv)
  dekDecipher.setAuthTag(envelope.dekAuthTag)
  const dek = Buffer.concat([dekDecipher.update(envelope.wrappedDek), dekDecipher.final()])

  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', dek, envelope.iv)
    decipher.setAuthTag(envelope.authTag)
    const plaintext = Buffer.concat([
      decipher.update(envelope.ciphertext),
      decipher.final(),
    ])
    return plaintext.toString('utf8')
  } finally {
    dek.fill(0)
  }
}

/**
 * Re-wraps an existing envelope DEK under the active master key version
 * without decrypting the underlying customer credential payload.
 */
export function rewrapEnvelopeDek(
  envelope: EnvelopeEncryptedPayload,
  keyring: Keyring,
): EnvelopeEncryptedPayload {
  const oldKek = keyring.keysByVersion.get(envelope.kmsKeyVersion)
  const newKek = keyring.keysByVersion.get(keyring.activeVersion)
  if (!oldKek || !newKek) {
    throw new Error('Cannot rotate DEK: required key version is missing from keyring.')
  }

  const dekDecipher = crypto.createDecipheriv('aes-256-gcm', oldKek, envelope.dekIv)
  dekDecipher.setAuthTag(envelope.dekAuthTag)
  const dek = Buffer.concat([dekDecipher.update(envelope.wrappedDek), dekDecipher.final()])

  try {
    const newDekIv = crypto.randomBytes(12)
    const dekCipher = crypto.createCipheriv('aes-256-gcm', newKek, newDekIv)
    const newWrappedDek = Buffer.concat([dekCipher.update(dek), dekCipher.final()])
    const newDekAuthTag = dekCipher.getAuthTag()

    return {
      ...envelope,
      wrappedDek: newWrappedDek,
      dekIv: newDekIv,
      dekAuthTag: newDekAuthTag,
      kmsKeyVersion: keyring.activeVersion,
    }
  } finally {
    dek.fill(0)
  }
}

export function maskKeyFingerprint(rawCredential: string): string {
  const trimmed = rawCredential.trim()
  if (trimmed.length <= 4) return '••••'
  const lastFour = trimmed.slice(-4)
  return `••••${lastFour}`
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex')
}

export function safeTimingEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8')
  const bBuf = Buffer.from(b, 'utf8')
  if (aBuf.length !== bBuf.length) return false
  return crypto.timingSafeEqual(aBuf, bBuf)
}
