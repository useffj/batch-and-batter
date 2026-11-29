// Local package construction. No publication or deployment capabilities.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isBuiltin } from 'node:module';
const root = fileURLToPath(new URL('../', import.meta.url));
for (const kind of ['api', 'worker']) {
  const out = new URL('../out/preorder-' + kind + '/', import.meta.url);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  const result = await build({
    absWorkingDir: root,
    entryPoints: ['src/preorder-' + kind + '-handler.ts'],
    outfile: fileURLToPath(new URL('handler.js', out)),
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    metafile: true,
    sourcemap: false,
  });
  const lock = JSON.parse(
    await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'),
  );
  for (const input of Object.keys(result.metafile.inputs)) {
    if (
      !/^(src|node_modules)\//.test(input) ||
      /\/scripts\/|\/test\/|\.test\.|\.env|local-preorder-provider|preview-store|isolated-.*handler|payment-worker-handler|expiry-worker-handler|stripe-webhook-handler/.test(
        input,
      )
    )
      throw Error('Forbidden release input ' + input);
    if (input.startsWith('node_modules/')) {
      const key = Object.keys(lock.packages)
        .filter((k) => k && input.startsWith(k + '/'))
        .sort((a, b) => b.length - a.length)[0];
      if (!key || lock.packages[key].dev)
        throw Error('Unpinned release dependency');
    }
  }
  for (const output of Object.values(result.metafile.outputs))
    for (const item of output.imports)
      if (!item.external || !isBuiltin(item.path))
        throw Error('Unbundled dependency');
  const bytes = await readFile(new URL('handler.js', out));
  if (
    /(?:AKIA|ASIA)[A-Z0-9]{16}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(
      bytes.toString(),
    )
  )
    throw Error('Unexpected credential material');
  execFileSync(
    process.execPath,
    [
      '-e',
      "if(typeof require('./handler.js').handler!=='function')process.exit(1)",
    ],
    { cwd: fileURLToPath(out) },
  );
  execFileSync(
    'python3',
    [
      '-c',
      "import zipfile,pathlib\ni=zipfile.ZipInfo('handler.js',(1980,1,1,0,0,0));i.create_system=3;i.external_attr=0o100644<<16\nwith zipfile.ZipFile('preorder-" +
        kind +
        ".zip','w') as z:z.writestr(i,pathlib.Path('handler.js').read_bytes())",
    ],
    { cwd: fileURLToPath(out) },
  );
  const zip = await readFile(new URL('preorder-' + kind + '.zip', out));
  await writeFile(
    new URL('evidence.json', out),
    JSON.stringify(
      {
        kind,
        sha256: createHash('sha256').update(zip).digest('hex'),
        bytes: zip.length,
        inputs: Object.keys(result.metafile.inputs),
      },
      null,
      2,
    ) + '\n',
  );
  console.log(
    'Prepared preorder-' +
      kind +
      ' ' +
      createHash('sha256').update(zip).digest('hex'),
  );
}
