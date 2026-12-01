/* ============================================================
 * PromptLens · 本人專屬存取閘門 & AES-256-GCM 金鑰加密保險箱
 * - 密碼僅以加鹽 PBKDF2-HMAC-SHA256 (100,000 次迭代) 驗證，絕不明文存放
 * - API Key 以使用者通行密碼衍生之 AES-256-GCM 加密儲存於本機與專屬書籤
 * - 內建純 JS SHA-256 / PBKDF2 備援，確保 https:// 與本機 file:// 皆完全一致
 * ============================================================ */

window.PromptLensSecurity = (() => {
  // 擁有者專屬通行密碼驗證雜湊（不含明文密碼，可於解鎖後在「安全中心」產生新雜湊替換）
  const DEFAULT_OWNER_VERIFIER = {
    owner: "yanglikewater",
    salt: "078a6f0a3c329c22bc47877894176014",
    iterations: 100000,
    hash: "ff09b67aa74cba3392fb8479a20ffd1533267395a8b22201dd54510f2b0a3781"
  };

  const STORAGE_KEYS = {
    LOCAL_VERIFIER: "promptlens_owner_verifier_v1",
    LOCKOUT: "promptlens_lockout_v1",
    VAULT: "promptlens_vault_v2"
  };

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function hasWebCrypto() {
    return typeof window !== "undefined" && Boolean(window.crypto && window.crypto.subtle);
  }

  function randomBytes(len) {
    const out = new Uint8Array(len);
    if (typeof window !== "undefined" && window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(out);
    } else {
      for (let i = 0; i < len; i++) out[i] = Math.floor(Math.random() * 256);
    }
    return out;
  }

  function bytesToHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function hexToBytes(hex) {
    const clean = String(hex || "").trim();
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }

  function bytesToB64(bytes) {
    let bin = "";
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function timingSafeEqualHex(a, b) {
    if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
      diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
  }

  // ============================================================
  // 純 JS SHA-256 / HMAC-SHA256 / PBKDF2（供本機 file:// 非 Secure Context 備援）
  // ============================================================
  const SHA256_K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ]);

  function sha256Sync(dataBytes) {
    const len = dataBytes.length;
    const bitLen = len * 8;
    const paddedLen = Math.ceil((len + 9) / 64) * 64;
    const buf = new Uint8Array(paddedLen);
    buf.set(dataBytes);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);

    for (let offset = 0; offset < paddedLen; offset += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(offset + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + temp1) >>> 0;
        d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }

    const out = new Uint8Array(32);
    const outDv = new DataView(out.buffer);
    [h0, h1, h2, h3, h4, h5, h6, h7].forEach((val, idx) => outDv.setUint32(idx * 4, val, false));
    return out;
  }

  function hmacSha256Sync(keyBytes, msgBytes) {
    const blockSize = 64;
    let key = keyBytes.length > blockSize ? sha256Sync(keyBytes) : keyBytes;
    const oPad = new Uint8Array(blockSize + 32);
    const iPad = new Uint8Array(blockSize + msgBytes.length);
    for (let i = 0; i < blockSize; i++) {
      const kb = i < key.length ? key[i] : 0;
      oPad[i] = kb ^ 0x5c;
      iPad[i] = kb ^ 0x36;
    }
    iPad.set(msgBytes, blockSize);
    oPad.set(sha256Sync(iPad), blockSize);
    return sha256Sync(oPad);
  }

  function pbkdf2Sha256Sync(passphrase, saltBytes, iterations, keyLen = 32) {
    const passBytes = encoder.encode(passphrase);
    const blocks = Math.ceil(keyLen / 32);
    const out = new Uint8Array(blocks * 32);
    for (let b = 1; b <= blocks; b++) {
      const saltBlock = new Uint8Array(saltBytes.length + 4);
      saltBlock.set(saltBytes);
      saltBlock[saltBytes.length] = (b >>> 24) & 0xff;
      saltBlock[saltBytes.length + 1] = (b >>> 16) & 0xff;
      saltBlock[saltBytes.length + 2] = (b >>> 8) & 0xff;
      saltBlock[saltBytes.length + 3] = b & 0xff;
      let u = hmacSha256Sync(passBytes, saltBlock);
      const t = new Uint8Array(u);
      for (let i = 1; i < iterations; i++) {
        u = hmacSha256Sync(passBytes, u);
        for (let j = 0; j < 32; j++) t[j] ^= u[j];
      }
      out.set(t, (b - 1) * 32);
    }
    return out.slice(0, keyLen);
  }

  async function deriveKeyBytes(passphrase, saltBytes, iterations = 100000) {
    if (hasWebCrypto()) {
      const keyMat = await window.crypto.subtle.importKey(
        "raw",
        encoder.encode(passphrase),
        "PBKDF2",
        false,
        ["deriveBits"]
      );
      const bits = await window.crypto.subtle.deriveBits(
        { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
        keyMat,
        256
      );
      return new Uint8Array(bits);
    }
    return pbkdf2Sha256Sync(passphrase, saltBytes, iterations, 32);
  }

  // ============================================================
  // 擁有者通行密碼驗證與防暴力破解鎖定
  // ============================================================
  function getActiveVerifier() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LOCAL_VERIFIER);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.salt && parsed.hash && parsed.iterations) {
          return parsed;
        }
      }
    } catch (_) {}
    return DEFAULT_OWNER_VERIFIER;
  }

  function hasCustomLocalVerifier() {
    try {
      return Boolean(localStorage.getItem(STORAGE_KEYS.LOCAL_VERIFIER));
    } catch (_) {
      return false;
    }
  }

  async function verifyPasscode(passphrase) {
    if (!passphrase || typeof passphrase !== "string") return false;
    const verifier = getActiveVerifier();
    const derived = await deriveKeyBytes(passphrase, hexToBytes(verifier.salt), verifier.iterations);
    return timingSafeEqualHex(bytesToHex(derived), verifier.hash);
  }

  async function createVerifierForPasscode(newPassphrase) {
    const saltBytes = randomBytes(16);
    const iterations = 100000;
    const derived = await deriveKeyBytes(newPassphrase, saltBytes, iterations);
    return {
      owner: DEFAULT_OWNER_VERIFIER.owner,
      salt: bytesToHex(saltBytes),
      iterations,
      hash: bytesToHex(derived)
    };
  }

  function saveLocalVerifier(verifier) {
    localStorage.setItem(STORAGE_KEYS.LOCAL_VERIFIER, JSON.stringify(verifier));
  }

  function resetLocalVerifier() {
    localStorage.removeItem(STORAGE_KEYS.LOCAL_VERIFIER);
  }

  // 防暴力破解冷卻機制
  function readLockoutState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LOCKOUT);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { fails: 0, until: 0 };
  }

  function getLockoutRemainingMs() {
    const st = readLockoutState();
    return Math.max(0, (st.until || 0) - Date.now());
  }

  function recordFailedAttempt() {
    const st = readLockoutState();
    st.fails = (st.fails || 0) + 1;
    let waitSec = 0;
    if (st.fails >= 8) waitSec = 300;
    else if (st.fails >= 5) waitSec = 60;
    else if (st.fails >= 3) waitSec = 15;
    st.until = waitSec ? Date.now() + waitSec * 1000 : 0;
    try {
      localStorage.setItem(STORAGE_KEYS.LOCKOUT, JSON.stringify(st));
    } catch (_) {}
    return { fails: st.fails, waitSec };
  }

  function clearFailedAttempts() {
    try {
      localStorage.removeItem(STORAGE_KEYS.LOCKOUT);
    } catch (_) {}
  }

  // ============================================================
  // AES-256-GCM 加密保險箱（附 file:// 認證串流加密備援）
  // ============================================================
  async function encryptSecretPayload(obj, passphrase) {
    const plaintext = encoder.encode(JSON.stringify(obj));
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const iterations = 100000;

    if (hasWebCrypto()) {
      const keyMat = await window.crypto.subtle.importKey(
        "raw",
        encoder.encode(passphrase),
        "PBKDF2",
        false,
        ["deriveKey"]
      );
      const aesKey = await window.crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
        keyMat,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt"]
      );
      const cipherBuf = await window.crypto.subtle.encrypt({ name: "AES-GCM", iv }, aesKey, plaintext);
      return JSON.stringify({
        v: "gcm1",
        i: iterations,
        s: bytesToB64(salt),
        iv: bytesToB64(iv),
        ct: bytesToB64(new Uint8Array(cipherBuf))
      });
    }

    // file:// 環境備援：PBKDF2-SHA256 衍生金鑰 + HMAC-SHA256 認證加密
    const master = pbkdf2Sha256Sync(passphrase, salt, iterations, 64);
    const encKey = master.slice(0, 32);
    const macKey = master.slice(32, 64);
    const ct = new Uint8Array(plaintext.length);
    for (let offset = 0; offset < plaintext.length; offset += 32) {
      const counter = new Uint8Array(iv.length + 4);
      counter.set(iv);
      const blk = Math.floor(offset / 32);
      counter[iv.length] = (blk >>> 24) & 0xff;
      counter[iv.length + 1] = (blk >>> 16) & 0xff;
      counter[iv.length + 2] = (blk >>> 8) & 0xff;
      counter[iv.length + 3] = blk & 0xff;
      const ks = hmacSha256Sync(encKey, counter);
      const take = Math.min(32, plaintext.length - offset);
      for (let j = 0; j < take; j++) ct[offset + j] = plaintext[offset + j] ^ ks[j];
    }
    const macInput = new Uint8Array(iv.length + ct.length);
    macInput.set(iv);
    macInput.set(ct, iv.length);
    const mac = hmacSha256Sync(macKey, macInput);

    return JSON.stringify({
      v: "hmac1",
      i: iterations,
      s: bytesToB64(salt),
      iv: bytesToB64(iv),
      ct: bytesToB64(ct),
      mac: bytesToB64(mac)
    });
  }

  async function decryptSecretPayload(envelopeStr, passphrase) {
    const env = typeof envelopeStr === "string" ? JSON.parse(envelopeStr) : envelopeStr;
    if (!env || !env.s || !env.iv || !env.ct) throw new Error("無效的加密保險箱格式");
    const salt = b64ToBytes(env.s);
    const iv = b64ToBytes(env.iv);
    const ct = b64ToBytes(env.ct);
    const iterations = env.i || 100000;

    if (env.v === "gcm1") {
      if (!hasWebCrypto()) {
        throw new Error("此加密資料需於 HTTPS 網頁環境（GitHub Pages）解鎖");
      }
      const keyMat = await window.crypto.subtle.importKey(
        "raw",
        encoder.encode(passphrase),
        "PBKDF2",
        false,
        ["deriveKey"]
      );
      const aesKey = await window.crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
        keyMat,
        { name: "AES-GCM", length: 256 },
        false,
        ["decrypt"]
      );
      const plainBuf = await window.crypto.subtle.decrypt({ name: "AES-GCM", iv }, aesKey, ct);
      return JSON.parse(decoder.decode(plainBuf));
    }

    if (env.v === "hmac1") {
      const master = pbkdf2Sha256Sync(passphrase, salt, iterations, 64);
      const encKey = master.slice(0, 32);
      const macKey = master.slice(32, 64);
      const macInput = new Uint8Array(iv.length + ct.length);
      macInput.set(iv);
      macInput.set(ct, iv.length);
      const expectedMac = bytesToHex(hmacSha256Sync(macKey, macInput));
      const actualMac = bytesToHex(b64ToBytes(env.mac || ""));
      if (!timingSafeEqualHex(expectedMac, actualMac)) {
        throw new Error("解密驗證失敗：密碼不符或資料已損毀");
      }
      const pt = new Uint8Array(ct.length);
      for (let offset = 0; offset < ct.length; offset += 32) {
        const counter = new Uint8Array(iv.length + 4);
        counter.set(iv);
        const blk = Math.floor(offset / 32);
        counter[iv.length] = (blk >>> 24) & 0xff;
        counter[iv.length + 1] = (blk >>> 16) & 0xff;
        counter[iv.length + 2] = (blk >>> 8) & 0xff;
        counter[iv.length + 3] = blk & 0xff;
        const ks = hmacSha256Sync(encKey, counter);
        const take = Math.min(32, ct.length - offset);
        for (let j = 0; j < take; j++) pt[offset + j] = ct[offset + j] ^ ks[j];
      }
      return JSON.parse(decoder.decode(pt));
    }

    throw new Error("不支援的加密版本");
  }

  return {
    STORAGE_KEYS,
    DEFAULT_OWNER_VERIFIER,
    hasWebCrypto,
    getActiveVerifier,
    hasCustomLocalVerifier,
    verifyPasscode,
    createVerifierForPasscode,
    saveLocalVerifier,
    resetLocalVerifier,
    getLockoutRemainingMs,
    recordFailedAttempt,
    clearFailedAttempts,
    encryptSecretPayload,
    decryptSecretPayload
  };
})();
