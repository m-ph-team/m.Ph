// m.Ph accounts + family sync (Firebase Auth + Firestore).
// The app keeps working from localStorage; when someone signs in, the lists are kept in
// homes/{homeId}/{items|hist|rems|lib|log}/{id} so everyone in the family sees the same fridge.
import CONFIG from './firebase-config.js';
// the Firebase code (650 KB) is only downloaded once the project settings are filled in
const {
  initializeApp, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserPopupRedirectResolver,
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithPopup,
  GoogleAuthProvider, signOut, updateProfile, sendPasswordResetEmail,
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, collection, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, writeBatch, arrayUnion, arrayRemove, serverTimestamp,
  connectAuthEmulator, connectFirestoreEmulator,
} = CONFIG ? await import('./vendor/firebase.js') : {};

const M = window.MPH;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const W = {
  ar: {
    acc: 'الحساب والعائلة', accSoon: 'ستتوفر الحسابات قريبًا. بياناتك الآن محفوظة على هذا الجوال فقط.',
    accWhy: 'سجّل الدخول لحفظ بياناتك، والاطلاع عليها من أكثر من جوال، ومشاركتها مع عائلتك.',
    email: 'البريد الإلكتروني', pass: 'كلمة المرور', yourName: 'اسمك', login: 'دخول', signup: 'حساب جديد', haveAcc: 'لديّ حساب',
    noAcc: 'ليس لديّ حساب', google: 'الدخول بحساب Google', forgot: 'نسيت كلمة المرور؟', out: 'تسجيل الخروج',
    hello: 'مرحبًا {n}', synced: 'بياناتك محفوظة ومتزامنة ✓', offline: 'لا يوجد اتصال بالإنترنت: ستُرفع التعديلات عند عودة الاتصال',
    famCode: 'رمز العائلة', famHint: 'أرسل الرمز إلى أفراد عائلتك ليُدخلوه في جوالاتهم ويروا الثلاجة نفسها.', share: 'شارك الرمز',
    members: 'أفراد العائلة', join: 'انضم إلى عائلة', joinHint: 'هل لديك رمز من أحد أفراد عائلتك؟ اكتبه هنا.', joinBtn: 'انضم',
    joinQ: 'هل تريد الانضمام إلى هذه العائلة؟', joinWhat: 'ماذا نفعل بالأدوية والمنتجات الموجودة لديك الآن؟',
    joinWith: 'انضم وأضف أدويتي إلى ثلاجتهم', joinWithHint: 'ستُضاف أدويتك ومنتجاتك الحالية إلى ثلاجة العائلة ويراها الجميع.',
    joinWithout: 'انضم بدون أدويتي', joinWithoutHint: 'سترى ثلاجة العائلة فقط، ولن تُضاف إليها أدويتك الحالية.',
    joinBack: 'تراجع، وأبقِ كل شيء كما هو', joined: 'انضممت إلى العائلة ✓',
    badCode: 'الرمز غير صحيح، تحقّق منه', needEP: 'اكتب البريد الإلكتروني وكلمة المرور', needName: 'اكتب اسمك', welcome: 'تم تسجيل الدخول ✓',
    resetSent: 'أرسلنا رابطًا إلى بريدك الإلكتروني', outQ: 'هل تريد تسجيل الخروج؟ ستبقى بياناتك محفوظة في حسابك.',
    shareMsg: 'انضم إلى ثلاجة العائلة في تطبيق الصيدلية الصغيرة. الرمز: {c}', copied: 'انسخ الرمز',
    you: '(أنت)', owner: 'صاحب الحساب', wait: 'يُرجى الانتظار…', leave: 'غادر العائلة',
    al: 'التنبيهات على الجوال والبريد الإلكتروني',
    alWhy: 'تصلك تنبيهات عندما يقترب دواء من انتهاء صلاحيته، أو تخرج حرارة الثلاجة عن النطاق، أو يحين موعد الدواء، حتى والتطبيق مغلق.',
    alPushOn: 'فعّل الإشعارات على هذا الجوال', alPushOff: 'أوقف الإشعارات على هذا الجوال', alPushIs: '✓ الإشعارات مفعّلة على هذا الجوال',
    alMail: 'التنبيهات عبر البريد الإلكتروني', alMailOn: 'فعّل', alMailOff: 'أوقف', alMailIs: '✓ تصل التنبيهات إلى {m}',
    alTest: 'أرسل لي تنبيهًا تجريبيًا', alLocal: 'هذا تنبيه من الجوال نفسه ✓ (وسيصل تنبيه الخادم بعده)', alCode: 'رمز هذا الجوال: {c}', alNoShow: 'رفض الآيفون عرض الإشعار: {e}', alTestSent: 'سيصلك تنبيه تجريبي خلال دقائق ✓', alDone: 'تم ✓',
    alBlocked: 'الإشعارات موقوفة لهذا التطبيق. فعّلها من إعدادات الجوال أو المتصفح.',
    alIos: 'على الآيفون: أضف التطبيق أولًا إلى الشاشة الرئيسية بالخطوات الموضحة أعلاه، وافتحه من أيقونته، ثم فعّل الإشعارات.',
    alSoon: 'التنبيهات قيد التجهيز، حاول بعد بضع دقائق', alNoSupport: 'هذا المتصفح لا يدعم الإشعارات. جرّب كروم أو سفاري.', needMail: 'اكتب البريد الإلكتروني',
    fr: 'الثلاجة الذكية', frSignIn: 'سجّل الدخول أولًا، ثم اربط الثلاجة بعائلتك.',
    frHow: 'امسح الملصق المربع الموجود على الثلاجة بكاميرا الجوال، أو اكتب الرمز المكتوب أسفله.',
    frScan: 'امسح ملصق الثلاجة', frLink: 'اربط', frCode: 'رمز الثلاجة',
    frLinkQ: 'هل تريد ربط الثلاجة {id} بعائلتك؟ سيتمكن جميع أفراد العائلة من رؤية حرارتها وفتحها.',
    frLinked: 'رُبطت الثلاجة ✓', frAlready: 'الثلاجة مرتبطة بعائلتك مسبقًا ✓',
    frNotFound: 'لم نجد ثلاجة بهذا الرمز. تأكد أن الثلاجة تعمل ومتصلة بشبكة Wi-Fi، ثم حاول بعد دقيقة.',
    frTaken: 'هذه الثلاجة مرتبطة بعائلة أخرى.', frOn: 'متصلة الآن', frOff: 'غير متصلة · آخر اتصال {d}', frNever: 'لم تتصل بعد',
    frCards: 'بطاقات الفتح', frNoCards: 'لا توجد بطاقات. اضغط «أضف بطاقة» وقرّب البطاقة من القارئ.',
    frAddCard: 'أضف بطاقة', frLearn: 'قرّب البطاقة الجديدة من قارئ الثلاجة خلال 30 ثانية', frLearning: 'الثلاجة بانتظار البطاقة…',
    frCard: 'بطاقة {n}', frDelCardQ: 'هل تريد حذف هذه البطاقة؟ لن تتمكن من فتح الثلاجة بها بعد ذلك.', frUnlink: 'إلغاء ربط الثلاجة',
    frUnlinkQ: 'هل تريد إلغاء ربط الثلاجة بعائلتك؟ يمكنك ربطها مرة أخرى بالملصق.', frUnlinked: 'أُلغي ربط الثلاجة',
    frDoorOpen: 'الباب مفتوح', frDoorShut: 'الباب مغلق', frDoorInv: 'اعكس حالة الباب', frDoorInvHint: 'إذا ظهر الباب مفتوحًا وهو مغلق، فاضغط الزر أدناه.', frDoorInvDone: 'أُرسل الأمر، وستتحدّث حالة الباب خلال ثوانٍ', frNoLock: 'يعمل القفل وحده ببطاقته الخاصة، ويعرض التطبيق الحرارة والرطوبة والتنبيهات.', frOffline: 'الثلاجة غير متصلة بالإنترنت حاليًا',
    e: {
      'auth/invalid-credential': 'البريد الإلكتروني أو كلمة المرور غير صحيحة', 'auth/wrong-password': 'كلمة المرور غير صحيحة',
      'auth/user-not-found': 'لا يوجد حساب بهذا البريد الإلكتروني', 'auth/email-already-in-use': 'هذا البريد الإلكتروني مسجّل مسبقًا. اضغط «لديّ حساب»',
      'auth/weak-password': 'يجب أن تتكون كلمة المرور من 6 أحرف أو أكثر', 'auth/invalid-email': 'البريد الإلكتروني غير صحيح',
      'auth/network-request-failed': 'لا يوجد اتصال بالإنترنت', 'auth/popup-closed-by-user': 'أُغلقت نافذة Google',
      'auth/too-many-requests': 'محاولات كثيرة، حاول بعد قليل', 'auth/unauthorized-domain': 'موقع التطبيق غير مضاف في إعدادات الحسابات',
      x: 'حدث خطأ، حاول مرة أخرى',
    },
  },
  en: {
    acc: 'Account & family', accSoon: 'Accounts are coming soon. For now your data is saved on this phone only.',
    accWhy: 'Sign in so your data is saved, works on more than one phone, and can be shared with your family.',
    email: 'Email', pass: 'Password', yourName: 'Your name', login: 'Sign in', signup: 'Create account', haveAcc: 'I have an account',
    noAcc: "I don't have an account", google: 'Continue with Google', forgot: 'Forgot password?', out: 'Sign out',
    hello: 'Hi {n}', synced: 'Your data is saved and in sync ✓', offline: 'Offline: changes will upload when you are back online',
    famCode: 'Family code', famHint: 'Send this code to your family. They enter it on their phones and see the same fridge.', share: 'Share code',
    members: 'Family members', join: 'Join a family', joinHint: 'Got a code from someone in your family? Enter it here.', joinBtn: 'Join',
    joinQ: 'Join this family?', joinWhat: 'What should we do with the medicines and products you have now?',
    joinWith: 'Join and add my medicines', joinWithHint: 'Your current medicines and products are added to the family fridge for everyone to see.',
    joinWithout: 'Join without my medicines', joinWithoutHint: "You'll see the family fridge only. Your current medicines are not added to it.",
    joinBack: 'Never mind, keep things as they are', joined: 'You joined the family ✓',
    badCode: 'Wrong code, check it again', needEP: 'Enter your email and password', needName: 'Enter your name', welcome: 'Signed in ✓',
    resetSent: 'We emailed you a reset link', outQ: 'Sign out? Your data stays saved in your account.',
    shareMsg: 'Join our family fridge in the Mini Pharmacy app. Code: {c}', copied: 'Copy the code',
    you: '(you)', owner: 'Owner', wait: 'One moment…', leave: 'Leave this family',
    al: 'Alerts on phone and email',
    alWhy: 'Get alerts when a medicine is about to expire, the fridge temperature goes out of range, or it is medicine time. Even when the app is closed.',
    alPushOn: 'Turn on notifications on this phone', alPushOff: 'Turn off notifications on this phone', alPushIs: '✓ Notifications are on for this phone',
    alMail: 'Email alerts', alMailOn: 'Turn on', alMailOff: 'Turn off', alMailIs: '✓ Alerts go to {m}',
    alTest: 'Send me a test alert', alLocal: 'This alert comes from the phone itself ✓ (the server one follows)', alCode: 'This phone\'s code: {c}', alNoShow: 'The phone refused to show the notification: {e}', alTestSent: 'A test alert will arrive within a few minutes ✓', alDone: 'Done ✓',
    alBlocked: 'Notifications are blocked for this app. Turn them on in the phone or browser settings.',
    alIos: 'On iPhone: first add the app to your Home Screen with the steps above, open it from its icon, then turn on notifications.',
    alSoon: 'Alerts are getting ready, try again in a few minutes', alNoSupport: "This browser doesn't support notifications. Try Chrome or Safari.", needMail: 'Enter the email',
    fr: 'Smart fridge', frSignIn: 'Sign in first, then link the fridge to your family.',
    frHow: 'Scan the QR sticker on the fridge with your phone camera, or type the code printed under it.',
    frScan: 'Scan the fridge sticker', frLink: 'Link', frCode: 'Fridge code',
    frLinkQ: 'Link fridge {id} to your family? Everyone in the family will see its temperature and can open it.',
    frLinked: 'Fridge linked ✓', frAlready: 'This fridge is already linked to your family ✓',
    frNotFound: "No fridge with this code. Make sure it's on and connected to Wi-Fi, then try again in a minute.",
    frTaken: 'This fridge is linked to another family.', frOn: 'Online now', frOff: 'Offline · last seen {d}', frNever: 'Not connected yet',
    frCards: 'Unlock cards', frNoCards: 'No cards yet. Tap “Add card” and hold the card to the reader.',
    frAddCard: 'Add card', frLearn: 'Hold the new card to the fridge reader within 30 seconds', frLearning: 'The fridge is waiting for the card…',
    frCard: 'Card {n}', frDelCardQ: 'Remove this card? It will no longer open the fridge.', frUnlink: 'Unlink fridge',
    frUnlinkQ: 'Unlink the fridge from your family? You can link it again with the sticker.', frUnlinked: 'Fridge unlinked',
    frDoorOpen: 'Door open', frDoorShut: 'Door closed', frDoorInv: 'Flip door state', frDoorInvHint: 'If the door shows open while it is closed, tap the button below.', frDoorInvDone: 'Sent. The door state will update in a few seconds', frNoLock: 'The lock works on its own with its own card; the app shows temperature, humidity and alerts.', frOffline: 'The fridge is offline right now',
    e: {
      'auth/invalid-credential': 'Wrong email or password', 'auth/wrong-password': 'Wrong password',
      'auth/user-not-found': 'No account with this email', 'auth/email-already-in-use': 'This email already has an account. Tap “I have an account”',
      'auth/weak-password': 'Password needs 6 or more characters', 'auth/invalid-email': 'That email looks wrong',
      'auth/network-request-failed': 'No internet', 'auth/popup-closed-by-user': 'The Google window was closed',
      'auth/too-many-requests': 'Too many tries, wait a little', 'auth/unauthorized-domain': "The app's site isn't added in the account settings",
      x: 'Something went wrong, try again',
    },
  },
};
const w = (k, v = {}) => (W[M.lang()][k] ?? k).replace(/\{(\w+)\}/g, (m, x) => v[x] ?? '');
const errMsg = (e) => W[M.lang()].e[e?.code] || W[M.lang()].e.x;

