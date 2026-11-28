import verified from './verified-handler.cjs';
import { build } from 'esbuild';
import { isBuiltin } from 'node:module';
import { mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const compatible = process.argv[2] === '--compatible-admin';
const baselinePath = compatible ? process.argv[3] : undefined;
const baselineSha =
  '3301a523d92ec3c48246ec922226042f678cb1353de01b31aca2700581a2697a';
let baseline;
if (compatible) {
  if (process.argv.length !== 4 || !baselinePath)
    throw Error('BASELINE_REQUIRED');
  baseline = verified.verifiedHandler(baselinePath, baselineSha);
}
const writer = process.argv[2] === '--product-writer';
const media = process.argv.includes('--isolated-media');
const isolated = media || process.argv.includes('--isolated-catalog');
if (
  !compatible &&
  (process.argv.length > 3 ||
    process.argv
      .slice(2)
      .some(
        (a) =>
          ![
            '--isolated-catalog',
            '--isolated-media',
            '--product-writer',
          ].includes(a),
      ))
)
  throw Error('UNKNOWN_BUILD_OPTION');
const out = new URL(
  writer
    ? '../dist/product-writer-release/'
    : media
      ? '../dist/isolated-media-release/'
      : isolated
        ? '../dist/isolated-catalog-release/'
        : '../dist/api-release/',
  import.meta.url,
);
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const result = await build({
  absWorkingDir: root,
  entryPoints: [
    writer
      ? 'src/shared-product-writer.ts'
      : compatible
        ? 'src/compatible-admin-handler.ts'
        : media
          ? 'src/isolated-media-handler.ts'
          : isolated
            ? 'src/isolated-catalog-handler.ts'
            : 'src/handler.ts',
  ],
  outfile: fileURLToPath(new URL('handler.js', out)),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  packages: 'bundle',
  minify: false,
  sourcemap: false,
  legalComments: 'inline',
  metafile: true,
});
const lock = JSON.parse(
  await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'),
);
for (const input of Object.keys(result.metafile.inputs)) {
  if (
    (isolated || compatible || writer) &&
    /(?:stripe|payment|cart-|refund|guest-order|waitlist|notification|media-|client-s3|client-sqs|client-ssm|client-scheduler)/i.test(
      media ? input.replace(/media-|client-s3/g, '') : input,
    )
  )
    throw Error('FORBIDDEN_ISOLATED_INPUT: ' + input);
  if (
    !/^(src|node_modules)\//.test(input) ||
    /(?:^|\/)(?:test|tests|tools|scripts|credentials|\.aws|sharp|@img)(?:\/|$)|(?:payment-worker|stripe-webhook|expiry-worker|expiry-reconciler)-handler|\.test\.|\.env/.test(
      input,
    )
  )
    throw Error('FORBIDDEN_API_INPUT: ' + input);
  if (input.startsWith('node_modules/')) {
    const key = Object.keys(lock.packages)
      .filter((k) => k && input.startsWith(k + '/'))
      .sort((a, b) => b.length - a.length)[0];
    if (!key || lock.packages[key].dev)
      throw Error('UNLOCKED_OR_DEV_API_INPUT');
  }
}
for (const output of Object.values(result.metafile.outputs)) {
  for (const imported of output.imports) {
    if (!imported.external || !isBuiltin(imported.path))
      throw Error('UNBUNDLED_API_DEPENDENCY');
  }
}
if (compatible) {
  const addon = await readFile(new URL('handler.js', out), 'utf8');
  // Node calls a CommonJS module with the initial exports object as its receiver.
  // Keep the module body in its own function so its directive prologue is intact.
  const wrap = (code) =>
    `(function(){const m={exports:{}};(function(exports,require,module,__filename,__dirname){"use strict";\n${code}\n}).call(m.exports,m.exports,require,m,__filename,__dirname);return m.exports;})()`;
  await writeFile(
    new URL('handler.js', out),
    `const installed=${wrap(baseline)};\nconst administrator=${wrap(addon)};\nmodule.exports.handler=administrator.withAdminRoutes(installed.handler);\n`,
  );
}
const bundle = await readFile(new URL('handler.js', out), 'utf8');
if (
  /(?:AKIA|ASIA)[A-Z0-9]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|aws_(?:secret_access_key|access_key_id)\s*=(?!=|>)\s*\S+/i.test(
    bundle,
  )
)
  throw Error('CREDENTIAL_MATERIAL_IN_API_BUNDLE');
execFileSync(
  process.execPath,
  [
    '-e',
    "if(typeof require('./handler.js').handler!=='function')process.exit(1)",
  ],
  { cwd: fileURLToPath(out) },
);
// Fixed metadata and stored compression avoid timestamps and zlib-version variation.
execFileSync(
  'python3',
  [
    '-c',
    `import zipfile,pathlib
p=pathlib.Path('.')
i=zipfile.ZipInfo('handler.js',(1980,1,1,0,0,0));i.create_system=3;i.external_attr=0o100644<<16
with zipfile.ZipFile('api.zip','w',compression=zipfile.ZIP_STORED) as z:z.writestr(i,p.joinpath('handler.js').read_bytes())`,
  ],
  { cwd: fileURLToPath(out) },
);
const bytes = await readFile(new URL('api.zip', out));
const evidence = {
  ...(writer ? { mode: 'shared-product-writer' } : {}),
  ...(compatible
    ? { baselineSha256: baselineSha, mode: 'compatible-admin' }
    : {}),
  handler: 'handler.handler',
  files: ['handler.js'],
  sha256: createHash('sha256').update(bytes).digest('hex'),
  lockSha256: createHash('sha256')
    .update(await readFile(new URL('../package-lock.json', import.meta.url)))
    .digest('hex'),
  node: process.version,
  bytes: bytes.length,
};
await writeFile(
  new URL('evidence.json', out),
  JSON.stringify(evidence, null, 2) + '\n',
);
await writeFile(
  new URL('bundle-meta.json', out),
  JSON.stringify(result.metafile, null, 2) + '\n',
);
console.log(JSON.stringify(evidence));
