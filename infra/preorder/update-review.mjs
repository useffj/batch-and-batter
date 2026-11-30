// Offline review only. This module never calls AWS or executes a change set.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function reviewTemplate(installed, candidate) {
  const expected = structuredClone(installed);
  assert.equal(Object.keys(expected.Resources).length, 24);
  assert.equal(expected.Resources.RecoverySchedule.Properties.State, 'ENABLED');
  expected.Resources.RecoverySchedule.Properties.State = 'DISABLED';
  assert.deepEqual(
    candidate,
    expected,
    'Only the disabled recovery default may change in the template',
  );
}

export function reviewChangeSet(detail, candidate, parameters, physicalIds) {
  assert.equal(detail.Status, 'CREATE_COMPLETE');
  assert.equal(detail.ExecutionStatus, 'AVAILABLE');
  assert.equal(detail.StackName, 'batch-and-batter-dev-weekly-preorder');
  assert.deepEqual(
    Object.fromEntries(
      detail.Parameters.map((p) => [p.ParameterKey, p.ParameterValue]),
    ),
    parameters,
    'All resolved parameters must match the reviewed request',
  );
  const expected = new Set([
    'ApiFunction',
    'WorkerFunction',
    'RecoverySchedule',
  ]);
  const changes = detail.Changes.map((c) => c.ResourceChange);
  assert.equal(changes.length, expected.size);
  for (const change of changes) {
    assert.ok(
      expected.delete(change.LogicalResourceId),
      'Unexpected or duplicate resource',
    );
    assert.equal(change.Action, 'Modify', 'No additions, imports or removals');
    assert.equal(
      change.Replacement,
      'False',
      'No replacement or conditional replacement',
    );
    assert.equal(
      change.ResourceType,
      candidate.Resources[change.LogicalResourceId].Type,
    );
    assert.equal(
      change.PhysicalResourceId,
      physicalIds[change.LogicalResourceId],
    );
    assert.deepEqual(change.Scope, ['Properties']);
    const allowed =
      change.LogicalResourceId === 'RecoverySchedule'
        ? ['State', 'Target']
        : ['Code', 'Environment'];
    for (const item of change.Details ?? []) {
      assert.equal(item.Target.Attribute, 'Properties');
      assert.ok(
        allowed.includes(item.Target.Name),
        'Unexpected changed property',
      );
      assert.equal(item.Target.RequiresRecreation, 'Never');
    }
  }
  assert.equal(expected.size, 0);
  return {
    resourcesModified: changes.length,
    additions: 0,
    replacements: 0,
    deletions: 0,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [installedFile, candidateFile, detailFile, parametersFile, idsFile] =
    process.argv.slice(2);
  const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const installed = read(installedFile),
    candidate = read(candidateFile);
  reviewTemplate(installed, candidate);
  console.log(
    JSON.stringify(
      reviewChangeSet(
        read(detailFile),
        candidate,
        read(parametersFile),
        read(idsFile),
      ),
    ),
  );
}
