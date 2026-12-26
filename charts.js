/* Charts and dashboard. Read-only: never saves, so it cannot affect sync */
const CHARTS = [['cat', 'Spending by category', 'doughnut'], ['flow', 'Budgeted income and actual spending', 'bar'], ['trend', 'Spending trend', 'line'],
  ['saved', 'Net savings each month', 'bar'], ['savings', 'Total savings', 'line'], ['goals', 'Goal progress (%)', 'bar'],
  ['paid', 'Debt repayments made', 'bar'], ['debt', 'Debt: actual and projected', 'line']];
const drawn = {};
let chartTimer;
el('charts').innerHTML = CHARTS.map(([k, title]) => `<div class="chart"><h3>${title}</h3><p class="proj-empty" id="e-${k}"></p>
  <div class="chart-box"><canvas id="ch-${k}" role="img" aria-label="${title}. Figures in the table below."></canvas></div>
  <details><summary>Show figures</summary><div id="t-${k}"></div></details></div>`).join('');

function show(key, type, labels, sets, empty, opts = {}) {
  const has = sets.some(s => s.data.some(v => v !== null && v !== 0));
  el('e-' + key).textContent = has ? '' : empty;
  el('ch-' + key).parentElement.hidden = !has;
  el('t-' + key).innerHTML = has ? `<table class="proj-table"><tr><th></th>${sets.map(s => `<th>${s.label}</th>`).join('')}</tr>${labels.map((l, i) =>
    `<tr><td>${escHtml(l)}</td>${sets.map(s => `<td>${s.data[i] === null ? '—' : key === 'goals' ? s.data[i] + '%' : money(s.data[i])}</td>`).join('')}</tr>`).join('')}</table>` : '';
  if (typeof Chart === 'undefined') return; // offline: the tables still work
  drawn[key]?.destroy();
  if (has) drawn[key] = new Chart(el('ch-' + key), { type, data: { labels, datasets: sets }, options: { maintainAspectRatio: false, animation: false, ...opts } });
}
function options(id, all, items) {
  const keep = el(id).value;
  el(id).innerHTML = `<option value="">${all}</option>` + items.map(([v, t]) => `<option value="${escHtml(v)}">${escHtml(t)}</option>`).join('');
  el(id).value = items.some(([v]) => String(v) === keep) ? keep : '';
}
function renderCharts() {
  const now = curMonth();
  options('c-cat', 'All categories', Object.keys(Budget.series(state, Object.keys(state.months)).reduce((a, r) => ({ ...a, ...r.cats }), cats())).map(c => [c, c]));
  options('c-goal', 'All goals', state.savings.map(g => [g.id, g.name]));
  options('c-debt', 'All debts', state.debts.map(d => [d.id, d.name || d.type]));
  const [cat, goal, debt] = ['c-cat', 'c-goal', 'c-debt'].map(id => el(id).value);
  // only months with something recorded, never future ones
  const recorded = [...new Set([...Object.keys(state.months), ...state.spend.map(x => (x.date || '').slice(0, 7)),
    ...state.savings.flatMap(g => g.tx.map(t => t.date.slice(0, 7))), ...state.debts.flatMap(d => (d.payments || []).map(p => p.date.slice(0, 7)))])]
    .filter(m => m && m <= now).sort();
  const n = +el('c-range').value;
  const months = n ? recorded.filter(m => m > shift(now, -n)) : recorded.filter(m => m >= (el('c-from').value || '0') && m <= (el('c-to').value || now));
  el('c-from').disabled = el('c-to').disabled = !!n;
  const rows = Budget.series(state, months, { cat, goal, debt }), labels = months.map(monthName);
  const set = (label, key, extra = {}) => ({ label, data: rows.map(r => r[key] === null ? null : r[key] / 100), ...extra });
  const green = '#2d6a4f', red = '#9b2226', blue = '#1a4e8a';
  const byCat = {};
  rows.forEach(r => Object.entries(r.cats).forEach(([k, v]) => byCat[k] = (byCat[k] || 0) + v));
  const sum = Object.values(byCat).reduce((a, b) => a + b, 0);
  show('cat', 'doughnut', Object.keys(byCat).map(k => `${k} ${Math.round(byCat[k] / sum * 100)}%`),
    [{ label: 'Spent', data: Object.values(byCat).map(v => v / 100), backgroundColor: ['#2d6a4f', '#c9853a', '#1a4e8a', '#9b2226', '#6b4c9a', '#4a4a46', '#0f766e', '#b45309'] }], 'No actual spending recorded for this period.');
  show('flow', 'bar', labels, [set('Income (budgeted)', 'income', { backgroundColor: green }), set('Actual spending', 'spend', { backgroundColor: red })], 'No monthly data for this period.');
  const enough = rows.filter(r => r.spend !== null).length > 1;
  show('trend', 'line', labels, [set('Actual spending', 'spend', { borderColor: red })].map(s => enough ? s : { ...s, data: s.data.map(() => null) }), 'Not enough historical data to display spending trends.');
  show('saved', 'bar', labels, [set('Net saved', 'saved', { backgroundColor: green })], 'No contributions or withdrawals in this period.');
  show('savings', 'line', labels, [set('Savings balance', 'savings', { borderColor: green })], 'No savings goals yet.');
  const goals = state.savings.filter(g => g.status !== 'archived' && (!goal || String(g.id) === goal));
  show('goals', 'bar', goals.map(g => g.name), [{ label: 'Complete', data: goals.map(g => Budget.goalInfo(g, today()).pct || 0), backgroundColor: blue }], 'No goal progress to show yet.', { indexAxis: 'y' });
  show('paid', 'bar', labels, [set('Repaid', 'paid', { backgroundColor: blue })], 'No repayments recorded in this period.');
  const chosen = state.debts.filter(d => !debt || String(d.id) === debt);
  const owedNow = chosen.reduce((t, d) => t + Budget.ledger(d).bal, 0) / 100;
  const sim = simulate(state.strategy || 'none', 0, debt), ahead = owedNow ? sim.path.slice(0, 60) : [];
  const past = rows.filter(r => r.m < now), gap = past.map(() => null);
  show('debt', 'line', [...past.map(r => monthName(r.m)), monthName(now), ...ahead.map((_, i) => monthName(shift(now, i + 1)))], [
    { label: 'Actual', data: [...past.map(r => r.owed === null ? null : r.owed / 100), owedNow, ...ahead.map(() => null)], borderColor: red },
    { label: 'Projected (estimate, dashed)', data: [...gap, owedNow, ...ahead], borderColor: blue, borderDash: [6, 4], pointRadius: 0 }], 'No outstanding debt.');
  const s = Budget.summary(state, state.month);
  el('dash').textContent = `${monthName(state.month)}: income ${gbp(s.income)}, actual spending ${gbp(s.actual)}, left after actuals ${gbp(s.leftActual)}. Today: savings ${money(state.savings.reduce((t, g) => t + Budget.balance(g), 0) / 100)}, debt ${money(state.debts.reduce((t, d) => t + Budget.ledger(d).bal, 0) / 100)}.`;
}
const later = () => { clearTimeout(chartTimer); chartTimer = setTimeout(renderCharts, 300); };
['c-range', 'c-from', 'c-to', 'c-cat', 'c-goal', 'c-debt'].forEach(id => el(id).onchange = renderCharts);
const recalcBeforeCharts = recalc;
recalc = function () { recalcBeforeCharts(); later(); };
const reportBeforeCharts = renderReport; // spending log edits only call this
renderReport = function () { reportBeforeCharts(); later(); };
renderCharts();