const COLLS = ['items', 'hist', 'rems', 'lib', 'log'];
const SHARED_PREFS = ['min', 'max', 'days', 'auto', 'pin'];
let auth = null, db = null, user = null, home = null, homeDoc = null;
let unsubs = [], last = {}, ready = {}, mode = 'in', busy = false;

/* ---------- account card in Settings ---------- */
function card() {
  let c = $('#acct');
  if (!c) {
    c = document.createElement('div');
    c.className = 'card'; c.id = 'acct';
    $('#sub-fam .subbody').append(c);
  }
  return c;
}
function render() {
  renderFridge();
  renderAlerts();
  const c = card();
  if (!CONFIG) { c.innerHTML = `<b>${w('acc')}</b><p class="note">${w('accSoon')}</p>`; return; }
  if (busy) { c.innerHTML = `<b>${w('acc')}</b><p class="note">${w('wait')}</p>`; return; }
  if (!user) {
    const up = mode === 'up';
    c.innerHTML = `<b>${w('acc')}</b><p class="note">${w('accWhy')}</p>
      <div class="accf">
        ${up ? `<input type="text" id="a-name" autocomplete="name" placeholder="${w('yourName')}">` : ''}
        <input type="email" id="a-email" autocomplete="email" inputmode="email" dir="ltr" placeholder="${w('email')}">
        <input type="password" id="a-pass" autocomplete="${up ? 'new-password' : 'current-password'}" dir="ltr" placeholder="${w('pass')}">
        <button class="btn wide" type="button" data-acc="${up ? 'signup' : 'login'}">${w(up ? 'signup' : 'login')}</button>
        <button class="btn alt wide" type="button" data-acc="google">${w('google')}</button>
        <div class="acclinks"><button type="button" class="link" data-acc="mode">${w(up ? 'haveAcc' : 'noAcc')}</button>
        ${up ? '' : `<button type="button" class="link" data-acc="forgot">${w('forgot')}</button>`}</div>
      </div>`;
    return;
  }
  const h = homeDoc || {};
  const names = h.names || {};
  const mem = (h.members || []).map((id) => `<li>${esc(names[id] || '—')} ${id === user.uid ? w('you') : ''}${id === h.owner ? ` <small>· ${w('owner')}</small>` : ''}</li>`).join('');
  c.innerHTML = `<b>${w('acc')}</b>
    <p class="note">${w('hello', { n: esc(user.displayName || user.email || '') })}<br>${navigator.onLine ? w('synced') : w('offline')}</p>
    ${h.code ? `<div class="famcode"><span>${w('famCode')}</span><b dir="ltr">${esc(h.code)}</b></div>
    <p class="note">${w('famHint')}</p>
    <button class="btn alt wide" type="button" data-acc="share">${navigator.share ? w('share') : w('copied')}</button>` : ''}
    ${mem ? `<p class="note" style="margin-top:12px"><b>${w('members')}</b></p><ul class="mems">${mem}</ul>` : ''}
    <details class="joinbox"><summary>${w('join')}</summary>
      <p class="note">${w('joinHint')}</p>
      <div class="inl"><input type="text" id="a-code" dir="ltr" autocapitalize="characters" maxlength="8" placeholder="ABC123"><button class="btn" type="button" data-acc="join">${w('joinBtn')}</button></div>
    </details>
    ${h.owner && h.owner !== user.uid ? `<button class="btn alt wide" type="button" data-acc="leave" style="margin-top:10px">${w('leave')}</button>` : ''}
    <button class="btn alt wide" type="button" data-acc="out" style="margin-top:10px">${w('out')}</button>`;
}

