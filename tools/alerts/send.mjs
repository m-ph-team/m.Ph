// m.Ph alerts: runs every few minutes on GitHub Actions (.github/workflows/alerts.yml).
// For every family it checks: medicines about to expire / expired, fridge temperature out of range,
// and medicine times that are due. Each alert is sent once, as a phone notification (Web Push) and an email.
//
// Secrets (GitHub > Settings > Secrets and variables > Actions):
//   FIREBASE_SA    the Firebase service account key (JSON)
//   MAIL_USER      the Gmail address that sends the emails
//   MAIL_PASS      a Gmail "app password" for that address
// Phone notifications need no extra secret: their key pair is derived from FIREBASE_SA, and the
// public half is written to each family's home doc (field vapid) for the app to subscribe with.
// Without the mail secrets, emails are skipped (dry run).
// The repository is public, so its Actions logs are too: this script never prints emails, names,
// medicines, alert texts or family/user ids. Only counts and status codes go to the log.
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import * as webpush from 'web-push';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

const APP_URL = 'https://m-ph-team.github.io/m.Ph/APP/';
const env = process.env;
const NOW = env.MPH_NOW ? new Date(env.MPH_NOW) : new Date();
const LATE = 40 * 60e3; // a medicine time is still sent up to 40 minutes late (the schedule can run late)

// cron-job.org starts this job every minute, but each check reads the database, and the free plan allows
// 50,000 reads a day for the whole project (app + fridge + this job). So the real check runs only on
// minutes that are a multiple of MPH_EVERY_MIN (3). A manual run with "force" checks right away.
const EVERY = Math.max(1, Number(env.MPH_EVERY_MIN || 3));
if (!env.MPH_NOW && !env.MPH_FORCE && NOW.getUTCMinutes() % EVERY) {
  console.log(`Not this minute: the check runs every ${EVERY} minutes.`);
  process.exit(0);
}

if (env.FIRESTORE_EMULATOR_HOST) initializeApp({ projectId: env.GCLOUD_PROJECT || 'demo-mph' });
else if (env.FIREBASE_SA) initializeApp({ credential: cert(JSON.parse(env.FIREBASE_SA)) });
else { console.log('No FIREBASE_SA secret yet: nothing to check.'); process.exit(0); }
const db = getFirestore();

// a fixed P-256 key pair for Web Push, derived from the service account's private key (so no extra secret)
function vapidKeys() {
  const src = env.VAPID_PRIVATE ? null : env.FIREBASE_SA ? JSON.parse(env.FIREBASE_SA).private_key : 'emulator';
  let priv;
  if (env.VAPID_PRIVATE) priv = Buffer.from(env.VAPID_PRIVATE, 'base64url');
  else {
    const n = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
    const seed = BigInt('0x' + crypto.createHash('sha256').update('mph-vapid|' + src).digest('hex'));
    priv = Buffer.from(((seed % (n - 1n)) + 1n).toString(16).padStart(64, '0'), 'hex');
  }
  const ec = crypto.createECDH('prime256v1'); ec.setPrivateKey(priv);
  return { pub: ec.getPublicKey().toString('base64url'), priv: priv.toString('base64url') };
}
const VAPID = vapidKeys();
const pushOn = true;
webpush.setVapidDetails('mailto:' + (env.MAIL_USER || 'alerts@m-ph-team.github.io'), VAPID.pub, VAPID.priv);
const mailer = env.MAIL_USER && env.MAIL_PASS
  ? nodemailer.createTransport({ host: env.MAIL_HOST || 'smtp.gmail.com', port: 465, secure: true, auth: { user: env.MAIL_USER, pass: env.MAIL_PASS } })
  : null;

