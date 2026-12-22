// Cloudflare Workers / Pages KV & Environment Configuration Helper

const CONFIG_KEYS = [
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_API_KEY',
  'TWILIO_API_SECRET',
  'TWILIO_TWIML_APP_SID',
  'TWILIO_CALLER_ID',
  'APP_PASSCODE',
  'NOTIFICATION_PHONE_NUMBER',
  'MISSED_CALL_SMS_BODY',
  'MISSED_CALL_VOICE_GREETING',
  'VOICEMAIL_GREETING_MODE',
  'VOICEMAIL_GREETING_HAS_AUDIO',
  'DEFAULT_CLIENT_IDENTITY',
  'ALLOWED_ORIGIN',
  'SESSION_SECRET',
];

const ENV_FIRST_KEYS = new Set([
  'APP_PASSCODE',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'SESSION_SECRET',
]);

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKey(masterSecret) {
  const enc = new TextEncoder();
  const hashBuf = await crypto.subtle.digest('SHA-256', enc.encode(String(masterSecret || '').trim()));
  return crypto.subtle.importKey('raw', hashBuf, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

/**
 * Encrypts a secret string with AES-GCM using a key derived from masterSecret.
 */
export async function encryptSecret(plaintext, masterSecret) {
  if (!plaintext || !masterSecret) return plaintext;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(masterSecret);
  const enc = new TextEncoder();
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(String(plaintext))
  );
  return `enc:v1:${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

/**
 * Decrypts an AES-GCM `enc:v1:` string using masterSecret; returns plaintext or original string if unencrypted.
 */
export async function decryptSecret(storedVal, masterSecret) {
  if (!storedVal || typeof storedVal !== 'string' || !storedVal.startsWith('enc:v1:')) {
    return storedVal;
  }
  if (!masterSecret) {
    throw new Error('Cannot decrypt secret: master secret (TWILIO_AUTH_TOKEN) is not configured.');
  }
  const payload = storedVal.slice('enc:v1:'.length);
  const dotIdx = payload.indexOf('.');
  if (dotIdx <= 0) {
    throw new Error('Invalid encrypted secret format.');
  }
  const iv = base64ToBytes(payload.slice(0, dotIdx));
  const cipherBytes = base64ToBytes(payload.slice(dotIdx + 1));
  const key = await deriveAesKey(masterSecret);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBytes);
  return new TextDecoder().decode(plainBuf);
}

/**
 * Retrieves a configuration value checking:
 * 1. Environment variables / Secrets first for ENV_FIRST_KEYS
 * 2. Cloudflare KV namespace (env.SOFTPHONE_CONFIG)
 * 3. Cloudflare environment variables (env) / process.env fallback
 */
export async function getConfig(env, key) {
  const rawEnvVal = env?.[key] || (typeof process !== 'undefined' ? process.env?.[key] : '');
  const envVal = (rawEnvVal || '').trim();

  if (ENV_FIRST_KEYS.has(key) && envVal) {
    return envVal;
  }

  let resolvedVal = '';
  if (env?.SOFTPHONE_CONFIG && typeof env.SOFTPHONE_CONFIG.get === 'function') {
    try {
      const val = await env.SOFTPHONE_CONFIG.get(key);
      if (val !== null && val !== undefined && val !== '') {
        resolvedVal = val.trim();
      }
    } catch (err) {
      console.warn(`[KV Config Read Error for ${key}]:`, err.message || err);
    }
  }

  if (!resolvedVal) {
    resolvedVal = envVal;
  }

  if (key === 'TWILIO_API_SECRET' && resolvedVal.startsWith('enc:v1:')) {
    const masterSecret = await getConfig(env, 'TWILIO_AUTH_TOKEN');
    try {
      return await decryptSecret(resolvedVal, masterSecret);
    } catch (err) {
      console.error('[Secret Decryption Error]:', err.message || err);
      return '';
    }
  }

  return resolvedVal;
}

/**
 * Saves a single key-value configuration into Cloudflare KV.
 */
export async function setConfig(env, key, value) {
  if (env?.SOFTPHONE_CONFIG && typeof env.SOFTPHONE_CONFIG.put === 'function') {
    await env.SOFTPHONE_CONFIG.put(key, String(value ?? '').trim());
    return true;
  }
  return false;
}

/**
 * Saves multiple configuration pairs into Cloudflare KV.
 */
export async function setMultiConfig(env, entries = {}) {
  if (env?.SOFTPHONE_CONFIG && typeof env.SOFTPHONE_CONFIG.put === 'function') {
    const promises = Object.entries(entries).map(([k, v]) =>
      env.SOFTPHONE_CONFIG.put(k, String(v ?? '').trim())
    );
    await Promise.all(promises);
    return true;
  }
  return false;
}

/**
 * Loads all core Softphone configuration settings into an object.
 */
export async function getAllConfig(env) {
  const result = {};
  await Promise.all(
    CONFIG_KEYS.map(async (key) => {
      result[key] = await getConfig(env, key);
    })
  );
  return result;
}
