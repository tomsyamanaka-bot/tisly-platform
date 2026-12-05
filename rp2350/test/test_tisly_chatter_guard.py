"""連続チャタリングと張り付きの退避。デバウンス時間は見ない。"""

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / "firmware"
sys.path.insert(0, str(ROOT))

from lib.tisly_chatter_guard import (  # noqa: E402
    BOOT_MASK_MS,
    CHATTER_COUNT,
    RECOVER_MS,
    STUCK_MS,
    ChatterGuard,
    is_triggered,
)


def settled():
    """起動15秒を過ぎたガード。既存の判定を見る。"""
    return ChatterGuard(boot_ms=-(BOOT_MASK_MS + 1))


class ChatterGuardTest(unittest.TestCase):
    def test_five_aborts_enter_once(self):
        guard = settled()
        for index in range(CHATTER_COUNT - 1):
            guard.note_abort(1, index * 1000)
            self.assertFalse(guard.relays_paused(1))
        guard.note_abort(1, 4000)
        self.assertTrue(guard.relays_paused(1))
        events = guard.take_events()
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["phase"], "enter")
        self.assertEqual(events[0]["stage"], 1)
        guard.note_abort(1, 5000)
        self.assertEqual(guard.take_events(), [])

    def test_stuck_clears_when_level_drops(self):
        guard = settled()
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

    def test_repeat_abort_does_not_extend(self):
        guard = settled()
        for index in range(CHATTER_COUNT):
            guard.note_abort(1, index * 1000)
        guard.take_events()
        since = 4000
        guard.note_abort(1, since + RECOVER_MS - 1000)
        guard.note_level(1, since + RECOVER_MS - 1, False)
        self.assertTrue(guard.relays_paused(1))
        guard.note_level(1, since + RECOVER_MS, False)
        self.assertFalse(guard.relays_paused(1))

    def test_boot_mask_ignores_no_and_nc_chatter(self):
        """電源投入後15秒の連打では、NO も NC も保護しない。"""
        for contact, raw in (("NO", True), ("NC", False)):
            guard = ChatterGuard(boot_ms=0)
            active = is_triggered(raw, contact)
            for index in range(CHATTER_COUNT + 1):
                at = index * 1000
                self.assertLess(at, BOOT_MASK_MS)
                guard.note_abort(1, at)
                guard.note_level(1, at, active)
            self.assertFalse(guard.relays_paused(1))
            self.assertEqual(guard.take_events(), [])
            guard.note_level(1, BOOT_MASK_MS, active)
            self.assertFalse(guard.relays_paused(1))
            guard.note_level(1, BOOT_MASK_MS + STUCK_MS, active)
            self.assertTrue(guard.relays_paused(1))
            self.assertEqual(guard.stage_of(1), 1)

    def test_stages_back_off_then_reset_after_quiet(self):
        """1回目5分、再発15分、その次60分。30分静かで戻る。"""
        guard = settled()

        def trip(at):
            for index in range(CHATTER_COUNT):
                guard.note_abort(1, at + index * 1000)
            events = guard.take_events()
            entered = [row for row in events if row["phase"] == "enter"]
            self.assertEqual(len(entered), 1)
            return at + (CHATTER_COUNT - 1) * 1000

        since1 = trip(0)
        self.assertEqual(guard.stage_of(1), 1)
        guard.note_level(1, since1 + 5 * 60 * 1000 - 1, False)
        self.assertTrue(guard.relays_paused(1))
        guard.note_level(1, since1 + 5 * 60 * 1000, False)
        self.assertFalse(guard.relays_paused(1))

        since2 = trip(since1 + 5 * 60 * 1000 + 1000)
        self.assertEqual(guard.stage_of(1), 2)
        guard.note_level(1, since2 + 15 * 60 * 1000 - 1, False)
        self.assertTrue(guard.relays_paused(1))
        guard.note_level(1, since2 + 15 * 60 * 1000, False)
        self.assertFalse(guard.relays_paused(1))

        since3 = trip(since2 + 15 * 60 * 1000 + 1000)
        self.assertEqual(guard.stage_of(1), 3)
        guard.note_level(1, since3 + 15 * 60 * 1000, False)
        self.assertTrue(guard.relays_paused(1))
        guard.note_level(1, since3 + 60 * 60 * 1000, False)
        self.assertFalse(guard.relays_paused(1))

        quiet = since3 + 60 * 60 * 1000 + 30 * 60 * 1000
        guard.note_level(1, quiet, False)
        since4 = trip(quiet + 1000)
        self.assertEqual(guard.stage_of(1), 1)
        guard.note_level(1, since4 + 5 * 60 * 1000, False)
        self.assertFalse(guard.relays_paused(1))


if __name__ == "__main__":
    unittest.main()
