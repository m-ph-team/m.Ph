"""Build APP/catalog/more.js: the over-the-counter medicines listed on Nahdi Online
(otc-treatments), added to the app's built-in list after the 69 hand-made entries in catalog.js.

Input : tools/nahdi_products.json (downloaded from the Nahdi site: sku, en, ar, manufacturer,
        imf_class, subcats, src, img1, img2) and the pictures in APP/catalog/more/<sku>-1.webp
        (front) and <sku>-2.webp (second picture, usually the back).
Output: APP/catalog/more.js (compact rows, turned into catalog entries when the app opens).
Products already in catalog.js (same Nahdi product page) are skipped.
Run: python3 tools/make_more.py
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'APP')
data = json.load(open(os.path.join(ROOT, 'tools', 'nahdi_products.json'), encoding='utf-8'))

cat_js = open(os.path.join(APP, 'catalog', 'catalog.js'), encoding='utf-8').read()
have_sku = set(re.findall(r'/pdp/(\d+)', cat_js))
have_name = {m.lower().strip() for m in re.findall(r'"en": "([^"]+)"', cat_js)}

# Arabic search words for each Nahdi section, so "كحة" or "مسكن" finds the medicines
SUB_KW = {
    'cough-cold-allergy': 'كحة سعال زكام برد حساسية',
    'smoking-cessation': 'إقلاع عن التدخين',
    'pain-killers': 'مسكن ألم حرارة',
    'topical-pain-killers': 'مسكن موضعي',
    'skin-treatments': 'علاج الجلد',
    'digestive-care': 'هضم معدة',
    'eye-treatments': 'عين قطرة',
    'ear-treatments': 'أذن',
    'men-sexual-health': '',
    'intimate-care': '',
}

def sub_key(s):
    s = str(s)
    for k in SUB_KW:
        if k in s:
            return k
    return ''

rows, seen = [], set()
skipped = 0
for p in sorted(data, key=lambda p: (p.get('en') or '').lower()):
    sku = str(p.get('sku') or '').strip()
    en = re.sub(r'\s+', ' ', (p.get('en') or '')).strip()
    if not sku or not en or sku in seen:
        continue
    if sku in have_sku or en.lower() in have_name:
        skipped += 1
        continue
    f1 = os.path.join(APP, 'catalog', 'more', f'{sku}-1.webp')
    if not os.path.exists(f1):
        continue  # no picture on disk: leave it out
    back = 1 if os.path.exists(os.path.join(APP, 'catalog', 'more', f'{sku}-2.webp')) else 0
    ar = re.sub(r'\s+', ' ', (p.get('ar') or '')).strip()
    ar = re.sub(r'(\d)\?', r'\1%', ar)  # a few Arabic names lost their % sign on the site
    if ar == en:
        ar = ''
    kw = ' '.join(x for x in [p.get('manufacturer') or '', (p.get('imf_class') or '').lower(),
                              *[SUB_KW.get(sub_key(s), '') for s in (p.get('subcats') or [])]] if x)
    kw = ' '.join(dict.fromkeys(kw.split()))
    seen.add(sku)
    rows.append([sku, en, ar, kw, back])

head = '''/* Mini Pharmacy: more medicines for the built-in list, from the over-the-counter section of
   Nahdi Online (nahdionline.com). Pictures: catalog/more/<sku>-1.webp (front) and -2.webp (second
   picture, usually the back); they are only downloaded when shown. The pictures belong to their owners;
   this school project uses them only to show which box is which.
   Row: [Nahdi product number, English name, Arabic name ('' = same as English), search words, has back picture]
   This file is made by tools/make_more.py: edit that script and run it again. */
'''
body = json.dumps(rows, ensure_ascii=False, separators=(',', ':')).replace('],[', '],\n[')
js = head + '''(function(rows){
  var C=window.MPH_CATALOG=window.MPH_CATALOG||[];
  rows.forEach(function(r){var p='catalog/more/'+r[0];
    C.push({id:'n'+r[0],en:r[1],ar:r[2]||r[1],cat:'med',img:p+'-1.webp',img2:r[4]?p+'-2.webp':'',kw:r[3],gtin:[],
      credit:'Nahdi Online',more:1})});
})(''' + body + ');\n'
open(os.path.join(APP, 'catalog', 'more.js'), 'w', encoding='utf-8').write(js)
print(f'{len(rows)} added, {sum(r[4] for r in rows)} with a back picture, '
      f'{sum(1 for r in rows if not r[2])} without Arabic name, {skipped} already in catalog.js, '
      f'{len(js.encode())//1024} KB')