/* ---------- local <-> cloud ---------- */
const clean = (o) => JSON.parse(JSON.stringify(o));
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function ensureIds() {
  const S = M.S;
  S.lib.forEach((x) => { if (!x.id) x.id = 'l' + rid(); });
  S.log.forEach((x) => { if (!x.id) x.id = 'g' + (x.at || Date.now()) + (x.k || ''); });
}
const sharedPrefs = () => { const p = {}; SHARED_PREFS.forEach((k) => (p[k] = M.S.prefs[k])); return clean(p); };
let lastPrefs = '';

// Called after every local change (wraps the app's save()).
function push() {
  if (!db || !home || !COLLS.every((c) => ready[c])) return;
  ensureIds();
  const S = M.S;
  const b = writeBatch(db);
  let n = 0;
  for (const c of COLLS) {
    const seen = new Set();
    for (const x of S[c]) {
      seen.add(x.id);
      const j = JSON.stringify(x);
      if (last[c].get(x.id) !== j) { b.set(doc(db, 'homes', home, c, x.id), clean(x)); last[c].set(x.id, j); n++; }
    }
    for (const id of [...last[c].keys()]) if (!seen.has(id)) { b.delete(doc(db, 'homes', home, c, id)); last[c].delete(id); n++; }
  }
  const p = JSON.stringify(sharedPrefs());
  if (p !== lastPrefs) {
    b.update(doc(db, 'homes', home), { prefs: JSON.parse(p) }); lastPrefs = p; n++;
    if (fridgeId) updateDoc(doc(db, 'fridges', fridgeId), { cfg: fridgeCfg() }).catch((e) => console.warn('fridge cfg', e));
  }
  if (n) b.commit().catch((e) => console.warn('sync', e));
  M.saveLocal();
}

