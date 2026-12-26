import { initializeApp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js";
import { getFirestore, doc, onSnapshot, getDoc, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";

const app = initializeApp({
  apiKey: "AIzaSyBfz6UhkcDE8A5plsfL_4Ane_cnDx9qSFE",
  authDomain: "budget-app-2fa2f.firebaseapp.com",
  projectId: "budget-app-2fa2f",
  storageBucket: "budget-app-2fa2f.firebasestorage.app",
  messagingSenderId: "386983549544",
  appId: "1:386983549544:web:7fa7a9cfa0d5989972b9dd"
});
const auth = getAuth(app), db = getFirestore(app);
const KEY = 'budget-planner-v2', META = 'budget-sync-meta-v2';
const btn = document.getElementById('auth-btn');
const status = t => document.getElementById('sync-status').textContent = t;

let ref = null, user = null, stop = null, timer = null, edits = 0, ready = false;
let queue = Promise.resolve();
const run = job => queue = queue.then(job).catch(e => { console.error(e); status('Not synced: ' + (e.code || e.message)); });

const meta = () => JSON.parse(localStorage.getItem(META) || '{}');
const setMeta = m => localStorage.setItem(META, JSON.stringify({ ...meta(), ...m }));
const local = () => localStorage.getItem(KEY);
const core = raw => { const d = JSON.parse(raw || '{}'); return JSON.stringify([d.months, d.debts, d.spend, d.savings?.length ? d.savings : 0, +d.extraPayment || 0]); };
const hasContent = raw => {
  const d = JSON.parse(raw || '{}');
  const items = Object.values(d.months || {}).flatMap(r => [...r.income, ...Budget.lines(r)]);
  return items.some(i => i.amount !== '') || !!d.savings?.length || !!d.debts?.length || !!d.spend?.length;
};

async function push() {
  if (!ref || !ready) return;
  const data = local(), base = meta().rev || 0, seen = edits;
  if (!data) return;
  status('Syncing…');
  const result = await runTransaction(db, async tx => {
    const remote = (await tx.get(ref)).data();
    if (remote && remote.rev !== base) return { conflict: remote };
    const rev = (remote?.rev || 0) + 1;
    tx.set(ref, { data, rev, updatedAt: serverTimestamp() });
    return { rev };
  });
  if (result.conflict) return reconcile(result.conflict);
  setMeta({ rev: result.rev, dirty: edits !== seen });
  status('Synced');
}

function useRemote(remote) {
  window.applyRemote(remote.data);
  setMeta({ rev: remote.rev, dirty: false });
  status('Synced');
}

async function reconcile(remote) {
  ready = true;
  // blank device and no monthly copy yet: bring in the old cloud budget (read only)
  if (!remote && !hasContent(local())) {
    const old = (await getDoc(doc(db, 'users', user.uid))).data();
    if (old) { window.applyRemote(JSON.stringify(Budget.upgrade(JSON.parse(old.data), curMonth()))); return push(); }
  }
  if (!remote) return hasContent(local()) ? push() : status('Signed in');
  const mine = local(), m = meta(), known = m.rev > 0;
  if (core(mine) === core(remote.data)) { setMeta({ rev: remote.rev, dirty: false }); return status('Synced'); }
  if (known && remote.rev === m.rev) return m.dirty ? push() : status('Synced');
  if (!hasContent(mine) || (known && !m.dirty)) return useRemote(remote);

  const cloud = confirm('This device and the cloud have different figures.\n\nOK = use the CLOUD copy\nCancel = keep THIS DEVICE\'s copy');
  // keep the losing copy in case of a wrong choice
  localStorage.setItem('budget-planner-backup', cloud ? mine : remote.data);
  if (cloud) return useRemote(remote);
  setMeta({ rev: remote.rev, dirty: true });
  return push();
}

window.onLocalSave = () => {
  edits++;
  setMeta({ dirty: true });
  clearTimeout(timer);
  timer = setTimeout(() => run(push), 1500);
};
window.addEventListener('online', () => { if (meta().dirty) run(push); });
document.addEventListener('visibilitychange', () => { if (document.hidden && meta().dirty) run(push); });

btn.addEventListener('click', () => {
  if (user) return signOut(auth);
  signInWithPopup(auth, new GoogleAuthProvider()).catch(e => status('Sign-in failed: ' + e.code));
});

onAuthStateChanged(auth, u => {
  user = u; ready = false;
  if (stop) stop();
  stop = ref = null;
  btn.textContent = u ? 'Sign out' : 'Sign in with Google';
  if (!u) return status('This device only');
  if (meta().uid !== u.uid) setMeta({ uid: u.uid, rev: 0 });
  ref = doc(db, 'users', u.uid, 'budget', 'v2');
  status('Connecting…');
  stop = onSnapshot(ref, { includeMetadataChanges: true }, snap => {
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
    run(() => reconcile(snap.data()));
  }, e => status('Not synced: ' + e.code));
});
