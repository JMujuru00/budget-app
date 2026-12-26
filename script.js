const STORAGE_KEY = 'budget-planner-v2';
const OLD_KEY = 'budget-planner-v1'; // never written to: your backup
let uid = 100;

const defaults = {
  freq: '1',
  income: [
    { id: uid++, name: 'Salary', amount: '' }
  ],
  outgoing: [
    { id: uid++, name: 'Rent / mortgage', amount: '' },
    { id: uid++, name: 'Groceries', amount: '' },
    { id: uid++, name: 'Utilities', amount: '' }
  ],
  debts: [], // { id, name, type, balance, apr, payment }
  debtInOut: true,
  spend: [], // { id, date, name, cat, amount }
  spendMonth: '',
  groups: [] // { id, name, collapsed, items: [{id, name, amount}] }
};

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(OLD_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (!data.groups) data.groups = [];
      if (!data.debts) data.debts = [];
      if (!data.spend) data.spend = [];
      if (data.debtInOut === undefined) data.debtInOut = true;
      const allIds = [
        ...Object.values(data.months || {}).flatMap(r => [...r.income, ...r.outgoing, ...r.groups, ...r.groups.flatMap(g => g.items)].map(i => ({ id: i.id }))),
        ...(data.income || []),
        ...(data.outgoing || []),
        ...(data.debts || []),
        ...(data.spend || []),
        ...(data.groups || []).flatMap(g => [g, ...(g.items || [])])
      ].map(i => i.id || 0);
      uid = Math.max(uid, ...allIds) + 1;
      return Budget.upgrade(data, curMonth());
    }
  } catch(e) {}
  return Budget.upgrade({ ...defaults, schemaVersion: 2, month: curMonth(), months: { [curMonth()]: JSON.parse(JSON.stringify({ income: defaults.income, outgoing: defaults.outgoing, groups: [], debtInOut: true, debtPayments: 0 })) } }, curMonth());
}

function save(state) {
  Budget.commit(state, curMonth());
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch(e) {}
  window.onLocalSave?.(); // set by sync.js
}

/* Replace local data with the cloud copy and redraw */
window.applyRemote = function(raw) {
  const month = state.month; // viewed month stays per device
  localStorage.setItem(STORAGE_KEY, raw);
  state = load();
  Budget.open(state, month);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  document.getElementById('freq').value = state.freq || '1';
  document.getElementById('debt-in-out').checked = state.debtInOut;
  renderList('income');
  renderList('outgoing');
  renderDebts();
  renderSpend();
  recalc();
};

let state = load();