const ORDER = {
  hist: (a, b) => (b.at || 0) - (a.at || 0),
  log: (a, b) => (b.at || 0) - (a.at || 0),
  rems: (a, b) => String(a.id).localeCompare(String(b.id)),
};
let rT;
const reRender = () => { clearTimeout(rT); rT = setTimeout(() => { M.saveLocal(); M.renderAll(); }, 60); };

function listen() {
  stop();
  last = {}; ready = {};
  const merge = !!M.S.mergeTo && M.S.mergeTo === home;
  unsubs.push(onSnapshot(doc(db, 'homes', home), (s) => {
    homeDoc = s.data() || null;
    if (homeDoc?.prefs) {
      lastPrefs = JSON.stringify(homeDoc.prefs);
      Object.assign(M.S.prefs, homeDoc.prefs);
      reRender();
    } else if (homeDoc) { lastPrefs = ''; push(); }
    watchFridge();
    render();
    if (homeDoc && localStorage.getItem(PEND)) linkFridge(localStorage.getItem(PEND));
  }, (e) => console.warn('home', e)));
  for (const c of COLLS) {
    unsubs.push(onSnapshot(collection(db, 'homes', home, c), (snap) => {
      const S = M.S;
      const cloud = new Map();
      snap.forEach((d) => cloud.set(d.id, { ...d.data(), id: d.id }));
      const first = !ready[c];
      if (!last[c]) last[c] = new Map();
      // local changes not yet written stay; everything else follows the cloud
      const local = first && merge ? S[c].filter((x) => x.id && !cloud.has(x.id)) : [];
      last[c] = new Map([...cloud].map(([id, x]) => [id, JSON.stringify(x)]));
      // keep the on-screen order for products we already had, new ones first
      const pos = new Map(S[c].map((x, i) => [x.id, i]));
      let arr = [...cloud.values()].sort((a, b) => (pos.get(a.id) ?? -1) - (pos.get(b.id) ?? -1));
      if (ORDER[c]) arr.sort(ORDER[c]);
      S[c] = [...local, ...arr];
      if (c === 'log') S.log = S.log.slice(0, 25);
      ready[c] = true;
      if (COLLS.every((k) => ready[k]) && M.S.mergeTo) { delete M.S.mergeTo; push(); }
      reRender();
    }, (e) => console.warn(c, e)));
  }
}
function stop() { unsubs.forEach((u) => u()); unsubs = []; homeDoc = null; watchFridge(); }

