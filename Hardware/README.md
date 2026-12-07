# ثلاجة الصيدلية الصغيرة (ESP32)

البرنامج في [`mph_fridge/`](mph_fridge). يرسل حرارة ورطوبة الثلاجة لتطبيق العائلة كل دقيقة عن طريق Firebase، ويكتب تنبيه في «سجل الثلاجة» إذا الحرارة طلعت عن النطاق 3 دقايق.
إذا ركّبتوا قفل على ريليه وقارئ بطاقات RC522، نفس البرنامج يفتح القفل من التطبيق ومن البطاقة (غيّر `LOCK_INSTALLED` و `RFID_INSTALLED` في `config.h`).

## التوصيل

| القطعة | الرجل | في الـ ESP32 |
|---|---|---|
| DHT22 | + (VCC) | 3V3 |
| DHT22 | out (DATA) | GPIO 4 (D4) |
| DHT22 | − (GND) | GND |
| RC522 (اختياري) | SDA / SCK / MOSI / MISO / RST / 3.3V / GND | 5 / 18 / 23 / 19 / 22 / 3V3 / GND |
| ريليه (اختياري) | VCC / GND / IN | VIN / GND / GPIO 26 |
| حساس الباب المغناطيسي (اختياري) | COM / NO | GPIO 27 / GND |

حط الحساس داخل الثلاجة ومرّر السلك من طرف الباب، وخل الـ ESP32 برا الثلاجة (الرطوبة تضره).

## التحميل بـ PlatformIO (VS Code)

افتح مجلد `mph_fridge` في VS Code (فيه `platformio.ini` جاهز)، وسوّ `config.h` من `config.example.h`، واضغط Upload (السهم تحت). المكتبات تنزل لحالها.

## التحميل على الـ ESP32 (Arduino IDE 2)

1. **File > Preferences > Additional boards manager URLs** وحط: `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
2. **Tools > Board > Boards Manager** وابحث `esp32` وثبّت «esp32 by Espressif Systems».
3. **Tools > Manage Libraries** وثبّت: `ArduinoJson` و `DHT sensor library` (Adafruit، ووافق على تثبيت اللي معها).
4. انسخ `config.example.h` باسم `config.h` وعبّي اسم الواي فاي وكلمة السر (2.4GHz)، ورمز الثلاجة وكلمة سرها. واي فاي الجامعة اللي يطلب اسم مستخدم: اكتب اسم المستخدم في `WIFI_USER`، وللبيت خلها فاضية.
5. **Tools > Board > ESP32 Dev Module** واختر المنفذ من **Tools > Port**، واضغط السهم (Upload). إذا وقف على `Connecting...` اضغط زر BOOT على اللوحة.
6. افتح **Tools > Serial Monitor** على 115200، المفروض تطلع: `✓ Wi-Fi OK` ثم `✓ متصل بـ Firebase`.

## الربط بالتطبيق

سجّل دخول في التطبيق (الإعدادات > الحساب والعائلة)، بعدين امسح ملصق QR اللي على الثلاجة بكاميرا الجوال، أو اكتب رمز الثلاجة في «الثلاجة الذكية».

## كيف يشتغل

- الثلاجة تسجل دخول بحساب خاص فيها `<رمز الثلاجة>@fridge.m-ph-79978.firebaseapp.com` وتكتب في `fridges/<رمز الثلاجة>`.
- العائلة تكتب في نفس المستند: `home` (الربط)، و `cmd` (افتح، اقفل، أضف بطاقة)، و `cfg` (نطاق الحرارة ووقت القفل).
- القواعد في [`firestore.rules`](../firestore.rules): الثلاجة ما تقدر تختار عائلتها، وما أحد يشوفها أو يتحكم فيها غير عائلتها.
