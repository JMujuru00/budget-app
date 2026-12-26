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
  x.innerHTML = `<label><input type="checkbox" ${item.recurring !== false ? 'checked' : ''} onchange="${set('recurring', 'this.checked')}"> Recurring</label>` +
    (type === 'income' ? '' : `
    <select aria-label="Track actual from" onchange="${set('cat', 'this.value')};redraw()">
      <option value="">Typed actual</option>${Object.keys(cats()).map(c => `<option value="${c}"${c === item.cat ? ' selected' : ''}>Log: ${c}</option>`).join('')}
    </select>
    ${item.cat ? '' : `<input type="number" min="0" step="0.01" aria-label="Actual £" placeholder="Actual £" value="${escHtml(item.actual || '')}" oninput="${set('actual', 'this.value')}">`}
    <span class="line-diff" data-line="${item.id}"></span>`);
  row.appendChild(x);
  return row;
};

function renderSummary() {
  const m = state.month, s = Budget.summary(state, m), prev = shift(m, -1);
  document.getElementById('month-name').textContent = monthName(m) + (state.months[m] ? '' : m > curMonth() ? ' (preview)' : ' (no record)');
  Budget.lines(state).forEach(l => {
    const el = document.querySelector(`[data-line="${l.id}"]`);
    if (!el) return;
    const has = l.cat || (l.actual ?? '') !== '';
    const a = l.cat ? (s.by[l.cat] || 0) : Budget.pence(l.actual), d = Budget.pence(l.amount) - a;
    el.textContent = has ? `Actual ${gbp(a)}: ${gbp(Math.abs(d))} ${d < 0 ? 'OVER' : 'under'}` : '';
    el.classList.toggle('up', has && d < 0);
  });
  const p = state.months[prev] ? Budget.summary(state, prev) : null;
  const diff = k => {
    if (!p) return '—';
    const d = s[k] - p[k];
    return (d > 0 ? '+' : '') + gbp(d) + (p[k] ? ` (${Math.round(d / Math.abs(p[k]) * 100)}%)` : '');
  };
  const rows = [['Income', 'income'], ['Planned spending', 'planned'], ['Actual spending so far', 'actual'],
    ['Debt repayments (planned)', 'debt'], ['Debt repayments (actual)', 'debtPaid'], ['of which interest', 'debtInterest'], ['Net savings', 'saved'], ['Left, planned', 'left'], ['Left after actuals', 'leftActual']];
  document.getElementById('month-summary').innerHTML = `<table class="proj-table">
    <thead><tr><th></th><th>${monthName(m)}</th><th>vs previous</th></tr></thead>
    <tbody>${rows.map(([label, k]) => `<tr><td>${label}</td><td>${k ? gbp(s[k]) : '—'}</td><td>${k ? diff(k) : '—'}</td></tr>`).join('')}</tbody></table>`;
}
const baseRecalc = recalc;
recalc = function () { baseRecalc(); renderSummary(); };

document.getElementById('month-prev').onclick = () => goMonth(shift(state.month, -1));
document.getElementById('month-next').onclick = () => goMonth(shift(state.month, 1));
document.getElementById('month-now').onclick = () => goMonth(curMonth());
document.getElementById('apply-forward').onclick = () => {
  if (!confirm('Replace recurring lines in LATER saved months with the ones shown here?')) return;
  Budget.applyForward(state); save(state);
};
redraw();
