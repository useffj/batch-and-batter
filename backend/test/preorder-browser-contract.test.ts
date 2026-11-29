import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Menu, Quote, Preorder } from '../src/preorder-domain';
import type { PreorderDraft } from '../src/preorder-menu-domain';
import type { productionReport } from '../src/preorder-production';
import type * as Browser from '../../web/src/lib/preorder/contracts';
type EqualShape<A, B> = A extends B ? (B extends A ? true : false) : false;
const contracts: [
  EqualShape<Menu, Browser.Menu>,
  EqualShape<Quote, Browser.Quote>,
  EqualShape<Preorder, Browser.Preorder>,
  EqualShape<PreorderDraft, Browser.PreorderDraft>,
  EqualShape<ReturnType<typeof productionReport>, Browser.ProductionReport>,
] = [true, true, true, true, true];
test('standalone browser transport types match the authoritative preorder contract', () =>
  assert(contracts.every(Boolean)));
