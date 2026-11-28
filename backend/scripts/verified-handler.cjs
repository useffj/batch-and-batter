// The Python process receives only the bytes whose digest matched the caller's pin.
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { TextDecoder } = require('node:util');

function verifiedHandler(file, expectedDigest, entry = 'handler.js') {
  const bytes = readFileSync(file);
  if (createHash('sha256').update(bytes).digest('hex') !== expectedDigest)
    throw Error('ARTIFACT_HASH_MISMATCH');
  const allowed =
    entry === 'handler.js'
      ? [entry]
      : [
          'expiry-reconciler-handler.js',
          'expiry-worker-handler.js',
          'handler.js',
          'payment-worker-handler.js',
          'stripe-webhook-handler.js',
        ];
  if (!allowed.includes(entry)) throw Error('UNEXPECTED_HANDLER');
  const source = execFileSync(
    'python3',
    [
      '-c',
      `
import io, json, stat, sys, zipfile
with zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())) as archive:
    members = archive.infolist()
    if sorted(archive.namelist()) != sorted(json.loads(sys.argv[2])):
        raise ValueError("unexpected ZIP members")
    if any(m.file_size > 20*1024*1024 or m.flag_bits & 1 or stat.S_IFMT(m.external_attr >> 16) not in (0, stat.S_IFREG) for m in members):
        raise ValueError("unexpected ZIP member type or size")
    if archive.testzip() is not None:
        raise ValueError("invalid ZIP checksum")
    sys.stdout.buffer.write(archive.read(sys.argv[1]))
`,
      entry,
      JSON.stringify(allowed),
    ],
    { input: bytes, maxBuffer: 20 * 1024 * 1024 },
  );
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
    source,
  );
}
module.exports = { verifiedHandler };
