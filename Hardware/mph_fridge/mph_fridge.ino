/*
  m.Ph smart fridge (ESP32)  |  ثلاجة الصيدلية الصغيرة
  - DHT22: temperature + humidity, sent to the family's app every minute
  - optional RC522: RFID cards open the lock (works without internet too)   -> RFID_INSTALLED in config.h
  - optional relay + solenoid lock: opens from the app or a card, locks again -> LOCK_INSTALLED in config.h
  With only the ESP32 + DHT22 it still works: live temperature/humidity and alerts in the app.
  - Talks to Firebase (project m-ph-79978) over HTTPS. The fridge is linked to a
    family when someone scans the QR sticker with the app.

  Libraries (Arduino IDE > Library Manager):
    ArduinoJson (Benoit Blanchon) v7
    DHT22/DHT11: DHT sensor library (Adafruit) + Adafruit Unified Sensor
    DS18B20 instead: OneWire + DallasTemperature
    with a card reader: MFRC522 (GithubCommunity / miguelbalboa)
  Board: "ESP32 Dev Module" (esp32 by Espressif Systems, v3.x)

  Wiring (ESP32 DevKit):
    DHT22   +  -> 3V3     -  -> GND     out -> GPIO 4   (DS18B20 the same, plus 4.7k resistor out<->3V3 if it is not on a small board)
    RC522   3.3V -> 3V3   GND -> GND    RST -> GPIO 22   SDA(SS) -> GPIO 5
            SCK -> GPIO 18   MOSI -> GPIO 23   MISO -> GPIO 19   IRQ -> (nothing)
    Relay   VCC -> VIN(5V)   GND -> GND   IN -> GPIO 26
            COM -> 12V +   NO -> lock red wire,  lock black wire -> 12V -
    Door    magnetic reed switch: COM -> GPIO 27, NO -> GND (magnet on the door)   -> DOOR_INSTALLED
    LED on the board (GPIO 2): on = connected, blinking = waiting for a new card
*/
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <SPI.h>
#include <time.h>
#include <sys/time.h>
#include "config.h"
#ifndef RFID_INSTALLED
#define RFID_INSTALLED false
#endif
#ifndef WIFI_NAME
#define WIFI_NAME ""
#endif
#ifndef WIFI_USER
#define WIFI_USER ""
#endif
#ifndef WIFI_PASS
#define WIFI_PASS ""
#endif
#ifndef DOOR_INSTALLED
#define DOOR_INSTALLED false
#endif
#ifndef DOOR_INVERT
#define DOOR_INVERT false
#endif
#ifndef SENSOR_TYPE
#define SENSOR_TYPE 22
#endif
#if RFID_INSTALLED
#include <MFRC522.h>
#endif
#if SENSOR_TYPE == 18
#include <OneWire.h>
#include <DallasTemperature.h>
#else
#include <DHT.h>
#endif

// ---------- pins ----------
#define DHT_PIN 4
#define RFID_SS 5
#define RFID_RST 22
#define LOCK_PIN 26
#define LED_PIN 2
#define DOOR_PIN 27     // magnetic door sensor: COM -> GPIO 27, NO -> GND
#define BOOT_PIN 0   // the BOOT button on the board: hold 3 s = set up Wi-Fi again

// ---------- Firebase project (not secret) ----------
static const char* API_KEY = "AIzaSyBPVhy1JXSvUruVB6A6snw4r6IIUMOWT9A";
static const char* FS = "https://firestore.googleapis.com/v1/projects/m-ph-79978/databases/(default)/documents/";
static const char* EMAIL_DOMAIN = "@fridge.m-ph-79978.firebaseapp.com";
static const char* FW = "1.4";

