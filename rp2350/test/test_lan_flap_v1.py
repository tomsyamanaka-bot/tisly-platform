"""LAN瞬断の純関数。実機モジュールは import しない。"""

import ast
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
FILES = [
    ROOT / "firmware" / "main_toyoshima.py",
    ROOT / "firmware" / "tisly_core_main.py",
    ROOT / "firmware" / "templates" / "rp2350_standard_main.py",
]
NAMES = ("lan_flap_seconds", "observe_lan_link", "attach_lan_flap")


def load_funcs(path):
    tree = ast.parse(path.read_text(encoding="utf-8"))
    picked = []
    for node in tree.body:
        if isinstance(node, ast.FunctionDef) and node.name in NAMES:
            picked.append(node)
    module = ast.Module(body=picked, type_ignores=[])
    ast.fix_missing_locations(module)
    ns = {}
    exec(compile(module, str(path), "exec"), ns)
    return ns


class LanFlapTests(unittest.TestCase):
    def test_each_firmware_copy(self):
        for path in FILES:
            ns = load_funcs(path)
            self.assertIsNone(ns["lan_flap_seconds"](9999))
            self.assertEqual(ns["lan_flap_seconds"](10000), 10)
            self.assertEqual(ns["lan_flap_seconds"](30000), 30)

            was, down, sec = ns["observe_lan_link"](
                False, None, True, 1000, None
            )
            self.assertTrue(was)
            self.assertIsNone(down)
            self.assertIsNone(sec)

            was, down, sec = ns["observe_lan_link"](
                True, None, False, 2000, None
            )
            self.assertEqual(down, 2000)
            self.assertIsNone(sec)

            was, down, sec = ns["observe_lan_link"](
                True, 2000, False, 5000, None
            )
            self.assertEqual(down, 2000)

            was, down, sec = ns["observe_lan_link"](
                True, 2000, True, 11000, 9000
            )
            self.assertIsNone(sec)
            self.assertIsNone(down)

            was, down, sec = ns["observe_lan_link"](
                True, 2000, True, 12000, 10000
            )
            self.assertEqual(sec, 10)
            self.assertIsNone(down)

            was, down, sec = ns["observe_lan_link"](
                True, 2000, True, 32000, 30000
            )
            self.assertEqual(sec, 30)

            body = ns["attach_lan_flap"]({"uptime_sec": 12}, 30)
            self.assertEqual(body["event"], "lan_flap")
            self.assertTrue(body["lan_flap"])
            self.assertEqual(body["disconnect_sec"], 30)
            quiet = ns["attach_lan_flap"]({"uptime_sec": 12}, 9)
            self.assertNotIn("event", quiet)


if __name__ == "__main__":
    unittest.main()