const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => ABC[b % ABC.length]).join('');

async function makeHome() {
  const ref = doc(collection(db, 'homes'));
  const code = newCode();
  await setDoc(ref, { owner: user.uid, members: [user.uid], names: { [user.uid]: user.displayName || user.email || '' }, code, prefs: sharedPrefs(), created: Date.now() });
  await setDoc(doc(db, 'invites', code), { home: ref.id });
  return ref.id;
}

async function start(u) {
  user = u;
  if (!u) {
    if (meUnsub) { meUnsub(); meUnsub = null; } meDoc = null;
    stop(); home = null; homeDoc = null;
    if (M.S.cloud) { // signed out: this phone no longer shows the family's data
      COLLS.forEach((c) => (M.S[c] = []));
      delete M.S.cloud;
      M.saveLocal(); M.renderAll();
    }
    busy = false; render(); return;
  }
  busy = true; render();
  try {
    const us = await getDoc(doc(db, 'users', u.uid));
    home = us.exists() ? us.data().home : null;
    if (home) {
      const hs = await getDoc(doc(db, 'homes', home)).catch(() => null);
      if (!hs || !hs.exists()) home = null;
    }
    if (!home) {
      home = await makeHome();
      await setDoc(doc(db, 'users', u.uid), { home, name: u.displayName || '', email: u.email || '' }, { merge: true });
    }
    // the first time this phone signs in, its products go up to the account
    if (M.S.cloud !== home) { if (!M.S.cloud) M.S.mergeTo = home; else { COLLS.forEach((c) => (M.S[c] = [])); } M.S.cloud = home; M.saveLocal(); }
    listen();
    watchMe();
    setDoc(doc(db, 'users', u.uid), { lang: M.lang() }, { merge: true }).catch(() => {});
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) updateDoc(doc(db, 'homes', home), { tz }).catch(() => {});
  } catch (e) { console.warn('start', e); M.toast(errMsg(e)); }
  busy = false; render();
}

async function join(code) {
  code = (code || '').trim().toUpperCase().replace(/\s/g, '');
  if (!code) return;
  const inv = await getDoc(doc(db, 'invites', code)).catch(() => null);
  if (!inv || !inv.exists()) return M.toast(w('badCode'));
  const h = inv.data().home;
  if (h === home) return M.toast(w('joined'));
  const bring = await joinChoice();
  if (bring == null) return;
  try {
    busy = true; render();
    await updateDoc(doc(db, 'homes', h), { members: arrayUnion(user.uid), [`names.${user.uid}`]: user.displayName || user.email || '', joinCode: code });
    await setDoc(doc(db, 'users', user.uid), { home: h }, { merge: true });
    stop();
    home = h; M.S.cloud = h;
    // with: this phone's lists are merged into the family's. without: they are only cleared from this
    // phone's screen; nothing is deleted from the cloud (the old family's lists stay where they were).
    if (bring) M.S.mergeTo = h; else { delete M.S.mergeTo; COLLS.forEach((c) => (M.S[c] = [])); }
    M.saveLocal(); M.renderAll();
    listen(); M.toast(w('joined'));
  } catch (e) { console.warn('join', e); M.toast(w('badCode')); }
  busy = false; render();
}

// Asks how to join: resolves true (bring my products), false (come without them) or null (cancel).
function joinChoice() {
  return new Promise((done) => {
    let m = $('#joinm');
    if (!m) {
      m = document.createElement('div');
      m.className = 'modal'; m.id = 'joinm'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
      document.body.appendChild(m);
    }
    const n = (M.S.items || []).length;
    m.innerHTML = `<div class="sheet">
      <h3>${w('joinQ')}</h3>
      ${n ? `<p class="note">${w('joinWhat')}</p>` : ''}
      <button class="btn wide" type="button" data-j="1" style="margin-top:14px">${w(n ? 'joinWith' : 'joinBtn')}</button>
      ${n ? `<p class="note">${w('joinWithHint')}</p>
      <button class="btn alt wide" type="button" data-j="0" style="margin-top:14px">${w('joinWithout')}</button>
      <p class="note">${w('joinWithoutHint')}</p>` : ''}
      <button class="btn alt wide" type="button" data-j="" style="margin-top:14px">${w('joinBack')}</button>
    </div>`;
    const close = (v) => { m.classList.remove('on'); m.onclick = null; done(v); };
    m.onclick = (e) => {
      if (e.target === m) return close(null);
      const b = e.target.closest('[data-j]');
      if (b) close(b.dataset.j === '' ? null : b.dataset.j === '1');
    };
    m.classList.add('on');
  });
}

async function leave() {
  try {
    await updateDoc(doc(db, 'homes', home), { members: arrayRemove(user.uid) });
    await setDoc(doc(db, 'users', user.uid), { home: null }, { merge: true });
    stop(); COLLS.forEach((c) => (M.S[c] = [])); delete M.S.cloud; M.saveLocal();
    await start(user);
  } catch (e) { M.toast(errMsg(e)); }
}