// Google root certificates (from pki.goog, Google Trust Services). The fridge only talks to
// firestore.googleapis.com and identitytoolkit.googleapis.com; their certificates chain to one of these.
// Valid until 2036 (GlobalSign ECC R4: 2038). Update together with https://pki.goog/roots.pem.
static const char GOOGLE_ROOT_CA[] PROGMEM =
  // C = US, O = Google Trust Services LLC, CN = GTS Root R1
  "-----BEGIN CERTIFICATE-----\n"
  "MIIFVzCCAz+gAwIBAgINAgPlk28xsBNJiGuiFzANBgkqhkiG9w0BAQwFADBHMQsw\n"
  "CQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEU\n"
  "MBIGA1UEAxMLR1RTIFJvb3QgUjEwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAw\n"
  "MDAwWjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZp\n"
  "Y2VzIExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjEwggIiMA0GCSqGSIb3DQEBAQUA\n"
  "A4ICDwAwggIKAoICAQC2EQKLHuOhd5s73L+UPreVp0A8of2C+X0yBoJx9vaMf/vo\n"
  "27xqLpeXo4xL+Sv2sfnOhB2x+cWX3u+58qPpvBKJXqeqUqv4IyfLpLGcY9vXmX7w\n"
  "Cl7raKb0xlpHDU0QM+NOsROjyBhsS+z8CZDfnWQpJSMHobTSPS5g4M/SCYe7zUjw\n"
  "TcLCeoiKu7rPWRnWr4+wB7CeMfGCwcDfLqZtbBkOtdh+JhpFAz2weaSUKK0Pfybl\n"
  "qAj+lug8aJRT7oM6iCsVlgmy4HqMLnXWnOunVmSPlk9orj2XwoSPwLxAwAtcvfaH\n"
  "szVsrBhQf4TgTM2S0yDpM7xSma8ytSmzJSq0SPly4cpk9+aCEI3oncKKiPo4Zor8\n"
  "Y/kB+Xj9e1x3+naH+uzfsQ55lVe0vSbv1gHR6xYKu44LtcXFilWr06zqkUspzBmk\n"
  "MiVOKvFlRNACzqrOSbTqn3yDsEB750Orp2yjj32JgfpMpf/VjsPOS+C12LOORc92\n"
  "wO1AK/1TD7Cn1TsNsYqiA94xrcx36m97PtbfkSIS5r762DL8EGMUUXLeXdYWk70p\n"
  "aDPvOmbsB4om3xPXV2V4J95eSRQAogB/mqghtqmxlbCluQ0WEdrHbEg8QOB+DVrN\n"
  "VjzRlwW5y0vtOUucxD/SVRNuJLDWcfr0wbrM7Rv1/oFB2ACYPTrIrnqYNxgFlQID\n"
  "AQABo0IwQDAOBgNVHQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4E\n"
  "FgQU5K8rJnEaK0gnhS9SZizv8IkTcT4wDQYJKoZIhvcNAQEMBQADggIBAJ+qQibb\n"
  "C5u+/x6Wki4+omVKapi6Ist9wTrYggoGxval3sBOh2Z5ofmmWJyq+bXmYOfg6LEe\n"
  "QkEzCzc9zolwFcq1JKjPa7XSQCGYzyI0zzvFIoTgxQ6KfF2I5DUkzps+GlQebtuy\n"
  "h6f88/qBVRRiClmpIgUxPoLW7ttXNLwzldMXG+gnoot7TiYaelpkttGsN/H9oPM4\n"
  "7HLwEXWdyzRSjeZ2axfG34arJ45JK3VmgRAhpuo+9K4l/3wV3s6MJT/KYnAK9y8J\n"
  "ZgfIPxz88NtFMN9iiMG1D53Dn0reWVlHxYciNuaCp+0KueIHoI17eko8cdLiA6Ef\n"
  "MgfdG+RCzgwARWGAtQsgWSl4vflVy2PFPEz0tv/bal8xa5meLMFrUKTX5hgUvYU/\n"
  "Z6tGn6D/Qqc6f1zLXbBwHSs09dR2CQzreExZBfMzQsNhFRAbd03OIozUhfJFfbdT\n"
  "6u9AWpQKXCBfTkBdYiJ23//OYb2MI3jSNwLgjt7RETeJ9r/tSQdirpLsQBqvFAnZ\n"
  "0E6yove+7u7Y/9waLd64NnHi/Hm3lCXRSHNboTXns5lndcEZOitHTtNCjv0xyBZm\n"
  "2tIMPNuzjsmhDYAPexZ3FL//2wmUspO8IFgV6dtxQ/PeEMMA3KgqlbbC1j+Qa3bb\n"
  "bP6MvPJwNQzcmRk13NfIRmPVNnGuV/u3gm3c\n"
  "-----END CERTIFICATE-----\n"
  // C = US, O = Google Trust Services LLC, CN = GTS Root R3
  "-----BEGIN CERTIFICATE-----\n"
  "MIICCTCCAY6gAwIBAgINAgPluILrIPglJ209ZjAKBggqhkjOPQQDAzBHMQswCQYD\n"
  "VQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIG\n"
  "A1UEAxMLR1RTIFJvb3QgUjMwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAwMDAw\n"
  "WjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2Vz\n"
  "IExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjMwdjAQBgcqhkjOPQIBBgUrgQQAIgNi\n"
  "AAQfTzOHMymKoYTey8chWEGJ6ladK0uFxh1MJ7x/JlFyb+Kf1qPKzEUURout736G\n"
  "jOyxfi//qXGdGIRFBEFVbivqJn+7kAHjSxm65FSWRQmx1WyRRK2EE46ajA2ADDL2\n"
  "4CejQjBAMA4GA1UdDwEB/wQEAwIBhjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQW\n"
  "BBTB8Sa6oC2uhYHP0/EqEr24Cmf9vDAKBggqhkjOPQQDAwNpADBmAjEA9uEglRR7\n"
  "VKOQFhG/hMjqb2sXnh5GmCCbn9MN2azTL818+FsuVbu/3ZL3pAzcMeGiAjEA/Jdm\n"
  "ZuVDFhOD3cffL74UOO0BzrEXGhF16b0DjyZ+hOXJYKaV11RZt+cRLInUue4X\n"
  "-----END CERTIFICATE-----\n"
  // C = US, O = Google Trust Services LLC, CN = GTS Root R4
  "-----BEGIN CERTIFICATE-----\n"
  "MIICCTCCAY6gAwIBAgINAgPlwGjvYxqccpBQUjAKBggqhkjOPQQDAzBHMQswCQYD\n"
  "VQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIG\n"
  "A1UEAxMLR1RTIFJvb3QgUjQwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAwMDAw\n"
  "WjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2Vz\n"
  "IExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjQwdjAQBgcqhkjOPQIBBgUrgQQAIgNi\n"
  "AATzdHOnaItgrkO4NcWBMHtLSZ37wWHO5t5GvWvVYRg1rkDdc/eJkTBa6zzuhXyi\n"
  "QHY7qca4R9gq55KRanPpsXI5nymfopjTX15YhmUPoYRlBtHci8nHc8iMai/lxKvR\n"
  "HYqjQjBAMA4GA1UdDwEB/wQEAwIBhjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQW\n"
  "BBSATNbrdP9JNqPV2Py1PsVq8JQdjDAKBggqhkjOPQQDAwNpADBmAjEA6ED/g94D\n"
  "9J+uHXqnLrmvT/aDHQ4thQEd0dlq7A/Cr8deVl5c1RxYIigL9zC2L7F8AjEA8GE8\n"
  "p/SgguMh1YQdc4acLa/KNJvxn7kjNuK8YAOdgLOaVsjh4rsUecrNIdSUtUlD\n"
  "-----END CERTIFICATE-----\n"
  // OU = GlobalSign ECC Root CA - R4, O = GlobalSign, CN = GlobalSign
  "-----BEGIN CERTIFICATE-----\n"
  "MIIB3DCCAYOgAwIBAgINAgPlfvU/k/2lCSGypjAKBggqhkjOPQQDAjBQMSQwIgYD\n"
  "VQQLExtHbG9iYWxTaWduIEVDQyBSb290IENBIC0gUjQxEzARBgNVBAoTCkdsb2Jh\n"
  "bFNpZ24xEzARBgNVBAMTCkdsb2JhbFNpZ24wHhcNMTIxMTEzMDAwMDAwWhcNMzgw\n"
  "MTE5MDMxNDA3WjBQMSQwIgYDVQQLExtHbG9iYWxTaWduIEVDQyBSb290IENBIC0g\n"
  "UjQxEzARBgNVBAoTCkdsb2JhbFNpZ24xEzARBgNVBAMTCkdsb2JhbFNpZ24wWTAT\n"
  "BgcqhkjOPQIBBggqhkjOPQMBBwNCAAS4xnnTj2wlDp8uORkcA6SumuU5BwkWymOx\n"
  "uYb4ilfBV85C+nOh92VC/x7BALJucw7/xyHlGKSq2XE/qNS5zowdo0IwQDAOBgNV\n"
  "HQ8BAf8EBAMCAYYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4EFgQUVLB7rUW44kB/\n"
  "+wpu+74zyTyjhNUwCgYIKoZIzj0EAwIDRwAwRAIgIk90crlgr/HmnKAWBVBfw147\n"
  "bmF0774BxL4YSFlhgjICICadVGNA3jdgUM/I2O2dgq43mLyjj0xMqTQrbO/7lZsm\n"
  "-----END CERTIFICATE-----\n"
  ;

