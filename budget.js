/* Monthly budget logic. No DOM, so it runs in the browser and in tests. */
(function (root) {
const START = '2026-12'; // month the pre-monthly budget belongs to
const copy = o => JSON.parse(JSON.stringify(o));
const pence = v => Math.round((parseFloat(v) || 0) * 100);
const total = a => a.reduce((t, x) => t + pence(x.amount), 0);
const lines = r => [...r.outgoing, ...r.groups.flatMap(g => g.items)];
/* d.balance = balance before the first recorded payment. Everything else is derived */
function ledger(d) {
  let bal = pence(d.balance), over = 0, estimated = false;
  const charged = new Set();
  const rows = [...(d.payments || [])].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id).map(p => {
    const paid = pence(p.amount), month = p.date.slice(0, 7), est = p.interest === '';
    // estimate one month's interest, once per month, at the rate when recorded
    const interest = !est ? pence(p.interest) : charged.has(month) ? 0 : Math.round(bal * (parseFloat(p.apr) || 0) / 1200);
    charged.add(month);
    estimated = estimated || est;
    const principal = paid - interest;
    bal -= principal;
    if (bal < 0) { over -= bal; bal = 0; }
    return { ...p, paid, interest, principal, after: bal, est };
  });
  return { rows, bal, over, estimated };
}
function addPayment(d, { amount, date, interest = '', principal = '', note = '' }, replaceId) {
  const a = pence(amount);
  if (a <= 0 || !date) return false;
  if (principal !== '') {
    if (interest !== '' && pence(interest) + pence(principal) !== a) return false;
    interest = ((a - pence(principal)) / 100).toFixed(2);
  }
  if (interest !== '' && (pence(interest) < 0 || pence(interest) > a)) return false;
  const old = (d.payments || []).find(p => p.id === replaceId);
  d.payments = (d.payments || []).filter(p => p !== old);
  d.payments.push({ id: old?.id || Date.now(), date, amount, interest, note, apr: old ? old.apr : d.apr });
  return true;
}
const due = s => s.debtInOut ? s.debts.reduce((t, d) => t + (d.payments?.length && ledger(d).bal === 0 ? 0 : pence(d.payment)), 0) : 0;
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
/* All totals are in pence */
function summary(s, m) {
  const r = m === s.month ? work(s) : record(s, m);
  const spend = s.spend.filter(x => (x.date || '').slice(0, 7) === m);
  const manual = lines(r).filter(l => !l.cat).reduce((t, l) => t + pence(l.actual), 0);
  const income = total(r.income), planned = total(lines(r)), actual = manual + total(spend);
  const now = new Date().toISOString().slice(0, 7), r2 = record(s, m);
  const debt = m >= now ? due({ ...s, debtInOut: r.debtInOut }) : (r2.debtPayments || 0);
  const pays = s.debts.flatMap(d => ledger(d).rows).filter(p => p.date.slice(0, 7) === m);
  const debtPaid = pays.reduce((t, p) => t + p.paid, 0), debtInterest = pays.reduce((t, p) => t + p.interest, 0);
  const linked = {};
  lines(r).forEach(l => { if (l.cat) linked[l.cat] = (linked[l.cat] || 0) + pence(l.amount); });
  const by = {};
  spend.forEach(x => by[x.cat] = (by[x.cat] || 0) + pence(x.amount));
  // spending not already covered by a planned line
  const extra = Object.keys(by).reduce((t, c) => t + (c in linked ? Math.max(0, by[c] - linked[c]) : by[c]), 0);
  // net money moved into savings: an allocation, not spending
  const saved = total((s.savings || []).flatMap(g => g.tx).filter(t => t.date.slice(0, 7) === m));
  return { income, planned, actual, debt, saved, extra, by,
    left: income - planned - debt - saved, debtPaid, debtInterest,
    leftActual: income - actual - (r.debtInOut ? debtPaid : 0) - saved };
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
const balance = g => pence(g.opening) + total(g.tx);
/* amount: positive = contribution, negative = withdrawal. Returns false if refused */
function addTx(g, amount, date, note = '') {
  const p = pence(amount);
  if (!p || !date || balance(g) + p < 0) return false;
  g.tx.push({ id: Date.now(), date, amount: (p / 100).toFixed(2), note });
  return true;
}
function removeTx(g, id) {
  const t = g.tx.find(x => x.id === id);
  if (!t || balance(g) - pence(t.amount) < 0) return false;
  g.tx = g.tx.filter(x => x !== t);
  return true;
}
function goalInfo(g, today) {
  const saved = balance(g), target = pence(g.target), left = Math.max(0, target - saved);
  const done = target > 0 && saved >= target;
  const status = g.status === 'active' && done ? 'completed' : g.status;
  const months = g.date ? (g.date.slice(0, 4) - today.slice(0, 4)) * 12 + (g.date.slice(5, 7) - today.slice(5, 7)) : null;
  const overdue = !!g.date && g.date < today && !done;
  const monthly = status === 'active' && left && g.date && !overdue ? Math.ceil(left / Math.max(1, months)) : null;
  return { saved, target, left, status, overdue, monthly, pct: target > 0 ? Math.floor(saved / target * 100) : null };
}
/* Chart data per month, in pence. null = nothing genuinely recorded */
function series(s, months, { cat = '', goal = '', debt = '' } = {}) {
  const goals = s.savings.filter(g => !goal || String(g.id) === goal);
  const debts = s.debts.filter(d => !debt || String(d.id) === debt).map(ledger);
  return months.map(m => {
    const r = s.months[m], cats = {};
    const add = (k, v) => { if (!cat || k === cat) cats[k] = (cats[k] || 0) + pence(v); };
    s.spend.filter(x => (x.date || '').slice(0, 7) === m && pence(x.amount)).forEach(x => add(x.cat, x.amount));
    if (r) lines(r).filter(l => !l.cat && pence(l.actual)).forEach(l => add(l.name || 'Unnamed', l.actual));
    const spent = Object.values(cats).reduce((a, b) => a + b, 0);
    const tx = goals.flatMap(g => g.tx);
    const pays = debts.flatMap(l => l.rows).filter(p => p.date.slice(0, 7) === m);
    // balance history only exists from each debt's first recorded payment
    const known = debts.map(l => l.rows.filter(p => p.date.slice(0, 7) <= m).pop()).filter(Boolean);
    return { m, cats, spend: Object.keys(cats).length ? spent : null, income: r ? total(r.income) : null,
      saved: total(tx.filter(t => t.date.slice(0, 7) === m)),
      savings: goals.reduce((t, g) => t + pence(g.opening), 0) + total(tx.filter(t => t.date.slice(0, 7) <= m)),
      paid: pays.reduce((t, p) => t + p.paid, 0),
      owed: debts.length && known.length === debts.length ? known.reduce((t, p) => t + p.after, 0) : null };
  });
}
const api = { series, ledger, addPayment, balance, addTx, removeTx, goalInfo, upgrade, commit, open, record, summary, applyForward, pence, lines };
if (typeof module !== 'undefined') module.exports = api; else root.Budget = api;
})(this);
