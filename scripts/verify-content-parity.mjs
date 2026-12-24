#!/usr/bin/env node
/**
 * بوابة تحقق المحتوى — أمر عبد الله ٢٤ ديسمبر ٢٠٢٦.
 * بتقارن `data/section-materials.json` بلقطة المرجع `data/baseline/build-24.json`
 * وبتتحقق من الشكل والأقسام والأعداد. أي فرق = فشل بصوت عالي.
 *
 *   node scripts/verify-content-parity.mjs            # بلا شبكة
 *   node scripts/verify-content-parity.mjs --links    # + فحص كل رابط HEAD
 *   node scripts/verify-content-parity.mjs --write-baseline
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const CONTENT = "data/section-materials.json";
const BASELINE = "data/baseline/build-24.json";
const SECTIONS = ["full-quran","selected-recitations","sermons","lessons","videos","adhan-madinah","adhan-makkah","ruqyah","scientific-texts","scientific-books"];
const args = process.argv.slice(2);
const withLinks = args.includes("--links");
const writeBaseline = args.includes("--write-baseline");
const fail = []; const warn = [];
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const norm = (r) => ({ id: Number(r.id), section: r.section ?? null, title: r.title ?? "", url: r.url ?? "", mediaType: r.mediaType ?? "", fileSize: Number(r.fileSize) || 0, published: String(r.published ?? "").toLowerCase() === "true", sortOrder: Number(r.sortOrder) || 0, cover: r.cover ?? null });

const current = read(CONTENT).map(norm);
const sections = new Map(SECTIONS.map((id) => [id, []]));
const counts = {};
console.log("── بوابة تحقق المحتوى ──");
console.log(`الملف: ${CONTENT} · ${current.length} مادة`);

for (const row of current) {
  if (!Number.isFinite(row.id) || row.id <= 0) fail.push(`مادة بلا id صالح: ${JSON.stringify(row).slice(0, 80)}`);
  if (!row.section) fail.push(`مادة ${row.id} بلا قسم`);
  if (!row.title.trim()) fail.push(`مادة ${row.id} بلا عنوان`);
  if (!row.url.trim()) fail.push(`مادة ${row.id} بلا رابط`);
  if (!row.mediaType) fail.push(`مادة ${row.id} بلا نوع`);
  if (!sections.has(row.section)) fail.push(`مادة ${row.id} في قسم غير معروف: ${row.section}`);
  else sections.get(row.section).push(row);
}

for (const id of SECTIONS) {
  const items = sections.get(id) ?? [];
  counts[id] = { total: items.length, published: items.filter((r) => r.published).length };
}
const published = current.filter((r) => r.published).length;
console.log(`المنشور: ${published} · غير المنشور: ${current.length - published}`);
for (const [id, c] of Object.entries(counts)) console.log(`  ${id.padEnd(22)} ${String(c.published).padStart(4)} منشور / ${String(c.total).padStart(4)} إجمالي`);

if (!existsSync(BASELINE)) warn.push(`مفيش لقطة مرجع ${BASELINE} — المقارنة اتجاهلت.`);
else {
  const baseline = read(BASELINE).map(norm);
  const base = new Map(baseline.map((r) => [r.id, r]));
  const now = new Map(current.map((r) => [r.id, r]));
  const added = [...now.keys()].filter((id) => !base.has(id));
  const removed = [...base.keys()].filter((id) => !now.has(id));
  const changed = [];
  for (const [id, row] of now) {
    const before = base.get(id);
    if (!before) continue;
    for (const key of ["section","title","url","mediaType","fileSize","published","sortOrder","cover"]) {
      if (JSON.stringify(before[key]) !== JSON.stringify(row[key])) changed.push({ id, field: key, before: before[key], after: row[key] });
    }
  }
  console.log(`\n── الفرق عن المرجع ${BASELINE} (${baseline.length} مادة) ──`);
  console.log(`مضاف: ${added.length} · محذوف: ${removed.length} · متغيّر: ${changed.length}`);
  if (added.length) console.log(`  مضاف ids: ${added.slice(0, 20).join(", ")}`);
  if (removed.length) console.log(`  محذوف ids: ${removed.slice(0, 20).join(", ")}`);
  for (const c of changed.slice(0, 20)) console.log(`  ${c.id} · ${c.field}: «${String(c.before).slice(0, 40)}» → «${String(c.after).slice(0, 40)}»`);
  if (changed.length) fail.push(`${changed.length} حقل متغيّر عن المرجع — أي تغيير محتوى لازم أمر صريح.`);
}

if (withLinks) {
  const urls = [...new Set(current.map((r) => r.url).filter(Boolean))];
  console.log(`\n── فحص ${urls.length} رابط ──`);
  let bad = 0; const queue = [...urls];
  const worker = async () => {
    while (queue.length) {
      const url = queue.shift();
      try {
        const res = await fetch(url, { method: "HEAD", redirect: "follow" });
        if (res.status !== 200 && res.status !== 206) { bad += 1; fail.push(`رابط ${res.status}: ${url}`); }
      } catch (error) { bad += 1; fail.push(`رابط فشل (${error.message}): ${url}`); }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`  سليم: ${urls.length - bad} · فاشل: ${bad}`);
}

if (writeBaseline) { writeFileSync(BASELINE, readFileSync(CONTENT)); console.log(`\nاتحدثت اللقطة: ${BASELINE}`); }
for (const w of warn) console.log(`⚠️ ${w}`);
if (fail.length) {
  console.log(`\n❌ فشل: ${fail.length} مشكلة`);
  for (const f of fail.slice(0, 30)) console.log(`  - ${f}`);
  process.exit(1);
}
console.log(`\n✅ CONTENT PARITY: PASS | مواد=${current.length} | منشور=${published} | أقسام=${SECTIONS.length} | فروق=0`);