// ---------- timing ----------
// how often the fridge reads its settings from the app. With a lock or card reader it must answer
// "open" quickly (3 s); without them once a minute is enough and keeps the free daily reads of the
// database (50,000) from running out.
const unsigned long POLL_MS = (LOCK_INSTALLED || RFID_INSTALLED) ? 3000 : 60000;
const unsigned long STATUS_MS = 60000;       // send temperature
const unsigned long SENSOR_MS = 5000;        // read the sensor
const unsigned long OUT_ALERT_MS = 180000;   // out of range this long -> alert
const int SENSOR_FAILS = 3;                  // this many failed readings in a row (15 s) -> no temperature, "sensor" alert
const unsigned long TOKEN_MS = 50UL * 60 * 1000;
const int MAX_OPEN_SEC = 60;
const unsigned long DOOR_ALERT_MS = 60000;   // door left open this long -> alert

#if SENSOR_TYPE == 18
OneWire oneWire(DHT_PIN);
DallasTemperature ds(&oneWire);
#else
DHT dht(DHT_PIN, SENSOR_TYPE == 11 ? DHT11 : DHT22);
#endif
#if RFID_INSTALLED
MFRC522 rfid(RFID_SS, RFID_RST);
#endif
Preferences nvs;
WiFiClientSecure fsTls, idTls;   // one connection for the database (kept open), one for sign-in
HTTPClient fsHttp, idHttp;

