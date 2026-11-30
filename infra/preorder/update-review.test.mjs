import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewTemplate, reviewChangeSet } from './update-review.mjs';
const candidate = JSON.parse(
  readFileSync(new URL('./template.json', import.meta.url)),
);
const installed = structuredClone(candidate);
installed.Resources.RecoverySchedule.Properties.State = 'ENABLED';
const ids = {
  ApiFunction: 'batch-and-batter-dev-preorder-api',
  WorkerFunction: 'batch-and-batter-dev-preorder-worker',
  RecoverySchedule: 'batch-and-batter-dev-preorder-recovery',
};
const parameters = { AcceptanceSchedule: 'local fixture' };
const detail = () => ({
  Status: 'CREATE_COMPLETE',
  ExecutionStatus: 'AVAILABLE',
  StackName: 'batch-and-batter-dev-weekly-preorder',
  Parameters: [
    {
      ParameterKey: 'AcceptanceSchedule',
      ParameterValue: parameters.AcceptanceSchedule,
    },
  ],
  Changes: Object.keys(ids).map((id) => ({
    ResourceChange: {
      LogicalResourceId: id,
      ResourceType: candidate.Resources[id].Type,
      PhysicalResourceId: ids[id],
      Action: 'Modify',
      Replacement: 'False',
      Scope: ['Properties'],
      Details: [
        {
          Target: {
            Attribute: 'Properties',
            Name: id === 'RecoverySchedule' ? 'State' : 'Code',
            RequiresRecreation: 'Never',
          },
        },
      ],
    },
  })),
});
test('existing resources can receive only the reviewed bounded update', () => {
  reviewTemplate(installed, candidate);
  assert.deepEqual(reviewChangeSet(detail(), candidate, parameters, ids), {
    resourcesModified: 3,
    additions: 0,
    replacements: 0,
    deletions: 0,
  });
});
test('template review rejects policy, route and resource scope changes', () => {
  for (const edit of [
    (t) => {
      t.Resources.ApiRole.Properties.Policies = [];
    },
    (t) => {
      t.Resources.ApiRoute.Properties.AuthorizationType = 'NONE';
    },
    (t) => {
      delete t.Resources.ProcessorFunction;
    },
    (t) => {
      t.Resources.RecoverySchedule.Properties.State = 'ENABLED';
    },
  ]) {
    const changed = structuredClone(candidate);
    edit(changed);
    assert.throws(() => reviewTemplate(installed, changed));
  }
});
test('change-set review rejects replacement, unrelated edits, parameter drift and incomplete execution state', () => {
  for (const edit of [
    (d) => {
      d.Changes[0].ResourceChange.Action = 'Add';
    },
    (d) => {
      d.Changes[0].ResourceChange.Replacement = 'True';
    },
    (d) => {
      d.Changes[0].ResourceChange.Replacement = 'Conditional';
    },
    (d) => {
      d.Changes[0].ResourceChange.LogicalResourceId = 'ApiRole';
    },
    (d) => {
      d.Changes[0].ResourceChange.PhysicalResourceId = 'other';
    },
    (d) => {
      d.Changes[0].ResourceChange.Details[0].Target.Name = 'Role';
    },
    (d) => {
      d.Changes.pop();
    },
    (d) => {
      d.Parameters[0].ParameterValue = 'different';
    },
    (d) => {
      d.ExecutionStatus = 'EXECUTE_COMPLETE';
    },
    (d) => {
      d.StackName = 'other';
    },
  ]) {
    const changed = detail();
    edit(changed);
    assert.throws(() => reviewChangeSet(changed, candidate, parameters, ids));
  }
});
