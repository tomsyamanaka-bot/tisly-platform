/**
 * 配信前に外部 import を止める。
 * 違反が1件でもあれば Exit 1。
 */
import { scanDeliveredFirmware } from "../src/firmware/tisly-ota-import-guard-v1.js";

const found = scanDeliveredFirmware();
if (found.length === 0) {
  console.log("[ota-import] ok");
  process.exit(0);
}
for (const row of found) {
  console.error(`${row.file}:${row.line}: ${row.module}`);
}
console.error(`[ota-import] ${found.length} violation(s)`);
process.exit(1);
