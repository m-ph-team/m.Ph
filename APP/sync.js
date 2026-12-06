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
  connectAuthEmulator, connectFirestoreEmulator, RecaptchaVerifier, signInWithPhoneNumber, linkWithPhoneNumber,
} = CONFIG ? await import('./vendor/firebase.js') : {};

const M = window.MPH;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const W = {
  ar: {
    acc: 'الحساب والعائلة', accSoon: 'الحسابات بتشتغل قريب. الحين بياناتك محفوظة في هذا الجوال بس.',
    accWhy: 'سجّل دخول عشان بياناتك تنحفظ، وتشوفها من أكثر من جوال، وتشاركها مع أهلك.',
    email: 'الإيميل', pass: 'كلمة المرور', yourName: 'اسمك', login: 'دخول', signup: 'حساب جديد', haveAcc: 'عندي حساب',
    noAcc: 'ما عندي حساب', google: 'الدخول بحساب قوقل', forgot: 'نسيت كلمة المرور؟', out: 'تسجيل خروج',
    hello: 'أهلًا {n}', synced: 'بياناتك محفوظة ومتزامنة ✓', offline: 'بدون إنترنت: التعديلات بتنرفع أول ما يرجع النت',
    famCode: 'رمز العائلة', famHint: 'أرسل الرمز لأهلك، يدخلونه من جوالاتهم ويشوفون نفس الثلاجة.', share: 'شارك الرمز',
    members: 'أفراد العائلة', join: 'انضم لعائلة', joinHint: 'عندك رمز من أحد أهلك؟ اكتبه هنا.', joinBtn: 'انضم',
    joinQ: 'بتنضم لعائلة ثانية، ومنتجاتك اللي في هذا الجوال بتنضاف لثلاجتهم. تكمل؟', joined: 'انضميت للعائلة ✓',
    badCode: 'الرمز غلط، تأكد منه', needEP: 'اكتب الإيميل وكلمة المرور', needName: 'اكتب اسمك', welcome: 'تم الدخول ✓',
    resetSent: 'أرسلنا لك رابط على إيميلك', outQ: 'تسجّل خروج؟ بياناتك بتبقى محفوظة في حسابك.',
    shareMsg: 'انضم لثلاجة العائلة في تطبيق الصيدلية الصغيرة. الرمز: {c}', copied: 'انسخ الرمز',
    byEmail: 'بالإيميل', byPhone: 'برقم الجوال', phone: 'رقم الجوال', phoneHint: 'مثل 0512345678', sendCode: 'أرسل الرمز',
    code6: 'الرمز (6 أرقام)', confirm: 'تأكيد', codeSent: 'أرسلنا رمز في رسالة إلى {p}', resend: 'غيّر الرقم أو أرسل مرة ثانية',
    nameFirst: 'اسمك (أول مرة بس)', forgotHow: 'كيف تبي ترجع لحسابك؟', viaEmail: 'رابط على الإيميل', viaPhone: 'رمز على الجوال',
    viaPhoneNote: 'الرمز يدخلك لحسابك إذا رقمك مضاف فيه. أضفه من الإعدادات بعد ما تدخل.',
    addPhone: 'أضف رقم جوالك', addPhoneWhy: 'عشان لو نسيت كلمة المرور تدخل برمز يوصلك على الجوال.', phoneAdded: 'انضاف رقم جوالك ✓',
    yourPhone: 'رقم جوالك: {p}', needPhone: 'اكتب رقم جوالك', needCode: 'اكتب الرمز اللي وصلك',
    you: '(أنت)', owner: 'صاحب الحساب', wait: 'لحظة…', leave: 'اطلع من العائلة',
    fr: 'الثلاجة الذكية', frSignIn: 'سجّل دخول أول، وبعدين نربط الثلاجة بعائلتك.',
    frHow: 'امسح الملصق المربع اللي على الثلاجة بكاميرا الجوال، أو اكتب الرمز المكتوب تحته.',
    frScan: 'امسح ملصق الثلاجة', frLink: 'اربط', frCode: 'رمز الثلاجة',
    frLinkQ: 'تربط الثلاجة {id} بعائلتك؟ كل أفراد العائلة بيشوفون حرارتها ويقدرون يفتحونها.',
    frLinked: 'انربطت الثلاجة ✓', frAlready: 'الثلاجة مربوطة بعائلتك من قبل ✓',
    frNotFound: 'ما لقينا ثلاجة بهذا الرمز. تأكد إن الثلاجة شغالة ومتصلة بالواي فاي، وجرّب بعد دقيقة.',
    frTaken: 'هذي الثلاجة مربوطة بعائلة ثانية.', frOn: 'متصلة الحين', frOff: 'مو متصلة · آخر مرة {d}', frNever: 'ما اتصلت للحين',
    frCards: 'بطاقات الفتح', frNoCards: 'ما فيه بطاقات. اضغط «أضف بطاقة» وقرّب البطاقة من القارئ.',
    frAddCard: 'أضف بطاقة', frLearn: 'قرّب البطاقة الجديدة من قارئ الثلاجة خلال 30 ثانية', frLearning: 'الثلاجة تنتظر البطاقة…',
    frCard: 'بطاقة {n}', frDelCardQ: 'تشيل هذي البطاقة؟ ما عاد تفتح الثلاجة.', frUnlink: 'فك ربط الثلاجة',
    frUnlinkQ: 'تفك ربط الثلاجة من عائلتك؟ تقدر تربطها مرة ثانية بالملصق.', frUnlinked: 'انفك ربط الثلاجة',
    frNoLock: 'القفل يشتغل لحاله ببطاقته الخاصة، والتطبيق يعرض الحرارة والرطوبة والتنبيهات.', frOffline: 'الثلاجة مو متصلة بالنت الحين',
    e: {
      'auth/invalid-credential': 'الإيميل أو كلمة المرور غلط', 'auth/wrong-password': 'كلمة المرور غلط',
      'auth/user-not-found': 'ما فيه حساب بهذا الإيميل', 'auth/email-already-in-use': 'هذا الإيميل له حساب. اضغط «عندي حساب»',
      'auth/weak-password': 'كلمة المرور لازم 6 حروف أو أكثر', 'auth/invalid-email': 'الإيميل مكتوب غلط',
      'auth/network-request-failed': 'ما فيه إنترنت', 'auth/popup-closed-by-user': 'انقفلت نافذة قوقل',
      'auth/too-many-requests': 'محاولات كثيرة، جرّب بعد شوي', 'auth/unauthorized-domain': 'موقع التطبيق مو مضاف في إعدادات الحسابات',
      'auth/invalid-phone-number': 'رقم الجوال مكتوب غلط', 'auth/missing-phone-number': 'اكتب رقم جوالك',
      'auth/invalid-verification-code': 'الرمز غلط', 'auth/code-expired': 'الرمز انتهى، اطلب رمز جديد',
      'auth/missing-verification-code': 'اكتب الرمز اللي وصلك', 'auth/quota-exceeded': 'وصلنا الحد اليومي للرسائل، جرّب بكرة',
      'auth/billing-not-enabled': 'رسائل الجوال مو مفعّلة للحين', 'auth/operation-not-allowed': 'الدخول بالجوال مو مفعّل للحين',
      'auth/credential-already-in-use': 'هذا الرقم مربوط بحساب ثاني', 'auth/account-exists-with-different-credential': 'هذا الرقم مربوط بحساب ثاني',
      'auth/provider-already-linked': 'حسابك مربوط برقم جوال من قبل', 'auth/captcha-check-failed': 'ما قدرنا نتأكد إنك مو روبوت، جرّب مرة ثانية',
      'auth/requires-recent-login': 'سجّل خروج وادخل مرة ثانية، وبعدها أضف الرقم',
      x: 'صار خطأ، جرّب مرة ثانية',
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
    joinQ: "You'll join another family, and the products on this phone will be added to their fridge. Continue?", joined: 'You joined the family ✓',
    badCode: 'Wrong code, check it again', needEP: 'Enter your email and password', needName: 'Enter your name', welcome: 'Signed in ✓',
    resetSent: 'We emailed you a reset link', outQ: 'Sign out? Your data stays saved in your account.',
    shareMsg: 'Join our family fridge in the Mini Pharmacy app. Code: {c}', copied: 'Copy the code',
    byEmail: 'Email', byPhone: 'Phone number', phone: 'Phone number', phoneHint: 'e.g. 05xxxxxxxx', sendCode: 'Send code',
    code6: 'Code (6 digits)', confirm: 'Confirm', codeSent: 'We texted a code to {p}', resend: 'Change number or send again',
    nameFirst: 'Your name (first time only)', forgotHow: 'How do you want to get back in?', viaEmail: 'Link by email', viaPhone: 'Code by text',
    viaPhoneNote: 'The code signs you in if your number is added to your account. Add it in Settings after you sign in.',
    addPhone: 'Add your phone number', addPhoneWhy: 'So if you forget your password you can sign in with a code by text.', phoneAdded: 'Your phone number was added ✓',
    yourPhone: 'Your phone: {p}', needPhone: 'Enter your phone number', needCode: 'Enter the code you got',
    you: '(you)', owner: 'Owner', wait: 'One moment…', leave: 'Leave this family',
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
    frNoLock: 'The lock works on its own with its own card; the app shows temperature, humidity and alerts.', frOffline: 'The fridge is offline right now',
    e: {
      'auth/invalid-credential': 'Wrong email or password', 'auth/wrong-password': 'Wrong password',
      'auth/user-not-found': 'No account with this email', 'auth/email-already-in-use': 'This email already has an account. Tap “I have an account”',
      'auth/weak-password': 'Password needs 6 or more characters', 'auth/invalid-email': 'That email looks wrong',
      'auth/network-request-failed': 'No internet', 'auth/popup-closed-by-user': 'The Google window was closed',
      'auth/too-many-requests': 'Too many tries, wait a little', 'auth/unauthorized-domain': "The app's site isn't added in the account settings",
      'auth/invalid-phone-number': 'That phone number looks wrong', 'auth/missing-phone-number': 'Enter your phone number',
      'auth/invalid-verification-code': 'Wrong code', 'auth/code-expired': 'The code expired, ask for a new one',
      'auth/missing-verification-code': 'Enter the code you got', 'auth/quota-exceeded': 'Daily text limit reached, try tomorrow',
      'auth/billing-not-enabled': "Phone texts aren't switched on yet", 'auth/operation-not-allowed': "Phone sign-in isn't switched on yet",
      'auth/credential-already-in-use': 'This number belongs to another account', 'auth/account-exists-with-different-credential': 'This number belongs to another account',
      'auth/provider-already-linked': 'Your account already has a phone number', 'auth/captcha-check-failed': "Couldn't check you're not a robot, try again",
      'auth/requires-recent-login': 'Sign out and in again, then add the number',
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
let how = 'email', forgot = false, step = null, manual = false, rv = null;
const nameOf = (u) => u.displayName || u.email || u.phoneNumber || '';

/* ---------- phone numbers (text message codes) ---------- */
// 05xxxxxxxx / 5xxxxxxxx / 9665xxxxxxxx / 009665xxxxxxxx -> +9665xxxxxxxx; numbers with + are kept
function toE164(v) {
  let d = String(v || '').replace(/[\s\-()]/g, '').replace(/[٠-٩]/g, (x) => '٠١٢٣٤٥٦٧٨٩'.indexOf(x));
  if (d.startsWith('+')) return '+' + d.slice(1).replace(/\D/g, '');
  d = d.replace(/\D/g, '');
  if (d.startsWith('00')) return '+' + d.slice(2);
  if (d.startsWith('966')) return '+' + d;
  if (d.startsWith('05') && d.length === 10) return '+966' + d.slice(1);
  if (d.startsWith('5') && d.length === 9) return '+966' + d;
  return d ? '+' + d : '';
}
function verifier() {
  if (!rv) {
    let d = $('#recap');
    if (!d) { d = document.createElement('div'); d.id = 'recap'; document.body.append(d); }
    rv = new RecaptchaVerifier(auth, d, { size: 'invisible' });
  }
  return rv;
}
const resetVerifier = () => { try { rv && rv.clear(); } catch (e) {} rv = null; $('#recap')?.remove(); };
async function sendCode(kind, raw) {
  const phone = toE164(raw);
  if (!phone) return M.toast(w('needPhone'));
  resetVerifier();   // a fresh check each time (an old one can hang after signing out)
  try {
    const conf = kind === 'link' ? await linkWithPhoneNumber(user, phone, verifier()) : await signInWithPhoneNumber(auth, phone, verifier());
    step = { kind, phone, conf, name: $('#a-name')?.value.trim() || '' };
    render();
    setTimeout(() => $(kind === 'link' ? '#a-sms2' : '#a-sms')?.focus(), 50);
  } catch (e) { console.warn('sms', e); resetVerifier(); M.toast(errMsg(e)); }
}
async function confirmCode(code) {
  code = String(code || '').replace(/\D/g, '');
  if (!code) return M.toast(w('needCode'));
  const st = step;
  if (!st) return;
  if (st.kind === 'link') {
    try { await st.conf.confirm(code); step = null; render(); M.toast(w('phoneAdded')); } catch (e) { console.warn('link', e); M.toast(errMsg(e)); }
    return;
  }
  manual = true; busy = true; render();
  try {
    const cr = await st.conf.confirm(code);
    if (st.name && !cr.user.displayName) await updateProfile(cr.user, { displayName: st.name });
    step = null; forgot = false; manual = false;
    await start(cr.user); M.toast(w('welcome'));
  } catch (e) {
    console.warn('code', e); manual = false; busy = false;
    if (auth.currentUser && !user) { step = null; await start(auth.currentUser); } else render();
    M.toast(errMsg(e));
  }
}

/* ---------- account card in Settings ---------- */
function card() {
  let c = $('#acct');
  if (!c) {
    c = document.createElement('div');
    c.className = 'card'; c.id = 'acct';
    $('#scr-prefs h1').after(c);
  }
  return c;
}
const keepOf = (c) => { const k = { open: [...c.querySelectorAll('details[open]')].map((d) => d.className) }; c.querySelectorAll('input[id]').forEach((i) => { if (i.value) k[i.id] = i.value; }); return k; };
const restore = (c, k) => { c.querySelectorAll('input[id]').forEach((i) => { if (k[i.id]) i.value = k[i.id]; }); c.querySelectorAll('details').forEach((d) => { if (k.open.includes(d.className)) d.open = true; }); };
function render() {
  renderFridge();
  const c = card();
  const keep = keepOf(c);
  if (auth) auth.languageCode = M.lang();
  if (!CONFIG) { c.innerHTML = `<b>${w('acc')}</b><p class="note">${w('accSoon')}</p>`; return; }
  if (busy) { c.innerHTML = `<b>${w('acc')}</b><p class="note">${w('wait')}</p>`; return; }
  if (!user) {
    const up = mode === 'up';
    const tabs = `<div class="seg acctabs"><button type="button" data-acc="how-email" aria-pressed="${how === 'email'}">${w('byEmail')}</button><button type="button" data-acc="how-phone" aria-pressed="${how === 'phone'}">${w('byPhone')}</button></div>`;
    let body;
    if (how === 'phone') {
      body = step && step.kind === 'in'
        ? `<p class="note">${w('codeSent', { p: `<span dir="ltr">${esc(step.phone)}</span>` })}</p>
          <input type="text" id="a-sms" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" placeholder="${w('code6')}">
          <button class="btn wide" type="button" data-acc="ph-confirm">${w('confirm')}</button>
          <div class="acclinks"><button type="button" class="link" data-acc="ph-reset">${w('resend')}</button></div>`
        : `${forgot ? `<p class="note">${w('viaPhoneNote')}</p>` : `<input type="text" id="a-name" autocomplete="name" placeholder="${w('nameFirst')}">`}
          <input type="tel" id="a-ph" autocomplete="tel" inputmode="tel" dir="ltr" placeholder="${w('phone')} · ${w('phoneHint')}">
          <button class="btn wide" type="button" data-acc="ph-send">${w('sendCode')}</button>`;
    } else {
      body = `${up ? `<input type="text" id="a-name" autocomplete="name" placeholder="${w('yourName')}">` : ''}
        <input type="email" id="a-email" autocomplete="email" inputmode="email" dir="ltr" placeholder="${w('email')}">
        ${forgot ? `<p class="note">${w('forgotHow')}</p>
          <button class="btn wide" type="button" data-acc="forgot">${w('viaEmail')}</button>
          <button class="btn alt wide" type="button" data-acc="how-phone">${w('viaPhone')}</button>`
        : `<input type="password" id="a-pass" autocomplete="${up ? 'new-password' : 'current-password'}" dir="ltr" placeholder="${w('pass')}">
          <button class="btn wide" type="button" data-acc="${up ? 'signup' : 'login'}">${w(up ? 'signup' : 'login')}</button>`}
        <div class="acclinks"><button type="button" class="link" data-acc="mode">${w(up ? 'haveAcc' : 'noAcc')}</button>
        ${up ? '' : `<button type="button" class="link" data-acc="forgot-open">${w('forgot')}</button>`}</div>`;
    }
    c.innerHTML = `<b>${w('acc')}</b><p class="note">${w('accWhy')}</p>${tabs}
      <div class="accf">${body}
        ${step ? '' : `<button class="btn alt wide" type="button" data-acc="google">${w('google')}</button>`}
      </div>`;
    restore(c, keep);
    return;
  }
  const h = homeDoc || {};
  const names = h.names || {};
  const mem = (h.members || []).map((id) => `<li>${esc(names[id] || '—')} ${id === user.uid ? w('you') : ''}${id === h.owner ? ` <small>· ${w('owner')}</small>` : ''}</li>`).join('');
  c.innerHTML = `<b>${w('acc')}</b>
    <p class="note">${w('hello', { n: esc(nameOf(user)) })}<br>${navigator.onLine ? w('synced') : w('offline')}</p>
    ${h.code ? `<div class="famcode"><span>${w('famCode')}</span><b dir="ltr">${esc(h.code)}</b></div>
    <p class="note">${w('famHint')}</p>
    <button class="btn alt wide" type="button" data-acc="share">${navigator.share ? w('share') : w('copied')}</button>` : ''}
    ${mem ? `<p class="note" style="margin-top:12px"><b>${w('members')}</b></p><ul class="mems">${mem}</ul>` : ''}
    <details class="joinbox"><summary>${w('join')}</summary>
      <p class="note">${w('joinHint')}</p>
      <div class="inl"><input type="text" id="a-code" dir="ltr" autocapitalize="characters" maxlength="8" placeholder="ABC123"><button class="btn" type="button" data-acc="join">${w('joinBtn')}</button></div>
    </details>
    ${user.phoneNumber ? `<p class="note" style="margin-top:12px">${w('yourPhone', { p: `<span dir="ltr">${esc(user.phoneNumber)}</span>` })}</p>`
      : `<details class="phonebox"><summary>${w('addPhone')}</summary><p class="note">${w('addPhoneWhy')}</p>
      ${step && step.kind === 'link'
        ? `<p class="note">${w('codeSent', { p: `<span dir="ltr">${esc(step.phone)}</span>` })}</p>
          <div class="inl"><input type="text" id="a-sms2" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" placeholder="${w('code6')}"><button class="btn" type="button" data-acc="ln-confirm">${w('confirm')}</button></div>
          <div class="acclinks"><button type="button" class="link" data-acc="ph-reset">${w('resend')}</button></div>`
        : `<div class="inl"><input type="tel" id="a-ph2" autocomplete="tel" inputmode="tel" dir="ltr" placeholder="${w('phoneHint')}"><button class="btn" type="button" data-acc="ln-send">${w('sendCode')}</button></div>`}
      </details>`}
    ${h.owner && h.owner !== user.uid ? `<button class="btn alt wide" type="button" data-acc="leave" style="margin-top:10px">${w('leave')}</button>` : ''}
    <button class="btn alt wide" type="button" data-acc="out" style="margin-top:10px">${w('out')}</button>`;
  restore(c, keep);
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
  await setDoc(ref, { owner: user.uid, members: [user.uid], names: { [user.uid]: nameOf(user) }, code, prefs: sharedPrefs(), created: Date.now() });
  await setDoc(doc(db, 'invites', code), { home: ref.id });
  return ref.id;
}

async function start(u) {
  user = u;
  if (!u) {
    step = null; forgot = false; mode = 'in';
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
      await setDoc(doc(db, 'users', u.uid), { home, name: u.displayName || '', email: u.email || '', phone: u.phoneNumber || '' }, { merge: true });
    }
    // the first time this phone signs in, its products go up to the account
    if (M.S.cloud !== home) { if (!M.S.cloud) M.S.mergeTo = home; else { COLLS.forEach((c) => (M.S[c] = [])); } M.S.cloud = home; M.saveLocal(); }
    listen();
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
  M.ask(w('joinQ'), async () => {
    try {
      busy = true; render();
      await updateDoc(doc(db, 'homes', h), { members: arrayUnion(user.uid), [`names.${user.uid}`]: nameOf(user), joinCode: code });
      await setDoc(doc(db, 'users', user.uid), { home: h }, { merge: true });
      stop();
      home = h; M.S.mergeTo = h; M.S.cloud = h; M.saveLocal();
      listen(); M.toast(w('joined'));
    } catch (e) { console.warn('join', e); M.toast(w('badCode')); }
    busy = false; render();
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
const fridgeCfg = () => ({ min: M.S.prefs.min, max: M.S.prefs.max, auto: M.S.prefs.auto });
const fridgeOnline = () => !!(fridge && fridge.at && Date.now() - fridge.at < 180000);
const me = () => (user && nameOf(user)) || '';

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
  if (!user || !home || !homeDoc) { localStorage.setItem(PEND, id); location.hash = 'prefs'; M.toast(w('frSignIn')); return; }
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
  location.hash = 'prefs';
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

function fridgeCard() {
  let c = $('#frcard');
  if (!c) {
    c = document.createElement('div');
    c.className = 'card'; c.id = 'frcard';
    card().after(c);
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
    ${w('frCode')}: <b dir="ltr">${esc(fridgeId)}</b></p>
    ${f.hasLock === false ? `<p class="note">${w('frNoLock')}</p>` : `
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
  else if (a === 'frdel') {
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
    history.replaceState(null, '', location.pathname + '#prefs');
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
    if (a === 'mode') { mode = mode === 'up' ? 'in' : 'up'; forgot = false; render(); }
    else if (a === 'how-email' || a === 'how-phone') { how = a.slice(4); if (a === 'how-email') forgot = false; render(); }
    else if (a === 'forgot-open') { forgot = !forgot; render(); }
    else if (a === 'ph-send') await sendCode('in', $('#a-ph')?.value);
    else if (a === 'ln-send') await sendCode('link', $('#a-ph2')?.value);
    else if (a === 'ph-confirm') await confirmCode($('#a-sms')?.value);
    else if (a === 'ln-confirm') await confirmCode($('#a-sms2')?.value);
    else if (a === 'ph-reset') { step = null; resetVerifier(); render(); }
    else if (a === 'login') {
      if (!em || !pw) return M.toast(w('needEP'));
      await signInWithEmailAndPassword(auth, em, pw); M.toast(w('welcome'));
    } else if (a === 'signup') {
      const nm = $('#a-name')?.value.trim();
      if (!nm) return M.toast(w('needName'));
      if (!em || !pw) return M.toast(w('needEP'));
      manual = true; busy = true; render();
      const cr = await createUserWithEmailAndPassword(auth, em, pw);
      await updateProfile(cr.user, { displayName: nm });
      manual = false;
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
  } catch (err) { console.warn(a, err); manual = false; if (busy) { busy = false; render(); } M.toast(errMsg(err)); if (!user && auth?.currentUser) start(auth.currentUser); }
});

M.onSave = push;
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
  if (CONFIG.emulator) { connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8080); auth.settings.appVerificationDisabledForTesting = true; }
  let firstAuth = true;
  onAuthStateChanged(auth, (u) => {
    // sign-up runs start() itself after setting the name
    if (u && user && u.uid === user.uid && !firstAuth) return;
    firstAuth = false;
    if (u && manual) return;   // sign-up / phone code finish the start themselves (after the name is set)
    start(u);
  });
}
render();
