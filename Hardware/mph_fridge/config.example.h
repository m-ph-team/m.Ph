// ===== إعدادات الثلاجة | Fridge settings =====
// انسخ هذا الملف باسم config.h وعبّي القيم. config.h ما ينرفع على GitHub.
// Copy this file to config.h and fill it in. config.h is never uploaded to GitHub.
#include "secrets.h"
wifi.begin(WIFI_SSID, WIFI_PASSWORD);

// 1) الواي فاي (لازم 2.4GHz، الـ ESP32 ما يشوف شبكات 5GHz)
//    تقدر تخليها فاضية "": الثلاجة تفتح شبكة اسمها mPh-<رمز الثلاجة>، ادخلها من جوالك
//    وبتطلع لك صفحة (أو افتح 192.168.4.1) تختار فيها الواي فاي. لتغييره بعدين: اضغط زر BOOT 3 ثواني.
#define WIFI_NAME "اسم-الواي-فاي"
// واي فاي الجامعة أو الشركة اللي يطلب اسم مستخدم: اكتب اسم المستخدم هنا (غالبًا إيميلك الجامعي).
// واي فاي البيت العادي: خلها فاضية ""
#define WIFI_USER ""
#define WIFI_PASS "كلمة-سر-الواي-فاي"

// 2) رمز الثلاجة: نفس الرمز المكتوب على ملصق QR
#define FRIDGE_ID "XXXXXXXX"

// 3) كلمة سر الثلاجة (سرية، لا تنشرها). أي حروف وأرقام، 16 حرف أو أكثر.
#define FRIDGE_KEY "change-me-to-a-long-random-secret"

// 4) حساس الحرارة: 22 = DHT22 (علبة بيضا)، 11 = DHT11 (علبة زرقا)، 18 = DS18B20 (أسود بثلاث رجول، بدون رطوبة)
#define SENSOR_TYPE 22

// 5) القفل وقارئ البطاقات
//    true  = فيه قفل على ريليه (ينفتح من التطبيق ومن البطاقة)
//    false = ما فيه قفل يتحكم فيه الـ ESP32 (مثل قفل F3BC): الحرارة والرطوبة بس
#define LOCK_INSTALLED false
//    true = فيه قارئ بطاقات RC522 موصول بالـ ESP32
#define RFID_INSTALLED false
//    أغلب الريليهات الزرقاء تشتغل بـ LOW. إذا القفل مفتوح وهو المفروض مقفل، غيّرها لـ false
#define RELAY_ACTIVE_LOW true
//    السولينويد ينفتح لما توصله الكهرباء (true). القفل المغناطيسي العكس (false)
#define POWER_OPENS_LOCK true

// 6) حساس الباب المغناطيسي (Reed switch): سلك COM على GPIO 27 وسلك NO على GND
//    true = موصول (التطبيق يعرض الباب مفتوح أو مسكّر، وينبّه إذا ظل مفتوح دقيقة)
#define DOOR_INSTALLED false
//    إذا التطبيق يقول «مفتوح» والباب مسكّر، غيّرها لـ true
#define DOOR_INVERT false