/* ---------- smart fridge (ESP32) ----------
   fridges/{ID}: the ESP32 writes t, h, at, locked, until, hasLock, learn, cards; the family writes home, cmd, cfg, names.
   The QR sticker holds https://m-ph-team.github.io/m.Ph/APP/?fridge=ID */
const PEND = 'mph-fridge-link';
let fridgeId = null, fridgeUnsub = null, fridge = null;
const fridgeFromText = (txt) => {
  const s = String(txt || '').trim();
  const m = s.match(/[?&#]fridge=([A-Za-z0-9]{6,12})\b/) || s.match(/^(?:MPH-FRIDGE:)?([A-Za-z0-9]{6,12})$/i);
  return m ? m[1].toUpperCase() : null;
};
const fridgeCfg = () => {
  const c = { min: M.S.prefs.min, max: M.S.prefs.max, auto: M.S.prefs.auto };
  if (typeof fridge?.cfg?.doorInv === 'boolean') c.doorInv = fridge.cfg.doorInv;   // keep the door sensor setting
  return c;
};
const fridgeOnline = () => !!(fridge && fridge.at && Date.now() - fridge.at < 180000);
const me = () => (user && (user.displayName || user.email)) || '';

function watchFridge() {
  const f = (homeDoc && homeDoc.fridge) || null;
  if (f === fridgeId) return;
  if (fridgeUnsub) { fridgeUnsub(); fridgeUnsub = null; }
  fridgeId = f; fridge = null;
  if (f) {
    fridgeUnsub = onSnapshot(doc(db, 'fridges', f), (s) => {
      fridge = s.exists() ? s.data() : null;
      M.setFridge && M.setFridge(fridge);
      renderFridge();
    }, (e) => console.warn('fridge', e));
  }
  M.setFridge && M.setFridge(null);
  renderFridge();
}

async function linkFridge(id) {
  id = fridgeFromText(id);
  if (!id) return M.toast(w('frNotFound'));
  if (!CONFIG) return;
  if (!user || !home || !homeDoc) { localStorage.setItem(PEND, id); M.go ? M.go('prefs/fr') : (location.hash = 'prefs/fr'); M.toast(w('frSignIn')); return; }
  localStorage.removeItem(PEND);
  let s;
  try { s = await getDoc(doc(db, 'fridges', id)); } catch (e) { return M.toast(e?.code === 'permission-denied' ? w('frTaken') : errMsg(e)); }
  if (!s.exists()) return M.toast(w('frNotFound'));
  const d = s.data();
  if (d.home === home) {
    if (homeDoc.fridge !== id) await updateDoc(doc(db, 'homes', home), { fridge: id }).catch(() => {});
    return M.toast(w('frAlready'));
  }
  if (d.home) return M.toast(w('frTaken'));
  M.go ? M.go('prefs/fr') : (location.hash = 'prefs/fr');
  M.ask(w('frLinkQ', { id }), async () => {
    try {
      await updateDoc(doc(db, 'fridges', id), { home, cfg: fridgeCfg() });
      await updateDoc(doc(db, 'homes', home), { fridge: id });
      M.toast(w('frLinked'));
    } catch (e) { console.warn('link', e); M.toast(errMsg(e)); }
  });
}

async function fridgeCmd(op) {
  if (!db || !fridgeId) return false;
  if (!fridgeOnline()) { M.toast(w('frOffline')); return false; }
  try {
    await updateDoc(doc(db, 'fridges', fridgeId), { cmd: { n: rid(), op, sec: M.S.prefs.auto, by: me(), at: serverTimestamp() } });
    return true;
  } catch (e) { console.warn('cmd', e); M.toast(errMsg(e)); return false; }
}

// unlock cards (RFID) are hidden until the card reader and lock are fitted: set to true to bring them back
const SHOW_CARDS = false;
function fridgeCard() {
  let c = $('#frcard');
  if (!c) {
    c = document.createElement('div');
    c.className = 'card'; c.id = 'frcard';
    $('#sub-fr .subbody').prepend(c);
  }
  return c;
}
function renderFridge() {
  if (!CONFIG) return;
  const c = fridgeCard();
  if (!user || busy) { c.innerHTML = `<b>${w('fr')}</b><p class="note">${w('frSignIn')}</p>`; return; }
  if (!fridgeId) {
    if (c.querySelector('#a-fr')) return;   // keep what is being typed
    c.innerHTML = `<b>${w('fr')}</b><p class="note">${w('frHow')}</p>
      <button class="btn wide" type="button" data-acc="frscan">${w('frScan')}</button>
      <div class="inl" style="margin-top:10px"><input type="text" id="a-fr" dir="ltr" autocapitalize="characters" maxlength="12" placeholder="${w('frCode')}"><button class="btn" type="button" data-acc="frlink">${w('frLink')}</button></div>`;
    return;
  }
  const f = fridge || {};
  const on = fridgeOnline();
  const seen = f.at ? new Intl.DateTimeFormat(M.lang() === 'ar' ? 'ar-u-nu-latn' : 'en-GB', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' }).format(new Date(f.at)) : '';
  const names = f.names || {};
  const cards = Array.isArray(f.cards) ? f.cards : [];
  const cardList = cards.map((u) => `<li><span>${esc(names[u] || w('frCard', { n: u.slice(-4) }))}</span><button type="button" class="mini red" data-acc="frdel" data-card="${esc(u)}" aria-label="${w('frDelCardQ')}">✕</button></li>`).join('');
  c.innerHTML = `<b>${w('fr')}</b>
    <p class="note"><span class="frdot ${on ? 'on' : ''}"></span> ${on ? w('frOn') : f.at ? w('frOff', { d: seen }) : w('frNever')}<br>
    ${on && typeof f.door === 'boolean' ? `🚪 ${w(f.door ? 'frDoorOpen' : 'frDoorShut')}<br>` : ''}
    ${w('frCode')}: <b dir="ltr">${esc(fridgeId)}</b></p>
    ${on && typeof f.door === 'boolean' ? `<p class="note">${w('frDoorInvHint')}</p><button class="btn alt wide" type="button" data-acc="frdoorinv">${w('frDoorInv')}</button>` : ''}
    ${f.hasLock === false || !SHOW_CARDS ? '' : `
    <p class="note" style="margin-top:12px"><b>${w('frCards')}</b></p>
    ${cardList ? `<ul class="mems frcards" style="margin-bottom:10px">${cardList}</ul>` : `<p class="note">${w('frNoCards')}</p>`}
    ${f.learn ? `<p class="note"><b>${w('frLearning')}</b></p>` : ''}
    <button class="btn alt wide" type="button" data-acc="frlearn">${w('frAddCard')}</button>`}
    <button class="btn alt wide" type="button" data-acc="frunlink" style="margin-top:10px">${w('frUnlink')}</button>`;
}
setInterval(() => { if (fridgeId) { renderFridge(); M.setFridge && M.setFridge(fridge); } }, 30000);

async function fridgeAction(a, b) {
  if (a === 'frscan') M.openScanner && M.openScanner();
  else if (a === 'frlink') await linkFridge($('#a-fr')?.value);
  else if (a === 'frlearn') { if (await fridgeCmd('learn')) M.toast(w('frLearn')); }
  else if (a === 'frdoorinv') {
    const cur = typeof fridge?.dinv === 'boolean' ? fridge.dinv : !!fridge?.cfg?.doorInv;
    updateDoc(doc(db, 'fridges', fridgeId), { 'cfg.doorInv': !cur }).then(() => M.toast(w('frDoorInvDone'))).catch((e) => M.toast(errMsg(e)));
  } else if (a === 'frdel') {
    const u = b.dataset.card;
    M.ask(w('frDelCardQ'), () => updateDoc(doc(db, 'fridges', fridgeId), { cards: arrayRemove(u) }).catch((e) => M.toast(errMsg(e))));
  } else if (a === 'frunlink') {
    M.ask(w('frUnlinkQ'), async () => {
      try {
        const id = fridgeId;
        await updateDoc(doc(db, 'fridges', id), { home: null, cards: [], cmd: null });
        await updateDoc(doc(db, 'homes', home), { fridge: null });
        M.toast(w('frUnlinked'));
      } catch (e) { console.warn('unlink', e); M.toast(errMsg(e)); }
    });
  }
}

// opened from the sticker: .../APP/?fridge=ID
{
  const id = fridgeFromText(location.search);
  if (id) {
    localStorage.setItem(PEND, id);
    history.replaceState(null, '', location.pathname + '#prefs/fr');
    dispatchEvent(new HashChangeEvent('hashchange'));
  }
}

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-acc]');
  if (!b) return;
  const a = b.dataset.acc;
  const em = $('#a-email')?.value.trim(), pw = $('#a-pass')?.value;
  try {
    if (a.startsWith('fr')) return await fridgeAction(a, b);
    if (a.startsWith('al-')) return await alertAction(a);
    if (a === 'mode') { mode = mode === 'up' ? 'in' : 'up'; render(); }
    else if (a === 'login') {
      if (!em || !pw) return M.toast(w('needEP'));
      await signInWithEmailAndPassword(auth, em, pw); M.toast(w('welcome'));
    } else if (a === 'signup') {
      const nm = $('#a-name')?.value.trim();
      if (!nm) return M.toast(w('needName'));
      if (!em || !pw) return M.toast(w('needEP'));
      busy = true; render();
      const cr = await createUserWithEmailAndPassword(auth, em, pw);
      await updateProfile(cr.user, { displayName: nm });
      await start(cr.user); M.toast(w('welcome'));
    } else if (a === 'google') {
      await signInWithPopup(auth, new GoogleAuthProvider()); M.toast(w('welcome'));
    } else if (a === 'forgot') {
      if (!em) return M.toast(w('needEP'));
      await sendPasswordResetEmail(auth, em); M.toast(w('resetSent'));
    } else if (a === 'out') M.ask(w('outQ'), () => signOut(auth));
    else if (a === 'share') {
      const c = homeDoc?.code; if (!c) return;
      const txt = w('shareMsg', { c });
      if (navigator.share) navigator.share({ text: txt + '\nhttps://m-ph-team.github.io/m.Ph/' }).catch(() => {});
      else { await navigator.clipboard?.writeText(c); M.toast(c); }
    } else if (a === 'join') await join($('#a-code').value);
    else if (a === 'leave') await leave();
  } catch (err) { console.warn(a, err); if (busy) { busy = false; render(); } M.toast(errMsg(err)); }
});