String fid, fkey, email, idToken, homeId, cards;   // cards = ",UID1,UID2," (kept in flash too)
unsigned long tokenAt = 0, lastPoll = 0, lastStatus = 0, lastSensor = 0, lastWifiTry = 0;
float tC = NAN, hum = NAN;
float cfgMin = 2, cfgMax = 8; int cfgAuto = 30;
bool locked = true, needStatus = true, registered = false;
unsigned long openUntil = 0; long long untilMs = 0;
String doneCmd;
bool learning = false; unsigned long learnUntil = 0;
unsigned long outSince = 0; bool outAlerted = false;
int sensorFails = 0;   // failed readings in a row
String lastCard; unsigned long lastCardAt = 0, lastBadLog = 0;
bool doorInv = DOOR_INVERT;   // the app can flip it (cfg.doorInv) without a new upload
bool doorOpen = false, doorAlerted = false; unsigned long doorSince = 0, doorChange = 0; long long doorAtMs = 0;

// Wi-Fi: normal (name + password) or university/company Wi-Fi that asks for a username (WPA2-Enterprise, PEAP).
// The name/user/password come from the setup page (saved in flash). If nothing was saved, config.h is used.
String wName, wUser, wPass;
bool wifiEverOk = false;
void wifiBegin() {
  if (!wName.length()) return;
  if (wUser.length()) WiFi.begin(wName.c_str(), WPA2_AUTH_PEAP, wUser.c_str(), wUser.c_str(), wPass.c_str());
  else WiFi.begin(wName.c_str(), wPass.c_str());
}

// ---------- Wi-Fi setup page ----------
// When the fridge has no Wi-Fi, or cannot connect in the first 45 s, it opens its own
// network "mPh-<ID>". Join it from a phone: a page opens (or go to 192.168.4.1) to pick the Wi-Fi.
WebServer web(80);
DNSServer dns;
bool portalOn = false;
unsigned long portalAt = 0;
String apName() { return "mPh-" + fid; }
String esc(const String& v) { String o = v; o.replace("&", "&amp;"); o.replace("<", "&lt;"); o.replace("\"", "&quot;"); return o; }

void pagePortal() {
  int n = WiFi.scanNetworks();
  String opts;
  for (int i = 0; i < n && i < 25; i++) {
    String s = WiFi.SSID(i); if (!s.length() || opts.indexOf(">" + esc(s) + "<") >= 0) continue;
    opts += "<option>" + esc(s) + "</option>";
  }
  String h = F("<!doctype html><html lang=ar dir=rtl><head><meta charset=utf-8>"
    "<meta name=viewport content='width=device-width,initial-scale=1'><title>m.Ph</title>"
    "<style>body{font-family:system-ui,sans-serif;max-width:420px;margin:24px auto;padding:0 16px;background:#f4f8f7;color:#123}"
    "h2{color:#0b6e63}label{display:block;margin:14px 0 4px;font-weight:600}input{width:100%;box-sizing:border-box;padding:12px;font-size:17px;"
    "border:1px solid #9bb;border-radius:10px}button{margin-top:20px;width:100%;padding:14px;font-size:18px;background:#0b6e63;color:#fff;border:0;border-radius:12px}"
    "small{color:#567}</style></head><body><h2>ثلاجة الصيدلية الصغيرة</h2><p>اختر شبكة الواي فاي التي ستتصل بها الثلاجة.</p>"
    "<form method=post action=/save><label>اسم الشبكة</label><input name=n list=nets required autocomplete=off value='");
  h += esc(wName);
  h += F("'><datalist id=nets>");
  h += opts;
  h += F("</datalist><small>الثلاجة تتصل بشبكات 2.4GHz فقط.</small>"
    "<label>اسم المستخدم</label><input name=u autocomplete=off value='");
  h += esc(wUser);
  h += F("'><small>لشبكة الجامعة أو العمل فقط. اتركه فارغًا لشبكة المنزل.</small>"
    "<label>كلمة المرور</label><input name=p type=password autocomplete=off>"
    "<button>حفظ واتصال</button></form><p><small>رمز الثلاجة: ");
  h += fid;
  h += F("</small></p></body></html>");
  web.send(200, "text/html; charset=utf-8", h);
}

void pageSave() {
  String n = web.arg("n"), u = web.arg("u"), p = web.arg("p");
  n.trim(); u.trim();
  if (!n.length()) { web.sendHeader("Location", "/"); web.send(302); return; }
  nvs.putString("wname", n); nvs.putString("wuser", u); nvs.putString("wpass", p);
  web.send(200, "text/html; charset=utf-8", F("<!doctype html><html lang=ar dir=rtl><head><meta charset=utf-8>"
    "<meta name=viewport content='width=device-width,initial-scale=1'></head><body style='font-family:system-ui;text-align:center;padding:40px'>"
    "<h2>تم الحفظ ✓</h2><p>الثلاجة تعيد التشغيل وتتصل بالشبكة الآن. أعد جوالك إلى شبكتك المعتادة.</p></body></html>"));
  Serial.printf("✓ Wi-Fi saved: \"%s\"%s. Restarting…\n", n.c_str(), u.length() ? " (with username)" : "");
  delay(1500);
  ESP.restart();
}