/* ---------- words ---------- */
const W = {
  ar: {
    app: 'الصيدلية الصغيرة', exp: '{n} انتهت صلاحيته', today: '{n} تنتهي صلاحيته اليوم', soon: '{n} تنتهي صلاحيته بعد {d} يوم',
    temp: 'حرارة الثلاجة {t}° خارج النطاق (من {a} إلى {b}°)',
    off: 'توقفت الثلاجة عن الإرسال منذ أكثر من 15 دقيقة. تأكد من توصيل الكهرباء والواي فاي.',
    sensor: 'حساس الحرارة في الثلاجة لا يستجيب. تأكد من توصيل أسلاكه.', door: 'باب الثلاجة مفتوح منذ أكثر من دقيقتين. أغلقه للحفاظ على برودة الأدوية.', dose: 'موعد الدواء 💊 {n}{dose} الساعة {tm}',
    test: 'تجربة: التنبيهات مفعّلة ✓', subj: 'تنبيه من الصيدلية الصغيرة', open: 'افتح التطبيق', more: 'و{n} تنبيهات أخرى',
    foot: 'وصلتك هذه الرسالة لأنك فعّلت التنبيهات في تطبيق الصيدلية الصغيرة. يمكنك إيقافها من الإعدادات.',
  },
  en: {
    app: 'Mini Pharmacy', exp: '{n} has expired', today: '{n} expires today', soon: '{n} expires in {d} days',
    temp: 'Fridge temperature {t}° is out of range ({a} to {b}°)',
    off: 'The fridge stopped sending more than 15 minutes ago. Check its power and Wi-Fi.',
    sensor: "The fridge's temperature sensor is not responding. Check its wires.", door: 'The fridge door has been open for more than 2 minutes. Close it to keep the medicines cool.', dose: 'Medicine time 💊 {n}{dose} at {tm}',
    test: 'Test: alerts are working ✓', subj: 'Mini Pharmacy alert', open: 'Open the app', more: 'and {n} more alerts',
    foot: 'You got this email because alerts are on in the Mini Pharmacy app. Turn them off in Settings.',
  },
};
const say = (lang, k, v = {}) => (W[lang] || W.ar)[k].replace(/\{(\w+)\}/g, (m, x) => v[x] ?? '');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- dates in the family's time zone ---------- */
function local(date, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(date).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
}
const dayNum = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / 864e5);
const dayStr = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
const weekday = (iso) => new Date(iso + 'T00:00:00Z').getUTCDay();
function occurs(r, iso) { // same rules as the app's medicine schedule
  const d = dayNum(iso), st = dayNum(r.start || iso);
  if (d < st) return false;
  if (r.freq === 'weekly') return (r.wd || []).includes(weekday(iso));
  if (r.freq === 'monthly') {
    const [y, m] = iso.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return Number(iso.slice(8)) === Math.min(r.dom || 1, last);
  }
  if (r.freq === 'every') return (d - st) % Math.max(2, r.n || 2) === 0;
  return true;
}
// minutes since the given local day+time happened (negative = still in the future)
const minutesSince = (nowL, iso, hm) => (dayNum(nowL.day) - dayNum(iso)) * 1440 + toMin(nowL.hm) - toMin(hm);
const toMin = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };

/* ---------- what is due for one family ---------- */
async function alertsFor(hs) {
  const h = hs.data(), ref = hs.ref;
  const tz = h.tz || 'Asia/Riyadh';
  const nowL = local(NOW, tz);
  const prefs = { days: [30, 7], min: 2, max: 8, ...(h.prefs || {}) };
  const out = []; // {key, k, v}
  const [items, rems] = await Promise.all([ref.collection('items').get(), ref.collection('rems').get()]);

  // 1) expiry: one alert when a product enters each reminder window (30 days, 7 days...), on the day, and when expired
  const wins = [...new Set(prefs.days)].map(Number).filter((x) => x > 0).sort((a, b) => a - b);
  items.forEach((d) => {
    const it = d.data();
    if (!it.exp || !it.name) return;
    const left = dayNum(it.exp) - dayNum(nowL.day);
    let stage = null;
    if (left < 0) stage = 'x';
    else if (left === 0) stage = '0';
    else { const w = wins.find((x) => left <= x); if (w) stage = 'w' + w; }
    if (!stage) return;
    out.push({ key: `exp_${d.id}_${it.exp}_${stage}`, k: left < 0 ? 'exp' : left === 0 ? 'today' : 'soon', v: { n: it.name, d: left } });
  });

  // 2) the fridge: stopped sending (power or Wi-Fi), sensor not answering, or temperature out of range
  if (h.fridge) {
    const f = (await db.doc(`fridges/${h.fridge}`).get()).data();
    if (f?.at) {
      if (NOW - f.at >= 15 * 60e3) {            // no reading for 15 minutes: once for each stop
        out.push({ key: `off_${f.at}`, k: 'off', v: {} });
      } else if (f.t === null) {                // the fridge is online but its sensor gives no reading: once a day
        out.push({ key: `sensor_${nowL.day}`, k: 'sensor', v: {} });
      } else if (typeof f.t === 'number') {     // at most once an hour
        const a = f.cfg?.min ?? prefs.min, b = f.cfg?.max ?? prefs.max;
        if (f.t < a || f.t > b) out.push({ key: `temp_${nowL.day}_${nowL.hm.slice(0, 2)}`, k: 'temp', v: { t: Math.round(f.t * 10) / 10, a, b } });
      }
      // door sensor: the door has stayed open for 2 minutes or more (once for each opening)
      if (NOW - f.at < 15 * 60e3 && f.door === true && f.doorAt && NOW - f.doorAt >= 2 * 60e3) {
        out.push({ key: `door_${f.doorAt}`, k: 'door', v: {} });
      }
    }
  }

  // 3) medicine times that are due now (and not marked taken)
  rems.forEach((d) => {
    const r = d.data();
    if (!Array.isArray(r.times)) return;
    for (const iso of [nowL.day, dayStr(dayNum(nowL.day) - 1)]) {
      if (!occurs(r, iso)) continue;
      for (const tm of r.times) {
        const since = minutesSince(nowL, iso, tm);
        if (since < 0 || since * 60e3 > LATE) continue;
        if (r.taken && r.taken[iso + '|' + tm]) continue;
        out.push({ key: `dose_${d.id}_${iso}_${tm.replace(':', '')}`, k: 'dose', v: { n: r.name || '', dose: r.dose ? ' · ' + r.dose : '', tm } });
      }
    }
  });
  return out;
}

