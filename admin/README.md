# لوحة إدارة التلاوات

صفحة ثابتة (HTML/CSS/JS بلا سيرفر وبلا أدوات بناء) تُنشر على GitHub Pages، وتكتب مباشرة في هذا المستودع عبر GitHub API بحساب عبد الله.

- الرابط: https://abduallahali12.github.io/tilawat-audio/admin/
- ملف المحتوى: [`/data/section-materials.json`](../data/section-materials.json) — كل المواد بحقول التطبيق نفسها (id · section · title · fileName · mediaType · fileSize · url · folderId · lessonGroupId · sortOrder) مع `published` و`notes`.
- الملفات الصغيرة (حتى ٢٠ ميجابايت) تُرفع إلى `/media/<القسم>/` وتُضاف إلى نفس الملف.
- الملفات الكبيرة تُرفع على إصدارات المستودع (Releases) بالوسم `content-<القسم>`، ثم تُختار من داخل اللوحة.

## الدخول

رمز وصول (Token) من حساب GitHub الخاص بالمالك، يُحفظ في متصفح واحد فقط:

- الطريقة السريعة: https://github.com/settings/tokens/new?scopes=public_repo — ثم Generate token.
- الطريقة المحددة: Fine-grained token على مستودع `tilawat-audio` فقط بصلاحية `Contents: Read and write`.

## لماذا لا يوجد Device Flow

نقاط GitHub لـ Device Flow (`github.com/login/device/code` و`/login/oauth/access_token`) لا ترسل ترويسات CORS، فلا تستطيع صفحة ثابتة على `github.io` استدعاءها. البديل هو رمز وصول محدود يُحفظ محليًا.

## حدود الرفع من المتصفح

رفع أصول الإصدارات من المتصفح ممنوع أيضًا: `uploads.github.com` لا يدعم CORS (طلب OPTIONS يُرجع 400/401 بلا `Access-Control-Allow-Origin`). لذلك:

- ما دون ٢٠ ميجابايت: رفع مباشر عبر Contents API إلى `media/`.
- ما فوق ذلك: يُرفع يدويًا من صفحة إصدارات القسم على GitHub (واجهة GitHub نفسها)، ثم تُختار المادة من قائمة «ملف مرفوع في القسم».

## الملفات

- `index.html`, `app.css`, `app.js` — اللوحة.
- `fonts/` — خط التطبيق المعتمد (عثمان طه) وخط الواجهة (Cairo).
