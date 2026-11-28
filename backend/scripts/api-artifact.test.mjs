import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
test('API ZIP is reproducible locally, single-entry, self-contained and invokes synthetic health', async () => {
  const build = () =>
    execFileSync(process.execPath, ['scripts/build-api.mjs'], { cwd: root });
  build();
  const first = readFileSync(
    new URL('../dist/api-release/api.zip', import.meta.url),
  );
  build();
  assert.deepEqual(
    readFileSync(new URL('../dist/api-release/api.zip', import.meta.url)),
    first,
  );
  execFileSync(
    'python3',
    [
      '-c',
      "import zipfile; z=zipfile.ZipFile('dist/api-release/api.zip'); assert z.namelist()==['handler.js']; assert z.testzip() is None",
    ],
    { cwd: root },
  );
  const { handler } = await import('../dist/api-release/handler.js');
  const response = await handler({
    routeKey: 'GET /health',
    requestContext: { http: { method: 'GET', path: '/health' } },
    rawPath: '/health',
    headers: {},
  });
  assert.equal(response.statusCode, 200);
});

test('isolated catalog ZIP is deterministic and excludes financial and dispatch modules', () => {
  const build = () =>
    execFileSync(
      process.execPath,
      ['scripts/build-api.mjs', '--isolated-catalog'],
      { cwd: root },
    );
  build();
  const path = new URL(
    '../dist/isolated-catalog-release/api.zip',
    import.meta.url,
  );
  const first = readFileSync(path);
  build();
  assert.deepEqual(readFileSync(path), first);
  const meta = JSON.parse(
    readFileSync(
      new URL(
        '../dist/isolated-catalog-release/bundle-meta.json',
        import.meta.url,
      ),
    ),
  );
  assert.ok(
    Object.keys(meta.inputs).some((p) =>
      p.endsWith('isolated-catalog-handler.ts'),
    ),
  );
  assert.ok(
    !Object.keys(meta.inputs).some((p) =>
      /stripe|payment|cart-|refund|media-|notification|waitlist/.test(p),
    ),
  );
});

test('media Catalog candidate is separate from the accepted Catalog and contains no Sharp or financial runtime', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  execFileSync(
    process.execPath,
    ['scripts/build-api.mjs', '--isolated-media'],
    { cwd: root },
  );
  const path = new URL(
    '../dist/isolated-media-release/api.zip',
    import.meta.url,
  );
  const first = readFileSync(path);
  execFileSync(
    process.execPath,
    ['scripts/build-api.mjs', '--isolated-media'],
    { cwd: root },
  );
  assert.deepEqual(readFileSync(path), first);
  const meta = JSON.parse(
    readFileSync(
      new URL(
        '../dist/isolated-media-release/bundle-meta.json',
        import.meta.url,
      ),
    ),
  );
  assert.ok(
    Object.keys(meta.inputs).some((p) =>
      p.endsWith('isolated-media-handler.ts'),
    ),
  );
  assert.ok(
    !Object.keys(meta.inputs).some((p) =>
      /sharp|stripe|payment-|refund|notification|waitlist|cart-repository/.test(
        p,
      ),
    ),
  );
});

test('verified ZIP extraction rejects changed bytes and unexpected archive layouts', async () => {
  const { verifiedHandler } = await import('./verified-handler.cjs');
  const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createHash } = await import('node:crypto');
  const dir = mkdtempSync(join(tmpdir(), 'verified-api-'));
  const file = join(dir, 'input.zip');
  const digest = () =>
    createHash('sha256').update(readFileSync(file)).digest('hex');
  function archive(entries) {
    execFileSync('python3', [
      '-c',
      'import json,sys,zipfile; z=zipfile.ZipFile(sys.argv[1],"w"); [z.writestr(n,c) for n,c in json.loads(sys.argv[2])]; z.close()',
      file,
      JSON.stringify(entries),
    ]);
  }
  try {
    archive([['handler.js', 'accepted']]);
    const accepted = digest();
    assert.equal(verifiedHandler(file, accepted), 'accepted');
    archive([['handler.js', 'substitute']]);
    assert.throws(
      () => verifiedHandler(file, accepted),
      /ARTIFACT_HASH_MISMATCH/,
    );
    for (const extra of ['handler.js', 'extra.js', '../handler.js']) {
      archive([
        ['handler.js', 'accepted'],
        [extra, 'extra'],
      ]);
      assert.throws(() => verifiedHandler(file, digest()));
    }
    writeFileSync(file, 'invalid archive');
    assert.throws(() => verifiedHandler(file, digest()));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
