# vendor — مكتبات مضمّنة

- **ts-fsrs 6.0.1** (من npm، توزيع ESM في `ts-fsrs/`) — رخصة MIT في `ts-fsrs/LICENSE`.
  تُستورد في `app.js` من `./vendor/ts-fsrs/index.mjs` وتُستخدم فعليًا لجدولة الحفظ.
- **@open-spaced-repetition/srs-kit 1.0.1** — اعتماد وحيد لـ ts-fsrs 6، توزيع ESM في
  `srs-kit/`، رخصة BSD-3-Clause في `srs-kit/LICENSE`. تُحلّ أسماؤها المجردة بـ importmap
  في `index.html` إلى الملفات المحلية، فلا طلبات شبكة للمكتبات.

نُسخت الملفات كما هي من حزم npm دون تعديل (عدا حذف ملفات الأنواع وخرائط المصدر).
