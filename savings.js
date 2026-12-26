/* Savings goals screen. Calculations live in budget.js */
let editing = null;
const openHistory = new Set();
const el = id => document.getElementById(id);
const nice = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const goal = id => state.savings.find(g => g.id === id);
const changed = () => { save(state); recalc(); };

function renderSavings() {
  const all = state.savings.map(g => ({ g, i: Budget.goalInfo(g, today()) }));
  const of = s => all.filter(x => x.i.status === s);
  const sum = a => money(a.reduce((t, x) => t + x.i.saved, 0) / 100);
  const upcoming = of('active').filter(x => x.g.date && !x.i.overdue).sort((a, b) => a.g.date.localeCompare(b.g.date)).slice(0, 3);
  el('savings-overview').textContent = `Active: ${of('active').length} (${sum(of('active'))}). Completed: ${of('completed').length}. All goals: ${sum(all)}.` +
    (upcoming.length ? ' Upcoming: ' + upcoming.map(x => `${x.g.name} ${nice(x.g.date)}`).join(', ') + '.' : '');
  el('savings-list').innerHTML = all.length ? all.map(({ g, i }) => `
    <div class="goal">
      <strong>${escHtml(g.name)}</strong> · ${i.status}
      <div>${escHtml(g.note)}</div>
      <progress max="100" value="${Math.min(100, i.pct || 0)}" aria-label="${escHtml(g.name)} progress"></progress>
      <div>${money(i.saved / 100)} / ${money(i.target / 100)}${i.pct === null ? '' : ` · ${i.pct}% · ${money(i.left / 100)} to go`}</div>
      <div>${g.date ? 'By ' + nice(g.date) : ''}${i.overdue ? ' · <span class="up">date passed</span>' : ''}${i.monthly ? ` · save ${money(i.monthly / 100)} a month` : ''}</div>
      ${g.status === 'active' ? `<div class="row">
        <input type="number" id="amt-${g.id}" min="0" step="0.01" placeholder="£" aria-label="Amount">
        <input type="date" id="day-${g.id}" value="${today()}" aria-label="Date">
        <input type="text" id="memo-${g.id}" placeholder="Note" aria-label="Note">
        <button onclick="moveMoney(${g.id}, 1)">Add</button><button onclick="moveMoney(${g.id}, -1)">Withdraw</button>
      </div>` : ''}
      <details ${openHistory.has(g.id) ? 'open' : ''} ontoggle="openHistory[this.open ? 'add' : 'delete'](${g.id})"><summary>History (${g.tx.length})</summary>
        ${[...g.tx].sort((a, b) => b.date.localeCompare(a.date)).map(t => `<div>${nice(t.date)}: ${t.amount > 0 ? '+' : ''}${money(+t.amount)} ${escHtml(t.note)} <button onclick="dropTx(${g.id}, ${t.id})">Delete</button></div>`).join('')}
      </details>
      <div class="goal-actions">
        <button onclick="editGoal(${g.id})">Edit</button>
        <button onclick="setStatus(${g.id}, '${g.status === 'paused' ? 'active' : 'paused'}')">${g.status === 'paused' ? 'Resume' : 'Pause'}</button>
        <button onclick="setStatus(${g.id}, '${g.status === 'archived' ? 'active' : 'archived'}')">${g.status === 'archived' ? 'Restore' : 'Archive'}</button>
        <button onclick="dropGoal(${g.id})">Delete</button>
      </div>
    </div>`).join('') : '<p class="proj-empty">No goals yet.</p>';
}
window.moveMoney = (id, sign) => {
  const value = Math.abs(parseFloat(el('amt-' + id).value) || 0);
  if (!Budget.addTx(goal(id), sign * value, el('day-' + id).value, el('memo-' + id).value)) return alert('Enter an amount and date. You cannot withdraw more than the goal holds.');
  changed();
};
window.dropTx = (id, tx) => {
  if (!confirm('Delete this history entry?')) return;
  if (!Budget.removeTx(goal(id), tx)) return alert('That would make the balance negative.');
  changed();
};
window.setStatus = (id, status) => {
  if (status === 'archived' && !confirm('Archive this goal?')) return;
  goal(id).status = status; changed();
};
window.dropGoal = id => {
  if (!confirm('Permanently delete this goal and its history?')) return;
  state.savings = state.savings.filter(g => g.id !== id); changed();
};
const FIELDS = ['name', 'target', 'opening', 'date', 'note'];
window.editGoal = id => {
  editing = id;
  FIELDS.forEach(f => el('g-' + f).value = goal(id)[f]);
  el('goal-form').open = true; el('g-name').focus();
};
el('goal-form').querySelector('summary').onclick = () => { editing = null; FIELDS.forEach(f => el('g-' + f).value = ''); };
el('g-save').onclick = () => {
  const v = Object.fromEntries(FIELDS.map(f => [f, el('g-' + f).value.trim()]));
  if (!v.name || v.target < 0 || v.opening < 0) return alert('Give the goal a name. Amounts cannot be negative.');
  const g = editing && goal(editing);
  if (g && Budget.pence(v.opening) - Budget.pence(g.opening) + Budget.balance(g) < 0) return alert('That would make the balance negative.');
  if (g) Object.assign(g, v); else state.savings.push({ id: Date.now(), ...v, status: 'active', tx: [] });
  el('goal-form').open = false; editing = null; changed();
};
const recalcBeforeSavings = recalc;
recalc = function () { recalcBeforeSavings(); renderSavings(); };
recalc();
