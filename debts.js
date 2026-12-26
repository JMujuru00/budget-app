/* Repayment tracker screen. Calculations live in budget.js */
const editingPay = {}, openPays = new Set();
const debtById = id => state.debts.find(d => d.id === id);

function renderTracker() {
  const all = state.debts.map(d => ({ d, l: Budget.ledger(d) }));
  const sim = simulate(state.strategy || 'none'), month = Budget.summary(state, curMonth());
  const end = new Date(); end.setDate(1); end.setMonth(end.getMonth() + sim.months);
  const owed = all.reduce((t, x) => t + x.l.bal, 0);
  el('debt-overview').textContent = `Outstanding ${money(owed / 100)}. Minimum payments ${money(all.reduce((t, x) => t + (x.l.bal ? num(x.d.payment) : 0), 0))} a month. Paid this month ${money(month.debtPaid / 100)}.` +
    (!owed ? '' : sim.ok ? ` Estimated debt-free ${end.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}, estimated interest ${money(sim.interest)}.` : ' No debt-free date: payments are too low.');
  el('tracker').innerHTML = all.map(({ d, l }) => {
    const start = num(d.original) || num(d.balance), done = start - l.bal / 100;
    const field = (k, label, type = 'number') => `<input type="${type}" id="p-${k}-${d.id}" placeholder="${label}" aria-label="${label}" step="0.01" min="0">`;
    return `<div class="goal">
      <strong>${escHtml(d.name || d.type)}</strong> · ${money(l.bal / 100)} ${l.estimated ? '(includes estimates)' : ''}
      ${start > 0 ? `<progress max="100" value="${Math.max(0, done / start * 100)}" aria-label="Repaid"></progress><div>${money(done)} of ${money(start)} repaid (${Math.floor(done / start * 100)}%)</div>` : ''}
      ${d.due ? `<div>Due on day ${escHtml(d.due)}</div>` : ''}
      ${l.over ? `<div class="up">Overpaid by ${money(l.over / 100)}</div>` : ''}
      <div class="row">${field('amount', 'Paid £')}${field('date', 'Date', 'date')}${field('interest', 'Interest £ if known')}${field('principal', 'Principal £ if known')}${field('note', 'Note', 'text')}
        <button onclick="savePayment(${d.id})">${editingPay[d.id] ? 'Update' : 'Record'} payment</button></div>
      <details ${openPays.has(d.id) ? 'open' : ''} ontoggle="openPays[this.open ? 'add' : 'delete'](${d.id})"><summary>Payments (${l.rows.length})</summary>
        ${[...l.rows].reverse().map(p => `<div>${nice(p.date)}: ${money(p.paid / 100)} (interest ${money(p.interest / 100)}${p.est ? ' est.' : ''}, principal ${money(p.principal / 100)}) → ${money(p.after / 100)} ${escHtml(p.note)}
          ${p.principal < 0 ? '<span class="up">Balance rose</span>' : ''} <button onclick="editPayment(${d.id}, ${p.id})">Edit</button> <button onclick="dropPayment(${d.id}, ${p.id})">Delete</button></div>`).join('')}
      </details></div>`;
  }).join('') || '<p class="proj-empty">Add a debt above to track payments.</p>';
  all.forEach(({ d }) => el(`p-date-${d.id}`).value = today());
}
const payInput = (k, id) => el(`p-${k}-${id}`);
window.savePayment = id => {
  const v = Object.fromEntries(['amount', 'date', 'interest', 'principal', 'note'].map(k => [k, payInput(k, id).value.trim()]));
  if (!Budget.addPayment(debtById(id), v, editingPay[id])) return alert('Enter an amount and date. Interest and principal must fit within the payment.');
  delete editingPay[id]; openPays.add(id); changed();
};
window.editPayment = (id, pid) => {
  editingPay[id] = pid; renderTracker();
  const p = debtById(id).payments.find(x => x.id === pid);
  ['amount', 'date', 'interest', 'note'].forEach(k => payInput(k, id).value = p[k]);
};
window.dropPayment = (id, pid) => {
  if (!confirm('Delete this payment?')) return;
  debtById(id).payments = debtById(id).payments.filter(p => p.id !== pid); changed();
};
el('extra-pay').value = state.extraPayment || '';
el('strategy').value = state.strategy || 'none';
el('extra-pay').oninput = e => { state.extraPayment = e.target.value; changed(); };
el('strategy').onchange = e => { state.strategy = e.target.value; changed(); };
const recalcBeforeDebts = recalc;
recalc = function () { recalcBeforeDebts(); el('extra-pay').value = state.extraPayment || ''; el('strategy').value = state.strategy || 'none'; renderTracker(); };
recalc();