/* ---------- sending ---------- */
async function sendPush(uref, user, title, body) {
  const subs = Array.isArray(user.push) ? user.push : [];
  if (!subs.length) console.log('  no phone has notifications turned on for this person');
  for (const s of subs) {
    if (!pushOn) { console.log('  [dry] push'); continue; }
    try { const r = await webpush.sendNotification(s, JSON.stringify({ title, body, url: APP_URL }), { TTL: 3600, urgency: 'high' }); console.log('  push sent', r.statusCode); }
    catch (e) {
      console.log('  push failed', e.statusCode || e.code || e.name);
      if (e.statusCode === 404 || e.statusCode === 410 || e.statusCode === 403) await uref.update({ push: FieldValue.arrayRemove(s) });
    }
  }
}
async function sendMail(to, lang, lines) {
  if (!to) return;
  const subject = lines.length === 1 ? lines[0] : say(lang, 'subj');
  const dir = lang === 'en' ? 'ltr' : 'rtl';
  const html = `<div dir="${dir}" style="font-family:Arial,sans-serif;font-size:16px;line-height:1.6">
    <h2 style="color:#00a86b;margin:0 0 12px">${esc(say(lang, 'app'))}</h2>
    <ul style="padding-${dir === 'rtl' ? 'right' : 'left'}:20px">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    <p><a href="${APP_URL}" style="background:#0b0b0b;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${esc(say(lang, 'open'))}</a></p>
    <p style="color:#888;font-size:12px">${esc(say(lang, 'foot'))}</p></div>`;
  if (!mailer) { console.log('  [dry] email (mail secrets not set)'); return; }
  await mailer.sendMail({ from: `"${say(lang, 'app')}" <${env.MAIL_USER}>`, to, subject, text: lines.join('\n') + '\n\n' + APP_URL, html });
}
async function deliver(uref, user, lines) {
  const lang = user.lang === 'en' ? 'en' : 'ar';
  const title = say(lang, 'app');
  const body = lines.length > 2 ? lines.slice(0, 2).join('\n') + '\n' + say(lang, 'more', { n: lines.length - 2 }) : lines.join('\n');
  await sendPush(uref, user, title, body).catch((e) => console.log('  push error', e.code || e.name));
  if (user.mail) await sendMail(user.mail, lang, lines).catch((e) => console.log('  mail error', e.code || e.responseCode || e.name));
}

/* ---------- main ---------- */
let sentCount = 0, homeNo = 0;
const homes = await db.collection('homes').get();
for (const hs of homes.docs) {
  const h = hs.data(); homeNo++;
  if (h.vapid !== VAPID.pub) await hs.ref.update({ vapid: VAPID.pub }); // the app subscribes with this key
  const members = Array.isArray(h.members) ? h.members : [];
  if (!members.length) continue;
  let due;
  try { due = await alertsFor(hs); } catch (e) { console.log('family', homeNo, 'error', e.code || e.name); continue; }
  // keep only alerts not sent before
  const fresh = [];
  for (const a of due) if (!(await hs.ref.collection('sent').doc(a.key).get()).exists) fresh.push(a);
  const users = await Promise.all(members.map((u) => db.doc(`users/${u}`).get()));
  for (const us of users) {
    const user = us.data() || {};
    const lang = user.lang === 'en' ? 'en' : 'ar';
    const lines = fresh.map((a) => say(lang, a.k, a.v));
    if (user.test && NOW - user.test < 3600e3) lines.unshift(say(lang, 'test')); // the "send me a test" button
    if (user.test) await us.ref.update({ test: FieldValue.delete() });
    if (!lines.length) continue;
    console.log('family', homeNo, ':', lines.length, 'alert(s) for one person');
    await deliver(us.ref, user, lines);
    sentCount += lines.length;
  }
  for (const a of fresh) await hs.ref.collection('sent').doc(a.key).set({ at: NOW.getTime() });
  // forget old records (older than 90 days)
  const old = await hs.ref.collection('sent').where('at', '<', NOW.getTime() - 90 * 864e5).limit(200).get();
  for (const d of old.docs) await d.ref.delete();
}
console.log('done:', homes.size, 'families,', sentCount, 'alert lines sent');
process.exit(0);