void startPortal() {
  if (portalOn) return;
  portalOn = true; portalAt = millis();
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(apName().c_str());
  dns.start(53, "*", WiFi.softAPIP());
  web.on("/", pagePortal);
  web.on("/save", HTTP_POST, pageSave);
  web.onNotFound([]() { web.sendHeader("Location", "http://192.168.4.1/"); web.send(302); });
  web.begin();
  Serial.printf("📶 Wi-Fi setup: join the network \"%s\" from your phone, then open 192.168.4.1\n", apName().c_str());
}

void stopPortal() {
  if (!portalOn) return;
  portalOn = false;
  web.stop(); dns.stop();
  WiFi.softAPdisconnect(true);
  WiFi.mode(WIFI_STA);
}

// ---------- small helpers ----------
long long nowMs() {
  struct timeval tv; gettimeofday(&tv, nullptr);
  long long ms = (long long)tv.tv_sec * 1000LL + tv.tv_usec / 1000;
  return ms > 1700000000000LL ? ms : 0;   // 0 = clock not set yet
}
String ll(long long v) { char b[24]; snprintf(b, sizeof b, "%lld", v); return String(b); }
long long num(JsonVariantConst v) {
  if (!v["integerValue"].isNull()) return atoll(v["integerValue"].as<const char*>());
  if (!v["doubleValue"].isNull()) return (long long)v["doubleValue"].as<double>();
  return 0;
}
double dnum(JsonVariantConst v, double d) {
  if (!v["doubleValue"].isNull()) return v["doubleValue"].as<double>();
  if (!v["integerValue"].isNull()) return atof(v["integerValue"].as<const char*>());
  return d;
}
// "2026-12-06T16:20:00.123456Z" -> ms since 1970 (UTC)
long long parseTs(const char* s) {
  if (!s) return 0;
  int Y, M, D, h, m, sec;
  if (sscanf(s, "%d-%d-%dT%d:%d:%d", &Y, &M, &D, &h, &m, &sec) != 6) return 0;
  struct tm t = {}; t.tm_year = Y - 1900; t.tm_mon = M - 1; t.tm_mday = D; t.tm_hour = h; t.tm_min = m; t.tm_sec = sec;
  return (long long)mktime(&t) * 1000LL;   // the ESP32 clock runs in UTC
}
void led(bool on) { digitalWrite(LED_PIN, on ? HIGH : LOW); }

// ---------- lock ----------
void lockOutput(bool open) {
  bool power = (open == POWER_OPENS_LOCK);
  digitalWrite(LOCK_PIN, (power != RELAY_ACTIVE_LOW) ? HIGH : LOW);
}
void openLock(int sec) {
  if (!LOCK_INSTALLED) return;
  sec = constrain(sec, 3, MAX_OPEN_SEC);
  lockOutput(true);
  locked = false;
  openUntil = millis() + sec * 1000UL;
  untilMs = nowMs() ? nowMs() + sec * 1000LL : 0;
  needStatus = true;
  Serial.printf("🔓 Opened for %d s\n", sec);
}
void closeLock() {
  lockOutput(false);
  if (!locked) Serial.println("🔒 Locked");
  locked = true; untilMs = 0; needStatus = true;
}

// ---------- HTTPS ----------
int request(const char* method, const String& url, const String& body, String& out, bool auth = true) {
  if (WiFi.status() != WL_CONNECTED) return -1;
  HTTPClient& http = auth ? fsHttp : idHttp;
  if (!http.begin(auth ? fsTls : idTls, url)) return -1;
  http.setTimeout(8000);
  http.addHeader("Content-Type", "application/json");
  if (auth && idToken.length()) http.addHeader("Authorization", "Bearer " + idToken);
  int code = http.sendRequest(method, body);
  out = code > 0 ? http.getString() : "";
  http.end();
  if (code == 401) tokenAt = 0;   // token ran out: sign in again
  return code;
}

bool signIn() {
  String body = String("{\"email\":\"") + email + "\",\"password\":\"" + fkey + "\",\"returnSecureToken\":true}";
  String out;
  const String base = "https://identitytoolkit.googleapis.com/v1/accounts:";
  int code = request("POST", base + "signInWithPassword?key=" + API_KEY, body, out, false);
  if (code != 200) {
    // first time: make the fridge's own account
    code = request("POST", base + "signUp?key=" + API_KEY, body, out, false);
    if (code != 200) {
      if (out.indexOf("EMAIL_EXISTS") >= 0) Serial.println("✗ FRIDGE_KEY غلط: هذي الثلاجة مسجلة بكلمة سر ثانية");
      else Serial.printf("✗ Sign-in failed (%d): %s\n", code, out.c_str());
      return false;
    }
  }
  JsonDocument d;
  if (deserializeJson(d, out)) return false;
  idToken = d["idToken"].as<String>();
  tokenAt = millis();
  Serial.println("✓ متصل بـ Firebase");
  return true;
}