M.onSave = push;
/* ---------- alerts: phone notifications (Web Push) + email, sent by tools/alerts/send.mjs ---------- */
let meDoc = null, meUnsub = null, myEndpoint = null;
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64u = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
const swReady = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('no service worker')), 8000))]);
if (pushSupported) swReady().then((r) => r.pushManager.getSubscription()).then((s) => { myEndpoint = s ? s.endpoint : null; renderAlerts(); }).catch(() => {});

function watchMe() {
  if (meUnsub) meUnsub();
  meUnsub = onSnapshot(doc(db, 'users', user.uid), (s) => { meDoc = s.data() || {}; renderAlerts(); }, (e) => console.warn('me', e));
}
function alertCard() {
  let c = $('#alcard');
  if (!c) { c = document.createElement('div'); c.className = 'card'; c.id = 'alcard'; $('#sub-al .subbody').append(c); }
  return c;
}
function renderAlerts() {
  if (!CONFIG) return;
  const c = alertCard();
  if (!user || busy) { c.hidden = true; return; }
  c.hidden = false;
  const me = meDoc || {};
  const pushOn = !!myEndpoint && Array.isArray(me.push) && me.push.some((x) => x.endpoint === myEndpoint);
  const typed = c.querySelector('#a-mail')?.value;
  const mail = me.mail || '';
  let pushPart;
  if (!pushSupported) pushPart = `<p class="note">${isIos && !standalone ? w('alIos') : w('alNoSupport')}</p>`;
  else if (pushOn) pushPart = `<p class="note"><b>${w('alPushIs')}</b></p><p class="note" dir="ltr" style="opacity:.7">${w('alCode', { c: myEndpoint.slice(-6) })}</p><button class="btn alt wide" type="button" data-acc="al-push-off">${w('alPushOff')}</button>`;
  else pushPart = `${isIos && !standalone ? `<p class="note">${w('alIos')}</p>` : ''}<button class="btn wide" type="button" data-acc="al-push-on">${w('alPushOn')}</button>`;
  c.innerHTML = `<b>${w('al')}</b><p class="note">${w('alWhy')}</p>
    <div class="accf">${pushPart}</div>
    <p class="note" style="margin-top:14px"><b>${w('alMail')}</b></p>
    ${mail ? `<p class="note">${w('alMailIs', { m: `<span dir="ltr">${esc(mail)}</span>` })}</p><button class="btn alt wide" type="button" data-acc="al-mail-off">${w('alMailOff')}</button>`
      : `<div class="inl" style="margin-top:6px"><input type="email" id="a-mail" dir="ltr" inputmode="email" placeholder="${w('email')}"><button class="btn" type="button" data-acc="al-mail-on">${w('alMailOn')}</button></div>`}
    ${pushOn || mail ? `<button class="btn alt wide" type="button" data-acc="al-test" style="margin-top:10px">${w('alTest')}</button>` : ''}`;
  const inp = c.querySelector('#a-mail');
  if (inp) inp.value = typed ?? (user.email || '');
}
async function alertAction(a) {
  const ref = doc(db, 'users', user.uid);
  if (a === 'al-push-on') {
    if (!homeDoc?.vapid) return M.toast(w('alSoon'));
    const p = await Notification.requestPermission();
    if (p !== 'granted') return M.toast(w('alBlocked'));
    const reg = await swReady();
    let sub = await reg.pushManager.getSubscription();
    const key = b64u(homeDoc.vapid);
    const same = (k) => k && new Uint8Array(k).every((x, i) => x === key[i]) && k.byteLength === key.length;
    if (sub && !same(sub.options && sub.options.applicationServerKey)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    myEndpoint = sub.endpoint;
    const j = JSON.parse(JSON.stringify(sub));
    await setDoc(ref, { push: arrayUnion({ endpoint: j.endpoint, keys: j.keys }), lang: M.lang() }, { merge: true });
    M.toast(w('alDone'));
  } else if (a === 'al-push-off') {
    const reg = await swReady();
    const sub = await reg.pushManager.getSubscription();
    const mine = (meDoc?.push || []).filter((x) => x.endpoint === myEndpoint);
    if (mine.length) await updateDoc(ref, { push: arrayRemove(...mine) });
    if (sub) await sub.unsubscribe().catch(() => {});
    myEndpoint = null; renderAlerts();
  } else if (a === 'al-mail-on') {
    const m = $('#a-mail')?.value.trim();
    if (!m || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)) return M.toast(w('needMail'));
    await setDoc(ref, { mail: m, lang: M.lang() }, { merge: true }); M.toast(w('alDone'));
  } else if (a === 'al-mail-off') await setDoc(ref, { mail: '' }, { merge: true });
  else if (a === 'al-test') {
    await setDoc(ref, { test: Date.now(), lang: M.lang() }, { merge: true }); M.toast(w('alTestSent'));
    // show one notification from the phone itself right away, so we know the phone can display them at all
    if (pushSupported && Notification.permission === 'granted') {
      try { const reg = await swReady(); await reg.showNotification(w('al'), { body: w('alLocal'), icon: './icons/icon-192.png', tag: 'mph-local' }); }
      catch (err) { M.toast(w('alNoShow', { e: err.message || err })); }
    }
  }
}

M.onLang = render;
M.fridgeCmd = fridgeCmd;
M.fridgeLink = linkFridge;
M.fridgeFromText = fridgeFromText;
M.me = me;
addEventListener('online', render); addEventListener('offline', render);

if (CONFIG) {
  const app = initializeApp(CONFIG);
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
  auth.languageCode = M.lang();
  db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  // for testing on a computer only (never set in the real config)
  if (CONFIG.emulator) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8080); }
  let firstAuth = true;
  onAuthStateChanged(auth, (u) => {
    // sign-up runs start() itself after setting the name
    if (u && user && u.uid === user.uid && !firstAuth) return;
    firstAuth = false;
    if (u && !u.displayName && mode === 'up' && busy) return;
    start(u);
  });
}
render();
