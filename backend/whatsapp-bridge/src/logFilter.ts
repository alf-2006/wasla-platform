/**
 * Filters noisy libsignal-node SessionEntry dumps emitted directly to stdout/stderr
 * by Baileys v7 dependencies. Prevents Railway 500 logs/sec drops AND stops Signal
 * ephemeral private keys from leaking into cloud runtime logs.
 */

const BLOCK_START_PATTERNS = [
  /^Closing session:\s*SessionEntry\b/,
  /^Removing old closed session:\s*SessionEntry\b/,
  /^Opening session:\s*SessionEntry\b/,
  /^Migrating session to:/,
];

const SINGLE_LINE_NOISE_PATTERNS = [
  /^Closing open session in favor of incoming prekey bundle/,
  /^url generation failed$/,
  /^\s*(?:_chains|chainKey|registrationId|currentRatchet|ephemeralKeyPair|pubKey|privKey|lastRemoteEphemeralKey|previousCounter|rootKey|indexInfo|baseKey|baseKeyType|closed|used|created|remoteIdentityKey|pendingPreKey|signedKeyId|preKeyId):/,
  /^\s*'[^']{20,}':\s*\{\s*chainKey:/,
  /^\s*[A-Za-z0-9+/=]{20,}:\s*\{\s*chainKey:/,
];

export function createLogLineFilter() {
  let braceDepth = 0;

  return function shouldDropChunk(text: string): boolean {
    const trimmed = text.trim();
    if (!trimmed) return false;

    const lines = text.split(/\r?\n/);
    let anyKept = false;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      if (braceDepth > 0) {
        for (const ch of line) {
          if (ch === '{') braceDepth++;
          else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
        }
        continue;
      }

      if (BLOCK_START_PATTERNS.some((re) => re.test(line))) {
        let delta = 0;
        for (const ch of line) {
          if (ch === '{') delta++;
          else if (ch === '}') delta--;
        }
        braceDepth = Math.max(0, delta);
        continue;
      }

      if (SINGLE_LINE_NOISE_PATTERNS.some((re) => re.test(line))) {
        continue;
      }

      if (line === '{' || line === '}' || line === '},') {
        continue;
      }

      anyKept = true;
    }

    return !anyKept;
  };
}

let installed = false;

export function installLibsignalLogFilter(): () => void {
  if (installed) return () => {};
  installed = true;

  const filterOut = createLogLineFilter();
  const filterErr = createLogLineFilter();
  const origStdoutWrite = process.stdout.write.bind(process.stdout);
  const origStderrWrite = process.stderr.write.bind(process.stderr);

  const wrap = (
    orig: typeof process.stdout.write,
    filter: (text: string) => boolean,
  ): typeof process.stdout.write => {
    return function patchedWrite(
      chunk: string | Uint8Array,
      encodingOrCb?: BufferEncoding | ((err?: Error | null) => void),
      cb?: (err?: Error | null) => void,
    ): boolean {
      const str = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      if (filter(str)) {
        const done = typeof encodingOrCb === 'function' ? encodingOrCb : cb;
        if (done) done(null);
        return true;
      }
      if (typeof encodingOrCb === 'function') {
        return orig(chunk, encodingOrCb);
      }
      if (encodingOrCb !== undefined) {
        return orig(chunk, encodingOrCb, cb);
      }
      return orig(chunk);
    } as typeof process.stdout.write;
  };

  process.stdout.write = wrap(origStdoutWrite, filterOut);
  process.stderr.write = wrap(origStderrWrite, filterErr);

  return () => {
    process.stdout.write = origStdoutWrite;
    process.stderr.write = origStderrWrite;
    installed = false;
  };
}