// create fridges/{ID} the first time (it waits there until a family links it)
void registerFridge() {
  String out;
  String body = String("{\"fields\":{\"home\":{\"nullValue\":null},\"cards\":{\"arrayValue\":{}},\"fw\":{\"stringValue\":\"") + FW + "\"}}}";
  int code = request("POST", String(FS) + "fridges?documentId=" + fid, body, out);
  if (code == 200 || code == 409) registered = true;   // 409 = already there
  else Serial.printf("✗ Register failed (%d): %s\n", code, out.c_str());
}

String cardsJson() {
  String j = "{\"arrayValue\":{\"values\":[";
  bool first = true; int from = 1;
  while (from < (int)cards.length()) {
    int to = cards.indexOf(',', from); if (to < 0) break;
    if (!first) j += ",";
    j += "{\"stringValue\":\"" + cards.substring(from, to) + "\"}";
    first = false; from = to + 1;
  }
  return j + "]}}";
}

bool patch(const String& fields, const char* const* keys, int n) {
  String url = String(FS) + "fridges/" + fid + "?";
  for (int i = 0; i < n; i++) { if (i) url += "&"; url += "updateMask.fieldPaths="; url += keys[i]; }
  String out;
  int code = request("PATCH", url, "{\"fields\":{" + fields + "}}", out);
  if (code != 200) Serial.printf("✗ Update failed (%d)\n", code);
  return code == 200;
}

void sendStatus() {
  String f;
  f += "\"t\":" + (isnan(tC) ? String("{\"nullValue\":null}") : "{\"doubleValue\":" + String(tC, 1) + "}");
  f += ",\"h\":" + (isnan(hum) ? String("{\"nullValue\":null}") : "{\"doubleValue\":" + String(hum, 1) + "}");
  f += ",\"at\":{\"integerValue\":\"" + ll(nowMs()) + "\"}";
  f += ",\"locked\":{\"booleanValue\":" + String(locked ? "true" : "false") + "}";
  f += ",\"until\":{\"integerValue\":\"" + ll(untilMs) + "\"}";
  f += ",\"hasLock\":{\"booleanValue\":" + String(LOCK_INSTALLED ? "true" : "false") + "}";
  f += ",\"learn\":{\"booleanValue\":" + String(learning ? "true" : "false") + "}";
  f += ",\"rssi\":{\"integerValue\":\"" + String(WiFi.RSSI()) + "\"}";
  f += ",\"fw\":{\"stringValue\":\"" + String(FW) + "\"}";
  if (DOOR_INSTALLED) {
    f += ",\"door\":{\"booleanValue\":" + String(doorOpen ? "true" : "false") + "}";
    f += ",\"doorAt\":{\"integerValue\":\"" + ll(doorAtMs) + "\"}";
    f += ",\"dinv\":{\"booleanValue\":" + String(doorInv ? "true" : "false") + "}";
  }
  static const char* keys[] = {"t", "h", "at", "locked", "until", "hasLock", "learn", "rssi", "fw", "door", "doorAt", "dinv"};
  if (patch(f, keys, DOOR_INSTALLED ? 12 : 9)) { needStatus = false; lastStatus = millis(); }
}

// add a line to the family's "fridge log" in the app
void logEvent(const char* k, const String& vName = "", const String& vVal = "") {
  if (!homeId.length() || !nowMs()) return;
  long long at = nowMs();
  String id = "f" + ll(at) + k;
  String v = vName.length() ? "\"" + vName + "\":{\"stringValue\":\"" + vVal + "\"}" : "";
  String body = "{\"fields\":{\"k\":{\"stringValue\":\"" + String(k) + "\"},\"at\":{\"integerValue\":\"" + ll(at) +
                "\"},\"id\":{\"stringValue\":\"" + id + "\"},\"v\":{\"mapValue\":{\"fields\":{" + v + "}}}}}";
  String out;
  int code = request("POST", String(FS) + "homes/" + homeId + "/log?documentId=" + id, body, out);
  if (code != 200) Serial.printf("✗ Log failed (%d)\n", code);
}

