/* Month selector, per-line actuals and monthly summary */
const gbp = p => money(p / 100);
const monthName = m => new Date(m + '-15').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const shift = (m, n) => { const [y, k] = m.split('-').map(Number), d = new Date(y, k - 1 + n, 15); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };

function redraw() {
  document.getElementById('spend-month').value = state.month;
  document.getElementById('debt-in-out').checked = state.debtInOut;
  renderList('income'); renderList('outgoing'); renderDebts(); renderSpend(); recalc();
}
window.goMonth = m => {
  Budget.commit(state, curMonth());
  Budget.open(state, m);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); // viewing is not an edit
  redraw();
};

const baseRow = makeItemRow;
makeItemRow = function (type, item, groupId = null) {
  const row = baseRow(type, item, groupId);
  const set = (field, value) => groupId !== null
    ? `updateGroupItem(${groupId},${item.id},'${field}',${value})`
    : `update('${type}',${item.id},'${field}',${value})`;
  const x = document.createElement('div');
  x.className = 'line-extra';
  x.innerHTML = `<label><input type="checkbox" ${item.recurring !== false ? 'checked' : ''} onchange="${set('recurring', 'this.checked')}"> Recurring</label>`;
  row.appendChild(x);
  return row;
};

function renderSummary() {
  const m = state.month, s = Budget.summary(state, m), prev = shift(m, -1);
  document.getElementById('month-name').textContent = monthName(m) + (state.months[m] ? '' : m > curMonth() ? ' (preview)' : ' (no record)');
  const p = state.months[prev] ? Budget.summary(state, prev) : null;
  const diff = k => {
    if (!p) return '—';
    const d = s[k] - p[k];
    return (d > 0 ? '+' : '') + gbp(d) + (p[k] ? ` (${Math.round(d / Math.abs(p[k]) * 100)}%)` : '');
  };
  const rows = [['Income', 'income'], ['Fixed outgoings', 'fixed'], ['Debt repayments', 'debt'], ['Left over', 'left'],
    ['Spending log', 'spent'], ['Left after spending', 'leftAfter']];
  document.getElementById('month-summary').innerHTML = `<table class="proj-table">
    <thead><tr><th></th><th>${monthName(m)}</th><th>vs previous</th></tr></thead>
    <tbody>${rows.map(([label, k]) => `<tr><td>${label}</td><td>${gbp(s[k])}</td><td>${diff(k)}</td></tr>`).join('')}</tbody></table>`;
}
/* recalc() and spending log edits both call renderReport, so hook in there */
const baseReport = renderReport;
renderReport = function () {
  baseReport();
  const s = Budget.summary(state, state.month), left = s.leftAfter / 100;
  const card = document.getElementById('left-over');
  card.textContent = fmt(left);
  card.className = 'card-value' + (left > 0 ? ' positive' : left < 0 ? ' negative' : '');
  const share = s.income ? Math.max(0, Math.round(s.leftAfter / s.income * 100)) : null;
  document.getElementById('bar-l').style.width = Math.min(100, share || 0) + '%';
  document.getElementById('pct-l').textContent = share === null ? '—' : share + '%';
  renderSummary();
};

document.getElementById('month-prev').onclick = () => goMonth(shift(state.month, -1));
document.getElementById('month-next').onclick = () => goMonth(shift(state.month, 1));
document.getElementById('month-now').onclick = () => goMonth(curMonth());
document.getElementById('apply-forward').onclick = () => {
  if (!confirm('Replace recurring lines in LATER saved months with the ones shown here?')) return;
  Budget.applyForward(state); save(state);
};
redraw();
