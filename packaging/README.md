# Packaging — APK (Android) وEXE (Windows)

> تنبيه صادق: ملفات APK وEXE **لم تُبنَ هنا**؛ هذا المجلد يجهّز كل ما يلزم لبنائها بعد نشر المشروع على Render والحصول على رابط HTTPS. السبب أن APK (TWA) يحتاج رابط النشر الفعلي، وبناء مثبّت Windows يتم على جهاز Windows.

الترتيب الصحيح: **انشر على Render أولاً** (انظر README الرئيسي) ← جرّب الرابط ← ثم غلّف.

## 0) الأسهل: التثبيت كـPWA (بدون أي بناء)

افتح رابط النشر في Chrome على Android أو Windows ← قائمة ⋮ ← **تثبيت التطبيق / Install app**. تحصل على أيقونة ونافذة مستقلة، ويعمل الميكروفون والكاميرا لأن الرابط HTTPS. هذا يكفي لمعظم العروض.

## 1) APK لأندرويد عبر PWABuilder (الأسرع)

1. ادخل [pwabuilder.com](https://www.pwabuilder.com) والصق رابط النشر، واضغط **Start**.
2. تحقق أن فحوص الـManifest والـService Worker والأيقونات خضراء (المشروع مهيأ لها).
3. **Package For Stores → Android** ← اختر **Generate Package** (ينتج حزمة TWA موقّعة بمفتاح تجريبي، أو ارفع مفتاحك إن أردت النشر على المتجر).
4. نزّل الحزمة: فيها `app-release-signed.apk` للتثبيت المباشر على أي هاتف (فعّل «التثبيت من مصادر غير معروفة»)، و`.aab` لرفعها إلى Google Play.

### بديل للمطوّرين: Bubblewrap (TWA من سطر الأوامر)

```bash
npm install -g @bubblewrap/cli
bubblewrap init --manifest https://<رابط-النشر>/manifest.webmanifest
bubblewrap build        # ينتج app-release-signed.apk (يحتاج JDK وAndroid SDK)
```

ملاحظة TWA: ليعمل التطبيق بملء الشاشة دون شريط عنوان، يجب نشر ملف `/.well-known/assetlinks.json` على نطاقك يطابق بصمة مفتاح التوقيع — PWABuilder يولّده لك داخل الحزمة مع تعليمات رفعه.

## 2) EXE لويندوز — غلاف Electron (تطبيق عميل)

المجلد [`electron/`](electron/) فيه غلاف جاهز يفتح رابط النشر في نافذة تطبيق مستقلة، ويمنح أذونات الميكروفون/الكاميرا للمكالمات.

على جهاز Windows (مع Node.js 20+):

```powershell
cd packaging\electron
# ضع رابط نشرك هنا (أو عدّل defaultUrl في package.json)
$env:METWALLY_URL = "https://metwally-chat.onrender.com"
npm install
npm start          # تجربة سريعة
npm run dist       # يبني المثبّت في dist\Metwally Chat Setup *.exe
```

- `METWALLY_URL` يُقرأ وقت التشغيل؛ وإن لم يُضبط يُستخدم `defaultUrl` من `package.json` — عدّله إلى رابطك قبل البناء حتى يعمل الـEXE عند غيرك دون متغيرات.
- المثبّت غير موقّع رقمياً، فسيحذّر Windows SmartScreen أول مرة (More info ← Run anyway). التوقيع يحتاج شهادة مدفوعة.

## 3) EXE لويندوز — الخادم نفسه ذاتي الاحتواء

إن أردت تشغيل **الخادم** على جهاز Windows دون تثبيت .NET (مثلاً عرض محلي داخل قاعة)، استخدم [`../scripts/publish-windows.ps1`](../scripts/publish-windows.ps1):

```powershell
.\scripts\publish-windows.ps1
# ينتج publish\win-x64\MetwallyChat.Server.exe (ملف واحد، ~80MB)
$env:PORT = "5080"; .\publish\win-x64\MetwallyChat.Server.exe
# ثم افتح http://localhost:5080 — وأجهزة الشبكة المحلية تصل عبر http://<IP-الجهاز>:5080
```

تنبيه: عبر HTTP على الشبكة المحلية يعمل النص والملفات، لكن المتصفحات تمنع الميكروفون/الكاميرا خارج HTTPS أو `localhost`؛ للمكالمات بين أجهزة مختلفة استخدم رابط Render المنشور.