// ---------- read the fridge's document: family, commands, cards, settings ----------
void poll() {
  String out;
  int code = request("GET", String(FS) + "fridges/" + fid, "", out);
  if (code == 404) { registered = false; return; }
  if (code != 200) return;
  JsonDocument d;
  if (deserializeJson(d, out)) return;
  JsonVariantConst f = d["fields"];

  String h = f["home"]["stringValue"] | "";
  if (h != homeId) {
    homeId = h;
    if (homeId.length()) Serial.println("✓ الثلاجة مربوطة بعائلة");
    else Serial.println("… الثلاجة مو مربوطة. امسح الملصق من التطبيق");
  }

  JsonVariantConst c = f["cfg"]["mapValue"]["fields"];
  cfgMin = dnum(c["min"], 2); cfgMax = dnum(c["max"], 8); cfgAuto = (int)dnum(c["auto"], 30);
  if (c["doorInv"]["booleanValue"].is<bool>()) {
    bool v = c["doorInv"]["booleanValue"].as<bool>();
    if (v != doorInv) { doorInv = v; needStatus = true; Serial.printf("🚪 Door sensor flipped from the app (%s)\n", v ? "inverted" : "normal"); }
  }

  // cards list (the app can remove cards)
  String nc = ",";
  for (JsonVariantConst v : f["cards"]["arrayValue"]["values"].as<JsonArrayConst>()) { nc += v["stringValue"].as<String>(); nc += ","; }
  if (nc == ",") nc = "";
  if (nc != cards) { cards = nc; nvs.putString("cards", cards); Serial.println("✓ Card list updated"); }

  // a command from the app
  JsonVariantConst cmd = f["cmd"]["mapValue"]["fields"];
  String n = cmd["n"]["stringValue"] | "";
  String done = f["done"]["stringValue"] | "";
  if (n.length() && n != doneCmd && n != done) {
    long long at = parseTs(cmd["at"]["timestampValue"] | "");
    long long now = nowMs();
    String op = cmd["op"]["stringValue"] | "";
    bool fresh = at && now && llabs(now - at) < 90000;   // never act on an old command after a restart
    if (fresh) {
      if (op == "open") openLock((int)dnum(cmd["sec"], cfgAuto));
      else if (op == "lock") closeLock();
      else if (op == "learn") { learning = true; learnUntil = millis() + 30000; needStatus = true; Serial.println("… قرّب البطاقة الجديدة من القارئ"); }
    }
    doneCmd = n; nvs.putString("done", doneCmd);
    static const char* keys[] = {"done"};
    patch("\"done\":{\"stringValue\":\"" + n + "\"}", keys, 1);
  }
}

// ---------- RFID ----------
void checkCard() {
#if RFID_INSTALLED
  if (!rfid.PICC_IsNewCardPresent() || !rfid.PICC_ReadCardSerial()) return;
  String uid;
  for (byte i = 0; i < rfid.uid.size; i++) { char b[3]; snprintf(b, sizeof b, "%02X", rfid.uid.uidByte[i]); uid += b; }
  rfid.PICC_HaltA(); rfid.PCD_StopCrypto1();
  if (uid == lastCard && millis() - lastCardAt < 2500) return;
  lastCard = uid; lastCardAt = millis();
  String tag = uid.substring(uid.length() > 4 ? uid.length() - 4 : 0);
  Serial.println("Card " + uid);

  if (learning) {
    learning = false; needStatus = true;
    if (cards.indexOf("," + uid + ",") < 0) {
      cards = (cards.length() ? cards : String(",")) + uid + ",";
      nvs.putString("cards", cards);
      static const char* keys[] = {"cards"};
      patch("\"cards\":" + cardsJson(), keys, 1);
      logEvent("evCardNew", "n", tag);
      Serial.println("✓ Card added");
    }
    return;
  }
  if (cards.indexOf("," + uid + ",") >= 0) {
    openLock(cfgAuto);
    logEvent("evCard", "n", tag);
  } else {
    Serial.println("✗ Unknown card");
    for (int i = 0; i < 6; i++) { led(i % 2); delay(80); }
    if (millis() - lastBadLog > 30000) { lastBadLog = millis(); logEvent("evCardBad", "n", tag); }
  }
#endif
}

// ---------- temperature ----------
void readSensor() {
#if SENSOR_TYPE == 18
  ds.requestTemperatures();
  float t = ds.getTempCByIndex(0), h = NAN;   // DS18B20 has no humidity
  bool bad = t == DEVICE_DISCONNECTED_C;
#else
  float t = dht.readTemperature(), h = dht.readHumidity();
  bool bad = isnan(t) || isnan(h);
#endif
  if (bad) {
    Serial.println("✗ Sensor not answering (check the wires)");
    // never keep sending an old reading as if it were new: after a few misses, send "no reading"
    if (++sensorFails == SENSOR_FAILS) {
      tC = NAN; hum = NAN; outSince = 0; outAlerted = false; needStatus = true;
      logEvent("evSensor");
    }
    return;
  }
  if (sensorFails >= SENSOR_FAILS) needStatus = true;   // the sensor is back: send the reading now
  sensorFails = 0;
  tC = t; hum = h;
  bool out = t < cfgMin || t > cfgMax;
  if (!out) { outSince = 0; outAlerted = false; return; }
  if (!outSince) outSince = millis();
  if (!outAlerted && millis() - outSince > OUT_ALERT_MS) {
    outAlerted = true; needStatus = true;
    logEvent("evTemp", "t", String(t, 1));
  }
}

// ---------- door sensor ----------
// magnet next to the switch (door closed) -> contact closed -> pin LOW
bool readDoor() { return (digitalRead(DOOR_PIN) == HIGH) != doorInv; }
void checkDoor() {
  if (!DOOR_INSTALLED) return;
  bool now = readDoor();
  unsigned long ms = millis();
  if (now != doorOpen) {
    if (!doorChange) doorChange = ms;
    if (ms - doorChange < 150) return;   // ignore bounce
    doorOpen = now; doorChange = 0;
    doorAtMs = nowMs();
    doorSince = ms; doorAlerted = false; needStatus = true;
    Serial.println(doorOpen ? "🚪 Door opened" : "🚪 Door closed");
  } else doorChange = 0;
  if (doorOpen && !doorAlerted && ms - doorSince > DOOR_ALERT_MS) {
    doorAlerted = true; needStatus = true;
    logEvent("evDoorLong", "s", String((ms - doorSince) / 1000));
  }
}