function fmt(val) {
  const freq = parseFloat(document.getElementById('freq').value) || 1;
  const scaled = val * freq;
  return money(scaled);
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ── Flat items (income + ungrouped outgoings) ── */
function renderList(type) {
  const list = document.getElementById(type + '-list');
  list.innerHTML = '';
  state[type].forEach(item => {
    list.appendChild(makeItemRow(type, item, null));
  });
  if (type === 'outgoing') renderGroups();
}

function makeItemRow(type, item, groupId) {
  const row = document.createElement('div');
  row.className = 'row' + (groupId !== null ? ' group-item' : '');
  row.dataset.id = item.id;
  const namePh = type === 'income' ? 'Source name' : 'Expense name';
  row.innerHTML = `
    <input type="text" placeholder="${namePh}"
      value="${escHtml(item.name)}"
      oninput="${groupId !== null
        ? `updateGroupItem(${groupId},${item.id},'name',this.value)`
        : `update('${type}',${item.id},'name',this.value)`}" />
    <div class="input-prefix">
      <span>£</span>
      <input type="number" placeholder="0" min="0" step="0.01"
        value="${escHtml(item.amount)}"
        oninput="${groupId !== null
          ? `updateGroupItem(${groupId},${item.id},'amount',this.value)`
          : `update('${type}',${item.id},'amount',this.value)`}" />
    </div>
    <button class="del-btn" title="Remove"
      onclick="${groupId !== null
        ? `removeGroupItem(${groupId},${item.id})`
        : `remove('${type}',${item.id})`}">×</button>
  `;
  return row;
}

/* ── Groups ── */
function renderGroups() {
  // remove existing group blocks from the outgoing list area
  const container = document.getElementById('outgoing-list');
  container.querySelectorAll('.group-block').forEach(el => el.remove());

  state.groups.forEach(group => {
    const total = group.items.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
    const block = document.createElement('div');
    block.className = 'group-block';
    block.dataset.gid = group.id;

    const header = document.createElement('div');
    header.className = 'group-header';
    header.innerHTML = `
      <button class="group-toggle" onclick="toggleGroup(${group.id})" title="${group.collapsed ? 'Expand' : 'Collapse'}">
        <svg class="chevron ${group.collapsed ? 'collapsed' : ''}" width="12" height="12" viewBox="0 0 12 12" fill="none">
          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>
      <input type="text" class="group-name-input" placeholder="Group name"
        value="${escHtml(group.name)}"
        oninput="updateGroupName(${group.id}, this.value)" />
      <span class="group-total">${fmt(total)}</span>
      <button class="del-btn" onclick="removeGroup(${group.id})" title="Remove group">×</button>
    `;
    block.appendChild(header);

    const body = document.createElement('div');
    body.className = 'group-body' + (group.collapsed ? ' hidden' : '');

    group.items.forEach(item => {
      body.appendChild(makeItemRow('outgoing', item, group.id));
    });

    const addBtn = document.createElement('button');
    addBtn.className = 'add-btn add-btn-group';
    addBtn.textContent = '+ Add item';
    addBtn.onclick = () => addGroupItem(group.id);
    body.appendChild(addBtn);

    block.appendChild(body);
    container.appendChild(block);
  });
}

function addGroup() {
  const group = { id: uid++, name: '', collapsed: false, items: [{ id: uid++, name: '', amount: '' }] };
  state.groups.push(group);
  renderList('outgoing');
  recalc();
  save(state);
  // focus the group name input
  const container = document.getElementById('outgoing-list');
  const blocks = container.querySelectorAll('.group-block');
  const last = blocks[blocks.length - 1];
  if (last) last.querySelector('.group-name-input').focus();
}

function removeGroup(gid) {
  state.groups = state.groups.filter(g => g.id !== gid);
  renderList('outgoing');
  recalc();
  save(state);
}

function toggleGroup(gid) {
  const group = state.groups.find(g => g.id === gid);
  if (group) {
    group.collapsed = !group.collapsed;
    save(state);
    renderGroups();
  }
}

function updateGroupName(gid, value) {
  const group = state.groups.find(g => g.id === gid);
  if (group) { group.name = value; save(state); }
}

function addGroupItem(gid) {
  const group = state.groups.find(g => g.id === gid);
  if (!group) return;
  group.items.push({ id: uid++, name: '', amount: '' });
  renderGroups();
  recalc();
  save(state);
  // focus last item name input in this group
  const block = document.querySelector(`.group-block[data-gid="${gid}"]`);
  if (block) {
    const inputs = block.querySelectorAll('.group-item input[type="text"]');
    if (inputs.length) inputs[inputs.length - 1].focus();
  }
}

function removeGroupItem(gid, itemId) {
  const group = state.groups.find(g => g.id === gid);
  if (group) {
    group.items = group.items.filter(i => i.id !== itemId);
    renderGroups();
    recalc();
    save(state);
  }
}

function updateGroupItem(gid, itemId, field, value) {
  const group = state.groups.find(g => g.id === gid);
  if (group) {
    const item = group.items.find(i => i.id === itemId);
    if (item) item[field] = value;
    recalc();
    save(state);
    // update group total in header without full re-render
    const total = group.items.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
    const block = document.querySelector(`.group-block[data-gid="${gid}"]`);
    if (block) {
      const totalEl = block.querySelector('.group-total');
      if (totalEl) totalEl.textContent = fmt(total);
    }
  }
}

/* ── Flat item CRUD ── */
function update(type, id, field, value) {
  const item = state[type].find(i => i.id === id);
  if (item) item[field] = value;
  recalc();
  save(state);
}

function addItem(type) {
  state[type].push({ id: uid++, name: '', amount: '' });
  renderList(type);
  recalc();
  save(state);
  const list = document.getElementById(type + '-list');
  const inputs = list.querySelectorAll(':scope > .row input[type="text"]');
  if (inputs.length) inputs[inputs.length - 1].focus();
}

function remove(type, id) {
  state[type] = state[type].filter(i => i.id !== id);
  renderList(type);
  recalc();
  save(state);
}

/* ── Recalc ── */
function recalc() {
  const totalIn  = state.income.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
  const flatOut  = state.outgoing.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
  const groupOut = state.groups.reduce((s, g) =>
    s + g.items.reduce((gs, i) => gs + (parseFloat(i.amount) || 0), 0), 0);
  const debtOut  = Budget.summary(state, state.month).debt / 100;
  const totalOut = flatOut + groupOut + debtOut;
  const left     = Math.round((totalIn - totalOut) * 100) / 100;
  const max      = Math.max(totalIn, 0.01);

  document.getElementById('total-income').textContent   = fmt(totalIn);
  document.getElementById('total-outgoing').textContent = fmt(totalOut);
  document.getElementById('sec-income').textContent     = fmt(totalIn);
  document.getElementById('sec-outgoing').textContent   = fmt(totalOut);

  const leftEl = document.getElementById('left-over');
  leftEl.textContent = fmt(left);
  leftEl.className = 'card-value' + (left > 0 ? ' positive' : left < 0 ? ' negative' : '');

  const iPct = Math.min(100, Math.round((totalIn  / max) * 100));
  const oPct = Math.min(100, Math.round((totalOut / max) * 100));
  const lPct = left >= 0 ? Math.min(100, Math.round((left / max) * 100)) : 0;

  document.getElementById('bar-i').style.width = iPct + '%';
  document.getElementById('bar-o').style.width = oPct + '%';
  document.getElementById('bar-l').style.width = lPct + '%';

  if (totalIn > 0) {
    document.getElementById('pct-i').textContent = '100%';
    document.getElementById('pct-o').textContent = Math.round((totalOut / totalIn) * 100) + '%';
    document.getElementById('pct-l').textContent = Math.round((Math.max(0, left) / totalIn) * 100) + '%';
  } else {
    ['pct-i','pct-o','pct-l'].forEach(id => document.getElementById(id).textContent = '—');
  }
  renderProjection();
  renderReport();
}

/* ── Frequency ── */
document.getElementById('freq').addEventListener('change', function() {
  state.freq = this.value;
  save(state);
  recalc();
  // re-render group totals with new freq
  renderGroups();
});

/* ── Init ── */
document.getElementById('freq').value = state.freq || '1';
renderList('income');
renderList('outgoing');
recalc();

/* ── Debts ── */
const DEBT_TYPES = ['Credit card', 'Loan', 'Overdraft', 'BNPL', 'Car finance'];
function num(v) { return parseFloat(v) || 0; }
function money(v) {
  const pence = Math.round(v * 100) || 0; // || 0 stops "-£0.00"
  return (pence / 100).toLocaleString('en-GB', { style: 'currency', currency: 'GBP' });
}

function renderDebts() {
  const el = document.getElementById('debt-list');
  el.innerHTML = '';
  state.debts.forEach(d => {
    const f = (key, label, step) => `<label>${label}
      <input type="number" min="0" step="${step}" placeholder="0" value="${escHtml(d[key])}"
        oninput="updateDebt(${d.id},'${key}',this.value)" /></label>`;
    const b = document.createElement('div');
    b.className = 'debt-block';
    b.innerHTML = `
      <div class="row">
        <input type="text" placeholder="Debt name" value="${escHtml(d.name)}"
          oninput="updateDebt(${d.id},'name',this.value)" />
        <select class="debt-type" onchange="updateDebt(${d.id},'type',this.value)">
          ${DEBT_TYPES.map(t => `<option${t === d.type ? ' selected' : ''}>${t}</option>`).join('')}
        </select>
        <button class="del-btn" title="Remove" onclick="removeDebt(${d.id})">×</button>
      </div>
      <div class="debt-fields">
        ${f('balance', 'Starting balance £', '0.01')}${f('original', 'Original £ (optional)', '0.01')}${f('due', 'Due day (1-31)', '1')}${f('apr', 'APR %', '0.01')}${f('payment', 'Minimum payment £', '0.01')}
      </div>`;
    el.appendChild(b);
  });
}
function addDebt() {
  state.debts.push({ id: uid++, name: '', type: 'Credit card', balance: '', apr: '', payment: '' });
  renderDebts(); recalc(); save(state);
  const bl = document.querySelectorAll('#debt-list .debt-block');
  bl[bl.length - 1].querySelector('input[type="text"]').focus();
}
function removeDebt(id) {
  if (!confirm('Delete this debt and its payment history?')) return;
  state.debts = state.debts.filter(d => d.id !== id);
  renderDebts(); recalc(); save(state);
}
function updateDebt(id, field, value) {
  const d = state.debts.find(x => x.id === id);
  if (d) d[field] = value;
  recalc(); save(state);
}

/* strategy: 'none' = fixed payments only | 'avalanche' / 'snowball' = freed payments roll to next target */
function simulate(strategy, bonus = 0, only = '') {
  const path = [];
  const d = state.debts.filter(x => !only || String(x.id) === only)
    .map(x => ({ name: x.name || x.type, bal: Budget.ledger(x).bal / 100, apr: num(x.apr), pay: num(x.payment), done: 0 }))
    .filter(x => x.bal > 0);
  let m = 0, interest = 0;
  while (d.some(x => !x.done) && m < 600) {
    m++;
    let extra = bonus + num(state.extraPayment);
    d.forEach(x => {
      if (x.done) { extra += x.pay; return; }
      const i = x.bal * x.apr / 1200;
      x.bal += i; interest += i;
      const p = Math.min(x.pay, x.bal);
      x.bal -= p;
      if (x.bal < 0.005) { x.bal = 0; x.done = m; extra += x.pay - p; }
    });
    if (strategy !== 'none' && extra > 0) {
      const t = d.filter(x => !x.done).sort(strategy === 'avalanche' ? (a, b) => b.apr - a.apr : (a, b) => a.bal - b.bal);
      for (const x of t) {
        const p = Math.min(extra, x.bal);
        x.bal -= p; extra -= p;
        if (x.bal < 0.005) { x.bal = 0; x.done = m; }
        if (extra <= 0) break;
      }
    }
    path.push(d.reduce((t, x) => t + x.bal, 0));
  }
  return { months: m, ok: d.every(x => x.done), interest, debts: d, path };
}

function renderProjection() {
  const el = document.getElementById('proj-body');
  document.getElementById('sec-debt').textContent = money(state.debts.reduce((s, d) => s + Budget.ledger(d).bal, 0) / 100);
  const act = state.debts.filter(d => Budget.ledger(d).bal > 0);
  if (!act.length) { el.innerHTML = '<p class="proj-empty">Add a debt with a balance to see projections.</p>'; return; }

  const R = { none: simulate('none'), avalanche: simulate('avalanche'), snowball: simulate('snowball') };
  const keys = ['none', 'avalanche', 'snowball'];
  const dt = m => { const x = new Date(); x.setMonth(x.getMonth() + m); return x.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }); };
  const row = (label, fn, cls) => `<tr class="${cls || ''}"><td>${label}</td>${keys.map(k => `<td>${fn(R[k])}</td>`).join('')}</tr>`;

  const warn = act.filter(d => num(d.apr) > 0 && num(d.payment) <= Budget.ledger(d).bal / 100 * num(d.apr) / 1200).map(d => d.name || d.type);

  el.innerHTML = `
    ${warn.length ? `<p class="proj-warn">Payment doesn't cover monthly interest: ${warn.map(escHtml).join(', ')}</p>` : ''}
    <div class="proj-scroll"><table class="proj-table">
      <thead><tr><th></th><th>As set</th><th>Avalanche</th><th>Snowball</th></tr></thead>
      <tbody>
        ${row('Debt-free', r => r.ok ? dt(r.months) : 'Never', 'strong')}
        ${row('Months', r => r.ok ? r.months : '600+')}
        ${row('Total repaid', r => r.ok ? money(r.interest + act.reduce((s, d) => s + Budget.ledger(d).bal, 0) / 100) : '—')}
        ${row('Total interest', r => r.ok ? money(r.interest) : '—')}
        ${row('Saved vs as set', r => r.ok && R.none.ok ? money(R.none.interest - r.interest) : '—')}
        <tr class="sep"><td colspan="4">Cleared by</td></tr>
        ${R.none.debts.map((_, i) => `<tr><td>${escHtml(R.none.debts[i].name)}</td>${keys.map(k => `<td>${R[k].debts[i].done ? dt(R[k].debts[i].done) : 'Never'}</td>`).join('')}</tr>`).join('')}
      </tbody>
    </table></div>
    <p class="proj-note">As set: your fixed payments, nothing rolls over. Avalanche / Snowball: when a debt clears, its payment rolls into the next target (highest APR / smallest balance). Estimates only: monthly interest at the current APR (blank = 0%), no promotional rate changes, no new spending. Avalanche and snowball include your extra monthly amount.</p>`;
}

/* ── Spending log + cut-back report ── */
function cats() { // 1 = essential, 0 = discretionary
  return { 'Housing': 1, 'Utilities': 1, 'Groceries': 1, 'Transport': 1, 'Bills': 1, 'Health': 1,
           'Eating out': 0, 'Entertainment': 0, 'Shopping': 0, 'Subscriptions': 0, 'Other': 0 };
}
function pad(n) { return String(n).padStart(2, '0'); }
function curMonth() { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
function today() { return curMonth() + '-' + pad(new Date().getDate()); }
function prevMonth(k) { let [y, m] = k.split('-').map(Number); m--; if (!m) { m = 12; y--; } return y + '-' + pad(m); }

function renderSpend() {
  const el = document.getElementById('spend-list');
  el.innerHTML = '';
  const C = Object.keys(cats());
  state.spend.filter(s => (s.date || '').slice(0, 7) === state.spendMonth)
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .forEach(s => {
      const r = document.createElement('div');
      r.className = 'spend-row';
      r.dataset.id = s.id;
      r.innerHTML = `
        <input type="date" value="${escHtml(s.date)}" oninput="updateSpend(${s.id},'date',this.value)" />
        <input type="text" placeholder="What for" value="${escHtml(s.name)}" oninput="updateSpend(${s.id},'name',this.value)" />
        <select onchange="updateSpend(${s.id},'cat',this.value)">${C.map(c => `<option${c === s.cat ? ' selected' : ''}>${c}</option>`).join('')}</select>
        <div class="input-prefix"><span>£</span>
          <input type="number" min="0" step="0.01" placeholder="0" value="${escHtml(s.amount)}" oninput="updateSpend(${s.id},'amount',this.value)" /></div>
        <button class="del-btn" title="Remove" onclick="removeSpend(${s.id})">×</button>`;
      el.appendChild(r);
    });
}
function addSpend() {
  const mk = state.spendMonth;
  const s = { id: uid++, date: mk === curMonth() ? today() : mk + '-01', name: '', cat: 'Groceries', amount: '' };
  state.spend.push(s);
  renderSpend(); renderReport(); save(state);
  const row = document.querySelector(`.spend-row[data-id="${s.id}"] input[type="text"]`);
  if (row) row.focus();
}
function removeSpend(id) {
  state.spend = state.spend.filter(s => s.id !== id);
  renderSpend(); renderReport(); save(state);
}
function updateSpend(id, field, value) {
  const s = state.spend.find(x => x.id === id);
  if (s) s[field] = value;
  renderReport(); save(state);
}

function renderReport() {
  const el = document.getElementById('report-body');
  const mk = state.spendMonth || curMonth();
  const inM = k => state.spend.filter(s => (s.date || '').slice(0, 7) === k);
  const sum = (a, c) => a.filter(s => !c || s.cat === c).reduce((t, s) => t + num(s.amount), 0);
  const cur = inM(mk), prev = inM(prevMonth(mk));
  const spent = sum(cur);
  document.getElementById('sec-spend').textContent = money(spent);
  if (!cur.length) { el.innerHTML = '<p class="proj-empty">Log spending for this month to get a report.</p>'; return; }

  const C = cats();
  const inc = state.income.reduce((s, i) => s + num(i.amount), 0);
  const out = state.outgoing.reduce((s, i) => s + num(i.amount), 0)
    + state.groups.reduce((s, g) => s + g.items.reduce((t, i) => t + num(i.amount), 0), 0)
    + Budget.summary(state, mk).debt / 100;
  const extra = Budget.summary(state, mk).extra / 100;
  const real = Math.round((inc - out - extra) * 100) / 100;

  const rows = Object.keys(C).map(c => ({ c, ess: C[c], now: sum(cur, c), was: sum(prev, c) }))
    .filter(r => r.now || r.was).sort((a, b) => b.now - a.now);
  const disc = rows.filter(r => !r.ess && r.now > 0);
  const discT = disc.reduce((s, r) => s + r.now, 0);
  const need = real < 0 ? -real : 0;
  const pct = need > 0 ? 0.5 : 0.2;
  const cutT = discT * pct;

  const L = [];
  L.push(`Planned left over ${money(inc - out)} − spending outside the plan ${money(extra)} = <b class="${real < 0 ? 'up' : ''}">${money(real)}</b>`);
  if (discT) L.push(`Discretionary: ${money(discT)} (${Math.round(discT / spent * 100)}% of spend${inc > 0 ? ', ' + Math.round(discT / inc * 100) + '% of income' : ''})`);
  if (!disc.length) {
    L.push('No discretionary spending logged. To fix a shortfall, cut from Outgoings or raise income.');
  } else {
    disc.forEach(r => {
      const up = r.was > 0 && r.now > r.was ? ` <span class="up">▲ ${money(r.now - r.was)} vs last month</span>` : '';
      L.push(`Cut <b>${r.c}</b>: ${money(r.now)} → ${money(r.now * (1 - pct))} (−${Math.round(pct * 100)}%)${up}`);
    });
    if (need > 0) L.push(cutT >= need
      ? `Shortfall ${money(need)}. These cuts save ${money(cutT)}: covered.`
      : `Shortfall ${money(need)}. These cuts save ${money(cutT)}: still short ${money(need - cutT)}. Review essentials and Outgoings.`);
    const bonus = Math.max(0, cutT - need);
    if (bonus > 0 && state.debts.some(d => num(d.balance) > 0)) {
      const a = simulate('avalanche'), b = simulate('avalanche', bonus);
      if (a.ok && b.ok) L.push(`Put ${money(bonus)}/mo extra on debt (avalanche): ${a.months - b.months} months sooner, ${money(a.interest - b.interest)} less interest.`);
    }
  }

  el.innerHTML = `
    <div class="proj-scroll"><table class="proj-table">
      <thead><tr><th></th><th>This month</th><th>Last month</th><th>Share</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td>${r.c}${r.ess ? ' <span class="tag-ess">(essential)</span>' : ''}</td>
        <td>${money(r.now)}</td><td>${r.was ? money(r.was) : '—'}</td><td>${Math.round(r.now / spent * 100)}%</td></tr>`).join('')}</tbody>
    </table></div>
    <ul class="rep-list">${L.map(l => `<li>${l}</li>`).join('')}</ul>
    <p class="proj-note">Cut targets: ${pct * 100}% of each discretionary category (${need > 0 ? '50% because you are overspent' : '20% default'}). Month shown follows the Spending log.</p>`;
}

state.spendMonth = state.spendMonth || curMonth();
document.getElementById('spend-month').value = state.spendMonth;
document.getElementById('spend-month').addEventListener('change', function() {
  goMonth(this.value || curMonth());
});
renderSpend();

document.getElementById('debt-in-out').checked = state.debtInOut;
document.getElementById('debt-in-out').addEventListener('change', function() {
  state.debtInOut = this.checked;
  save(state);
  recalc();
});
renderDebts();
recalc();
