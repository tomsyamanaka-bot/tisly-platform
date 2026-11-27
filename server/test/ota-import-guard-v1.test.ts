import test from "node:test";
import assert from "node:assert/strict";
import {
  bundleAllowSet,
  extractImports,
  findImportViolations,
  scanDeliveredFirmware,
  strictAllowSet,
} from "../src/firmware/tisly-ota-import-guard-v1.js";

test("a single file with config passes", () => {
  const source = [
    "import time",
    "from machine import Pin",
    "import config",
    "def run():",
    "    import socket",
    "    return config",
  ].join("\n");
  assert.deepEqual(findImportViolations(source, strictAllowSet()), []);
});

test("an external custom import fails the guard", () => {
  const source = "import tisly_net_guard\nfrom tisly_net_guard import resolve_host\n";
  const found = findImportViolations(source, strictAllowSet(), "main.py");
  assert.equal(found.length, 2);
  assert.equal(found[0].module, "tisly_net_guard");
  assert.equal(found[1].module, "tisly_net_guard");
  assert.equal(found[0].file, "main.py");
});

test("comments and strings are not imports", () => {
  const source = [
    "# import tisly_net_guard",
    'TEXT = "import tisly_net_guard"',
    "import time",
  ].join("\n");
  const hits = extractImports(source);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].module, "time");
});

test("a module outside the delivery set still fails", () => {
  const allowed = bundleAllowSet({ "main.py": "main.py" });
  const found = findImportViolations("import tisly_net_guard\n", allowed);
  assert.equal(found.length, 1);
  assert.equal(found[0].module, "tisly_net_guard");
});

test("delivered firmware and the template have no external imports", () => {
  const found = scanDeliveredFirmware();
  assert.deepEqual(found, []);
});