// ---------- setup + loop ----------
void setup() {
  lockOutput(false);              // locked from the very first moment
  pinMode(LOCK_PIN, OUTPUT);
  lockOutput(false);
  pinMode(LED_PIN, OUTPUT); led(false);
  if (DOOR_INSTALLED) { pinMode(DOOR_PIN, INPUT_PULLUP); delay(5); doorOpen = readDoor(); doorSince = millis(); }
  Serial.begin(115200);
  delay(200);
  Serial.println("\n=== m.Ph fridge ===");

  nvs.begin("mph", false);
  // fridge ID + secret: from config.h, or (ready-made firmware file) from the flash settings area
  fid = nvs.getString("fid", FRIDGE_ID); fid.toUpperCase();
  fkey = nvs.getString("fkey", FRIDGE_KEY);
  email = fid; email.toLowerCase(); email += EMAIL_DOMAIN;
  if (!fid.length() || !fkey.length()) Serial.println("✗ No fridge ID/secret: fill FRIDGE_ID and FRIDGE_KEY in config.h");
  cards = nvs.getString("cards", "");
  wName = nvs.getString("wname", WIFI_NAME);
  wUser = nvs.getString("wuser", WIFI_USER);
  wPass = nvs.getString("wpass", WIFI_PASS);
  if (wName == "اسم-الواي-فاي") wName = "";   // placeholder from config.example.h
  pinMode(BOOT_PIN, INPUT_PULLUP);
  doneCmd = nvs.getString("done", "");

#if SENSOR_TYPE == 18
  ds.begin();
#else
  dht.begin();
#endif
#if RFID_INSTALLED
  SPI.begin(); rfid.PCD_Init();
#endif
  // HTTPS only to Google: the certificate must chain to a Google root, or the fridge won't connect
  fsTls.setCACert(GOOGLE_ROOT_CA);
  idTls.setCACert(GOOGLE_ROOT_CA);
  fsHttp.setReuse(true);
  idHttp.setReuse(false);

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  if (wName.length()) { wifiBegin(); Serial.printf("… Connecting to Wi-Fi \"%s\"\n", wName.c_str()); }
  else startPortal();
  configTime(0, 0, "pool.ntp.org", "time.google.com");
}

void loop() {
  unsigned long ms = millis();
  if (portalOn) { dns.processNextRequest(); web.handleClient(); }

  // hold BOOT 3 s: forget the Wi-Fi and open the setup page
  static unsigned long bootDown = 0;
  if (digitalRead(BOOT_PIN) == LOW) {
    if (!bootDown) bootDown = ms ? ms : 1;
    else if (ms - bootDown > 3000) {
      Serial.println("↺ Forgetting Wi-Fi");
      nvs.remove("wname"); nvs.remove("wuser"); nvs.remove("wpass");
      for (int i = 0; i < 10; i++) { led(i % 2); delay(100); }
      ESP.restart();
    }
  } else bootDown = 0;

  if (!locked && (long)(ms - openUntil) >= 0) closeLock();
  if (learning && (long)(ms - learnUntil) >= 0) { learning = false; needStatus = true; }
  checkCard();
  checkDoor();
  if (ms - lastSensor >= SENSOR_MS) { lastSensor = ms; readSensor(); }

  bool online = WiFi.status() == WL_CONNECTED;
  if (!online) {
    led(portalOn ? (ms / 1000) % 2 : false);   // slow blink = setup page is open
    if (!wifiEverOk && ms > 45000) startPortal();   // never connected since power-on: open the setup page
    if (portalOn) {
      // trying the old Wi-Fi again would knock the phone off the setup page, so wait;
      // after 10 min with no phone on it, restart and try the saved Wi-Fi again
      if (wName.length() && ms - portalAt > 600000 && WiFi.softAPgetStationNum() == 0) ESP.restart();
    } else if (wName.length() && ms - lastWifiTry > 15000) { lastWifiTry = ms; WiFi.disconnect(); wifiBegin(); }
    return;
  }
  if (!wifiEverOk) { wifiEverOk = true; Serial.print("✓ Wi-Fi OK, IP "); Serial.println(WiFi.localIP()); }
  if (portalOn) stopPortal();

  if (learning) led((ms / 250) % 2); else led(idToken.length() > 0);

  if (!nowMs()) return;   // wait for the clock
  static unsigned long retryAt = 0;
  if ((long)(ms - retryAt) < 0) return;
  if (!tokenAt || ms - tokenAt > TOKEN_MS) { if (!signIn()) { retryAt = ms + 15000; return; } }
  if (!registered) { registerFridge(); if (!registered) { retryAt = ms + 15000; return; } }

  if (ms - lastPoll >= POLL_MS) { lastPoll = ms; poll(); }
  if (needStatus || ms - lastStatus >= STATUS_MS) sendStatus();
}
