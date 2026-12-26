const test = require('node:test'), assert = require('node:assert');
const B = require('../budget.js');
const old = { income: [{ id: 1, name: 'Pay', amount: '1000' }], outgoing: [{ id: 2, name: 'Rent', amount: '400.10' }, { id: 3, name: 'Food', amount: '250', cat: 'Groceries' }], groups: [], debts: [{ payment: '50' }], debtInOut: true, spend: [{ date: '2026-12-02', cat: 'Groceries', amount: '270' }] };

test('migration keeps data and is idempotent', () => {
  const a = B.upgrade(old, '2026-12');
  assert.deepStrictEqual(Object.keys(a.months), ['2026-12']);
  assert.deepStrictEqual(a.spend, old.spend);
  assert.deepStrictEqual(B.upgrade(a, '2026-12'), a);
});
test('totals in pence, no double counting', () => {
  const s = B.summary(B.upgrade(old, '2026-12'), '2026-12');
  assert.strictEqual(s.planned, 65010);
  assert.strictEqual(s.actual, 27000);
  assert.strictEqual(s.extra, 2000);
  assert.strictEqual(s.left, 29990);
});
test('recurring carries forward; history is untouched', () => {
  const s = B.upgrade(old, '2026-12');
  s.outgoing[1].recurring = false; B.commit(s, '2026-12');
  const jan = B.upgrade(s, '2027-01');
  assert.deepStrictEqual(jan.outgoing.map(x => x.id), [2]);
  jan.outgoing[0].amount = '500'; B.commit(jan, '2027-01');
  assert.strictEqual(jan.months['2026-12'].outgoing[0].amount, '400.10');
});
test('preview is not stored; apply forward updates later months only', () => {
  const s = B.upgrade(old, '2027-01');
  B.open(s, '2027-03'); B.commit(s, '2027-01');
  assert.ok(!s.months['2027-03']);
  B.open(s, '2026-12'); s.outgoing[0].amount = '450'; B.commit(s, '2027-01'); B.applyForward(s);
  assert.strictEqual(s.months['2027-01'].outgoing[0].amount, '450');
});
test('savings: withdrawals, limits, suggestion, monthly summary', () => {
  const s = B.upgrade(old, '2026-12');
  const g = { opening: '1500', target: '5000', date: '2027-07-01', status: 'active', tx: [] };
  s.savings.push(g);
  assert.ok(B.addTx(g, -200, '2026-12-10'));
  assert.ok(!B.addTx(g, -5000, '2026-12-11'));
  assert.ok(B.addTx(g, 500, '2026-12-12'));
  const i = B.goalInfo(g, '2026-12-26');
  assert.deepStrictEqual([i.saved, i.pct, i.monthly], [180000, 36, 45715]);
  const m = B.summary(s, '2026-12');
  assert.deepStrictEqual([m.saved, m.actual, m.left], [30000, 27000, -10]);
  assert.strictEqual(B.goalInfo({ ...g, target: '0' }, '2026-12-26').pct, null);
});
test('debt ledger: known and estimated interest, edits, overpayment, negative amortisation', () => {
  const d = { balance: '2000', apr: '24', payment: '50' };
  assert.ok(B.addPayment(d, { amount: '200', date: '2026-12-01', interest: '20' }));
  assert.strictEqual(B.ledger(d).bal, 182000);
  B.addPayment(d, { amount: '10', date: '2027-01-01' });
  assert.deepStrictEqual([B.ledger(d).bal, B.ledger(d).estimated], [184640, true]);
  B.addPayment(d, { amount: '300', date: '2026-12-01', principal: '290' }, d.payments[0].id);
  assert.strictEqual(d.payments.length, 2);
  assert.ok(!B.addPayment(d, { amount: '10', date: '2027-01-02', interest: '11' }));
  B.addPayment(d, { amount: '5000', date: '2027-02-01', interest: '0' });
  assert.ok(B.ledger(d).bal === 0 && B.ledger(d).over > 0);
});
test('chart series uses only recorded data', () => {
  const s = B.upgrade(old, '2026-12');
  const [nov, dec] = B.series(s, ['2026-11', '2026-12']);
  assert.deepStrictEqual([nov.income, nov.spend, dec.income, dec.spend], [null, null, 100000, 27000]);
  assert.strictEqual(B.series(s, ['2026-12'], { cat: 'Transport' })[0].spend, null);
});
