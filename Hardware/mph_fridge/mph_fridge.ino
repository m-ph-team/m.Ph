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
#include <SPI.h>
#include <time.h>
#include <sys/time.h>
#include "config.h"
#ifndef RFID_INSTALLED
#define RFID_INSTALLED false
#endif
#ifndef WIFI_USER
#define WIFI_USER ""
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

// ---------- Firebase project (not secret) ----------
static const char* API_KEY = "AIzaSyBPVhy1JXSvUruVB6A6snw4r6IIUMOWT9A";
static const char* FS = "https://firestore.googleapis.com/v1/projects/m-ph-79978/databases/(default)/documents/";
static const char* EMAIL_DOMAIN = "@fridge.m-ph-79978.firebaseapp.com";
static const char* FW = "1.0";

// ---------- timing ----------
const unsigned long POLL_MS = 3000;          // check for "open" from the app
const unsigned long STATUS_MS = 60000;       // send temperature
const unsigned long SENSOR_MS = 5000;        // read the sensor
const unsigned long OUT_ALERT_MS = 180000;   // out of range this long -> alert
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

String fid, email, idToken, homeId, cards;   // cards = ",UID1,UID2," (kept in flash too)
unsigned long tokenAt = 0, lastPoll = 0, lastStatus = 0, lastSensor = 0, lastWifiTry = 0;
float tC = NAN, hum = NAN;
float cfgMin = 2, cfgMax = 8; int cfgAuto = 30;
bool locked = true, needStatus = true, registered = false;
unsigned long openUntil = 0; long long untilMs = 0;
String doneCmd;
bool learning = false; unsigned long learnUntil = 0;
unsigned long outSince = 0; bool outAlerted = false;
String lastCard; unsigned long lastCardAt = 0, lastBadLog = 0;
bool doorOpen = false, doorAlerted = false; unsigned long doorSince = 0, doorChange = 0; long long doorAtMs = 0;

// Wi-Fi: normal (name + password) or university/company Wi-Fi that asks for a username (WPA2-Enterprise, PEAP)
void wifiBegin() {
  if (strlen(WIFI_USER) > 0) WiFi.begin(WIFI_NAME, WPA2_AUTH_PEAP, WIFI_USER, WIFI_USER, WIFI_PASS);
  else WiFi.begin(WIFI_NAME, WIFI_PASS);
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
  String body = String("{\"email\":\"") + email + "\",\"password\":\"" + FRIDGE_KEY + "\",\"returnSecureToken\":true}";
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
  }
  static const char* keys[] = {"t", "h", "at", "locked", "until", "hasLock", "learn", "rssi", "fw", "door", "doorAt"};
  if (patch(f, keys, DOOR_INSTALLED ? 11 : 9)) { needStatus = false; lastStatus = millis(); }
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
  if (t == DEVICE_DISCONNECTED_C) { Serial.println("✗ Sensor not answering (check the wires)"); return; }
#else
  float t = dht.readTemperature(), h = dht.readHumidity();
  if (isnan(t) || isnan(h)) { Serial.println("✗ Sensor not answering (check the wires)"); return; }
#endif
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
bool readDoor() { return (digitalRead(DOOR_PIN) == HIGH) != DOOR_INVERT; }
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

  fid = FRIDGE_ID; fid.toUpperCase();
  email = fid; email.toLowerCase(); email += EMAIL_DOMAIN;

  nvs.begin("mph", false);
  cards = nvs.getString("cards", "");
  doneCmd = nvs.getString("done", "");

#if SENSOR_TYPE == 18
  ds.begin();
#else
  dht.begin();
#endif
#if RFID_INSTALLED
  SPI.begin(); rfid.PCD_Init();
#endif
  fsTls.setInsecure();   // HTTPS without checking the certificate (keeps it simple on the ESP32)
  idTls.setInsecure();
  fsHttp.setReuse(true);
  idHttp.setReuse(false);

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  wifiBegin();
  Serial.printf("… Connecting to Wi-Fi \"%s\"\n", WIFI_NAME);
  configTime(0, 0, "pool.ntp.org", "time.google.com");
}

void loop() {
  unsigned long ms = millis();

  if (!locked && (long)(ms - openUntil) >= 0) closeLock();
  if (learning && (long)(ms - learnUntil) >= 0) { learning = false; needStatus = true; }
  checkCard();
  checkDoor();
  if (ms - lastSensor >= SENSOR_MS) { lastSensor = ms; readSensor(); }

  bool online = WiFi.status() == WL_CONNECTED;
  if (!online) {
    led(false);
    if (ms - lastWifiTry > 15000) { lastWifiTry = ms; WiFi.disconnect(); wifiBegin(); }
    return;
  }
  static bool said = false;
  if (!said) { said = true; Serial.print("✓ Wi-Fi OK, IP "); Serial.println(WiFi.localIP()); }

  if (learning) led((ms / 250) % 2); else led(idToken.length() > 0);

  if (!nowMs()) return;   // wait for the clock
  static unsigned long retryAt = 0;
  if ((long)(ms - retryAt) < 0) return;
  if (!tokenAt || ms - tokenAt > TOKEN_MS) { if (!signIn()) { retryAt = ms + 15000; return; } }
  if (!registered) { registerFridge(); if (!registered) { retryAt = ms + 15000; return; } }

  if (ms - lastPoll >= POLL_MS) { lastPoll = ms; poll(); }
  if (needStatus || ms - lastStatus >= STATUS_MS) sendStatus();
}
