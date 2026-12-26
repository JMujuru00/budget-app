/* Monthly budget logic. No DOM, so it runs in the browser and in tests. */
(function (root) {
const START = '2026-12'; // month the pre-monthly budget belongs to
const copy = o => JSON.parse(JSON.stringify(o));
const pence = v => Math.round((parseFloat(v) || 0) * 100);
const total = a => a.reduce((t, x) => t + pence(x.amount), 0);
const lines = r => [...r.outgoing, ...r.groups.flatMap(g => g.items)];
const due = s => s.debtInOut ? s.debts.reduce((t, d) => t + pence(d.payment), 0) : 0;
const work = s => ({ income: s.income, outgoing: s.outgoing, groups: s.groups, debtInOut: s.debtInOut });

/* A stored month, or a preview built from the latest earlier one (recurring lines only) */
function record(s, m) {
  if (s.months[m]) return s.months[m];
  const from = Object.keys(s.months).filter(k => k < m).sort().pop();
  if (!from) return { income: [], outgoing: [], groups: [], debtInOut: true };
  const r = copy(s.months[from]);
  const keep = a => a.filter(x => x.recurring !== false).map(x => ({ ...x, actual: '' }));
  r.income = keep(r.income); r.outgoing = keep(r.outgoing);
  r.groups.forEach(g => g.items = keep(g.items));
  r.debtPayments = due({ ...r, debts: s.debts });
  return r;
}
/* Write the working copy back to its month. Untouched previews are not stored. */
function commit(s, now) {
  const old = s.months[s.month], w = work(s);
  if (!old && JSON.stringify(w) === JSON.stringify(work(record(s, s.month)))) return;
  s.months[s.month] = { ...copy(w), debtPayments: old && s.month < now ? old.debtPayments : due(s) };
}
function open(s, m) {
  Object.assign(s, copy(work(record(s, m))), { month: m, spendMonth: m });
  return s;
}
const next = m => { let [y, n] = m.split('-').map(Number); return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`; };

/* Safe to run repeatedly */
function upgrade(data, now) {
  const s = copy(data);
  s.savings = s.savings || [];
  if (s.schemaVersion !== 2) {
    s.schemaVersion = 2; s.months = {}; s.month = START;
    s.months[START] = { ...copy(work(s)), debtPayments: due(s) };
  }
  let m = Object.keys(s.months).sort().pop();
  while (m < now) { m = next(m); s.months[m] = record(s, m); }
  return open(s, now);
}
/* All totals are in pence. Outgoings are fixed prices, so there is no separate "actual" */
function summary(s, m) {
  const r = m === s.month ? work(s) : record(s, m);
  const now = new Date().toISOString().slice(0, 7);
  const debt = m >= now ? due({ ...s, debtInOut: r.debtInOut }) : (record(s, m).debtPayments || 0);
  const spent = total(s.spend.filter(x => (x.date || '').slice(0, 7) === m));
  const income = total(r.income), fixed = total(lines(r));
  return { income, fixed, debt, spent, left: income - fixed - debt, leftAfter: income - fixed - debt - spent };
}
/* Apply this month's recurring lines to later stored months */
function applyForward(s) {
  Object.keys(s.months).filter(m => m > s.month).forEach(m => {
    const t = s.months[m];
    const merge = (from, to) => [
      ...from.filter(x => x.recurring !== false).map(x => ({ ...x, actual: to.find(y => y.id === x.id)?.actual || '' })),
      ...to.filter(x => x.recurring === false)];
    t.income = merge(s.income, t.income);
    t.outgoing = merge(s.outgoing, t.outgoing);
    const groups = s.groups.map(g => ({ ...g, items: merge(g.items, t.groups.find(h => h.id === g.id)?.items || []) }));
    t.groups = [...groups, ...t.groups.filter(h => !s.groups.some(g => g.id === h.id) && h.items.some(x => x.recurring === false))
      .map(h => ({ ...h, items: h.items.filter(x => x.recurring === false) }))];
  });
}
const api = { upgrade, commit, open, record, summary, applyForward, pence, lines };
if (typeof module !== 'undefined') module.exports = api; else root.Budget = api;
})(this);
