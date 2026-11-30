"""連続チャタリングと張り付きの退避。デバウンス時間は見ない。"""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "firmware"
sys.path.insert(0, str(ROOT))

from lib.tisly_chatter_guard import (  # noqa: E402
    CHATTER_COUNT,
    RECOVER_MS,
    STUCK_MS,
    ChatterGuard,
)


class ChatterGuardTest(unittest.TestCase):
    def test_five_aborts_enter_once(self):
        guard = ChatterGuard()
        for index in range(CHATTER_COUNT - 1):
            guard.note_abort(1, index * 1000)
            self.assertFalse(guard.relays_paused(1))
        guard.note_abort(1, 4000)
        self.assertTrue(guard.relays_paused(1))
        events = guard.take_events()
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["phase"], "enter")
        guard.note_abort(1, 5000)
        self.assertEqual(guard.take_events(), [])

    def test_stuck_clears_when_level_drops(self):
        guard = ChatterGuard()
        guard.note_level(2, 0, True)
        guard.note_level(2, STUCK_MS - 1, True)
        self.assertFalse(guard.relays_paused(2))
        guard.note_level(2, STUCK_MS, True)
        self.assertTrue(guard.relays_paused())
        self.assertEqual(guard.take_events()[0]["reason"], "stuck")
        guard.note_level(2, STUCK_MS + 1000, False)
        self.assertFalse(guard.relays_paused(2))
        cleared = guard.take_events()
        self.assertEqual(cleared[0]["phase"], "clear")
        self.assertEqual(cleared[0]["reason"], "stuck")
        guard.note_level(2, STUCK_MS + 2000, True)
        self.assertFalse(guard.relays_paused(2))

    def test_new_abort_resets_quiet_window(self):
        guard = ChatterGuard()
        for index in range(CHATTER_COUNT):
            guard.note_abort(1, index * 1000)
        guard.take_events()
        quiet = 4000 + RECOVER_MS - 1000
        guard.note_abort(1, quiet)
        guard.note_level(1, quiet + RECOVER_MS - 1, False)
        self.assertTrue(guard.relays_paused(1))
        guard.note_level(1, quiet + RECOVER_MS, False)
        self.assertFalse(guard.relays_paused(1))


if __name__ == "__main__":
    unittest.main()
