"""同じ tisly_core_main.py に 3 現場の設定を流して再現を見る。"""

import ast
import datetime
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "firmware"))
sys.path.insert(0, str(ROOT / "firmware" / "templates"))

import keeprising_security as kr  # noqa: E402
import rp2350_standard_main as std  # noqa: E402
import tisly_core_main as core  # noqa: E402


FROZEN = {
    "gc",
    "time",
    "json",
    "machine",
    "neopixel",
    "network",
    "ntptime",
    "socket",
    "sys",
    "os",
    "config",
    "ssl",
    "hashlib",
    "uhashlib",
    "binascii",
    "select",
    "struct",
    "array",
    "micropython",
    "rp2",
}


def _utc(hour, minute, offset=32400):
    target = hour * 60 + minute
    return target * 60 - offset + 86400 * 3


def _night():
    jst = datetime.timezone(datetime.timedelta(hours=9))
    moment = datetime.datetime(2026, 1, 2, 21, 0, tzinfo=jst)
    return int(moment.timestamp())


def _day():
    jst = datetime.timezone(datetime.timedelta(hours=9))
    moment = datetime.datetime(2026, 1, 2, 12, 0, tzinfo=jst)
    return int(moment.timestamp())


def _rise(ctrl, levels, now, utc):
    ctrl.poll_inputs(levels, now, utc)
    return ctrl.poll_inputs(levels, now + ctrl.debouncer.confirm_ms, utc)


def test_single_file_imports_only_config_and_frozen():
    text = (ROOT / "firmware" / "tisly_core_main.py").read_text(encoding="utf-8")
    tree = ast.parse(text)
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                assert alias.name.split(".")[0] in FROZEN
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            assert module.split(".")[0] in FROZEN
    assert "import tisly_" not in text
    assert "from tisly_" not in text
    assert "ota_engine" in text
    assert ".ota_reboot" in text
    body = text.split("def main", 1)[1]
    assert body.index("force_outputs_off") < body.index("_open_nic")
    assert body.index("service_once") < body.index("_api_ok")
    assert core.FIRMWARE_LOGIC_VERSION == "0.3.0"
    assert core.OTA_ENGINE == "stream"


def test_three_profiles_keep_their_terminals():
    toy = core.CoreEngine("toyoshima")
    ita = core.CoreEngine("itabashi")
    keep = core.CoreEngine("keeprising")
    assert toy.assignments()["di"] == {1: "beam_far", 2: "beam_near"}
    assert toy.assignments()["do"][1] == "light"
    assert toy.assignments()["do"][2] == "light"
    assert toy.assignments()["do"][3] == "flash"
    assert toy.assignments()["debounce_ms"] == 100
    assert toy.assignments()["schedule_start"] == "18:00"
    assert toy.assignments()["gpio"][1] == 17
    assert toy.assignments()["di_gpio"][1] == 9
    assert toy.assignments()["roles"][1] == "light"
    assert toy.assignments()["roles"][3] == "alarm"
    assert ita.assignments()["di"] == {1: "parking", 2: "garage"}
    assert ita.assignments()["do"][1] == "lock"
    assert ita.assignments()["do"][2] == "light"
    assert ita.assignments()["do"][3] == "light"
    assert ita.assignments()["do"][8] == "fan"
    assert ita.assignments()["debounce_ms"] == 50
    assert ita.assignments()["unlock_ms"] == 1000
    assert ita.assignments()["light_channels"] == [2, 3]
    assert ita.assignments()["roles"][1] == "lock"
    assert ita.assignments()["roles"][8] == "fan"
    assert keep.assignments()["di"][1] == "beam_far"
    assert keep.assignments()["di"][2] == "beam_mid"
    assert keep.assignments()["di"][3] == "beam_near"
    assert keep.assignments()["do"][1] == "patlite"
    assert keep.assignments()["do"][2] == "flood"
    assert keep.assignments()["do"][3] == "flood"
    assert keep.assignments()["do"][4] == "office"
    assert keep.assignments()["debounce_ms"] == 50
    assert keep.assignments()["schedule_start"] == "20:00"
    assert keep.assignments()["flood_channels"] == [2, 3]
    assert keep.assignments()["roles"][1] == "alarm"
    assert keep.assignments()["roles"][2] == "light"
    same = _utc(19, 0)
    assert toy.schedule_open(same) is True
    assert ita.schedule_open(same) is True
    assert keep.schedule_open(same) is False
    noon = _utc(12, 0)
    late = _utc(5, 59)
    end = _utc(6, 0)
    for eng in (toy, ita, keep):
        assert eng.schedule_open(noon) is False
        assert eng.schedule_open(late) is True
        assert eng.schedule_open(end) is False
        assert eng.assignments()["timezone_offset_sec"] == 32400


def test_jst_offset_is_not_written_back():
    clock = type("Clock", (), {})()
    clock.seconds = 1_700_000_000
    clock.writes = []

    def time_fn():
        return clock.seconds

    def gmtime(stamp):
        clock.writes.append(stamp)
        return stamp

    clock.time = time_fn
    clock.gmtime = gmtime
    seen = core.jst_clock(clock, 32400)
    assert seen == 1_700_000_000 + 32400
    assert clock.writes == [1_700_000_000 + 32400]
    eng = core.CoreEngine("toyoshima")
    eng.apply_cloud({"timezoneOffsetSec": 0})
    assert eng.jst_minutes(_utc(12, 0)) != 12 * 60
    eng.apply_cloud({"timezoneOffsetSec": 32400})
    assert eng.jst_minutes(_utc(12, 0)) == 12 * 60
    eng.note_server_jst(21 * 60)
    assert eng.schedule_open(_utc(12, 0)) is True


def test_cloud_json_switches_profile_without_code_change():
    eng = core.CoreEngine("toyoshima")
    eng.apply_cloud('{"siteProfile":"itabashi","durationSec":12,"scheduleStart":"17:00","scheduleEnd":"06:00"}')
    assert eng.profile_name == "itabashi"
    assert eng.assignments()["do"][1] == "lock"
    assert eng.assignments()["duration_sec"] == 12
    assert eng.schedule_open(_utc(17, 30)) is True
    assert eng.schedule_open(_utc(16, 0)) is False
    eng.apply_cloud({"siteProfile": "keeprising"})
    assert eng.assignments()["do"][4] == "office"
    assert eng.assignments()["schedule_start"] == "20:00"


def test_config_object_selects_itabashi_seconds():
    class Config:
        SITE_PROFILE = "itabashi"
        DURATION_SEC = 9
        SCHEDULE_START = "17:00"
        SCHEDULE_END = "06:00"
        TIMEZONE_OFFSET_SEC = 32400

    eng = core.engine_from_config(Config)
    assert eng.profile_name == "itabashi"
    assert eng.duration_sec == 9
    assert eng.schedule_open(_utc(17, 0)) is True
    bench = core.CoreEngine("bench")
    assert bench.physical(0, _night()) == {ch: False for ch in range(1, 9)}


def test_limiter_matches_each_role():
    ita = core.CoreEngine("itabashi")
    guard = core.OutputLimiter(ita.assignments()["roles"])
    assert guard.allow(1, True, 0) is True
    assert guard.allow(1, True, 4999) is True
    assert guard.allow(1, True, 5000) is False
    assert guard.allow(2, True, 0) is True
    assert guard.allow(2, True, 599999) is True
    assert guard.allow(2, True, 600000) is False
    assert guard.allow(8, True, 0) is True
    assert guard.allow(8, True, 9_999_999) is True
    toy = core.CoreEngine("toyoshima")
    lights = core.OutputLimiter(toy.assignments()["roles"])
    assert lights.limit_ms(1) == 600000
    assert lights.limit_ms(3) == 180000
    keep = core.CoreEngine("keeprising")
    floods = core.OutputLimiter(keep.assignments()["roles"])
    assert floods.limit_ms(1) == 180000
    assert floods.limit_ms(2) == 600000
    ita.manual_latch[1] = True
    assert ita.physical(0, _night())[1] is True
    assert ita.physical(4999, _night())[1] is True
    assert ita.physical(5000, _night())[1] is False
    ita.manual_latch[8] = True
    assert ita.physical(0, _night())[8] is True
    assert ita.physical(9_999_999, _night())[8] is True


def test_toyoshima_seconds_match_template_window():
    eng = core.CoreEngine("toyoshima")
    for mode in ("2STEP", "two_stage_blink", "DIRECT"):
        for sec in (5, 30):
            for di in (1, 2):
                eng.beam.configure(mode, sec, 15, True)
                ref = std.BeamWindow()
                ref.configure(mode, sec, 15, True)
                if di == 2:
                    eng.beam.trigger(1, 0)
                    ref.trigger(1, 0)
                eng.beam.trigger(di, 0)
                ref.trigger(di, 0)
                assert eng.beam.levels(0) == ref.levels(0)
                assert eng.beam.levels(sec * 1000) == ref.levels(sec * 1000)
                assert eng.beam.levels(15000) == ref.levels(15000)
                assert eng.beam.levels(sec * 1000)[0] == 0
                assert eng.beam.levels(sec * 1000)[1] == 0
    silent = core.CoreEngine("toyoshima")
    silent.apply_cloud(
        {
            "security_mode": "SILENT",
            "light_duration_sec": 5,
            "flash_enabled": True,
        }
    )
    silent.beam.trigger(1, 0)
    silent.beam.trigger(2, 0)
    assert silent.physical(0, _night())[1] is False
    assert silent.physical(0, _night())[3] is False
    direct = core.CoreEngine("toyoshima")
    direct.apply_cloud(
        {
            "security_mode": "DIRECT",
            "light_duration_sec": 7,
            "flash_duration_sec": 15,
            "flash_enabled": True,
        }
    )
    direct.seed_inputs({1: False, 2: False}, 0)
    events = _rise(direct, {1: True}, 0, _night())
    assert 1 in events[0]["outputs"]
    assert 2 in events[0]["outputs"]
    start = direct.debouncer.confirm_ms
    assert direct.physical(start, _night())[1] is True
    assert direct.physical(start, _night())[2] is True
    assert direct.physical(start + 7000, _night())[1] is False
    assert direct.physical(start + 7000, _night())[2] is False
    assert direct.physical(start + 7000, _night())[3] is True
    assert direct.physical(start + 15000, _night())[3] is False
    assert direct.physical(start, _day())[1] is False
    direct.apply_cloud({"force_relay_test": True})
    assert direct.physical(start, _day())[1] is True
    direct.apply_cloud({"force_relay_test": False, "security_mode": "2STEP"})
    direct.apply_command({"command": "light_all_on"}, start)
    assert direct.physical(start, _day())[1] is True
    assert direct.physical(start, _day())[2] is True
    assert direct.physical(start, _day())[3] is False


def test_itabashi_lock_and_shared_light_seconds():
    eng = core.CoreEngine("itabashi")
    eng.apply_cloud({"durationSec": 7, "guardMode": "night_only"})
    eng.seed_inputs({1: False, 2: False}, 0)
    day_events = _rise(eng, {1: True}, 0, _day())
    assert day_events[0]["outputs"] == []
    assert eng.physical(50, _day())[2] is False
    assert eng.physical(50, _day())[1] is False
    eng.seed_inputs({1: False, 2: False}, 0)
    night = _rise(eng, {1: True}, 0, _night())
    assert night[0]["outputs"] == [2, 3]
    assert 1 not in night[0]["outputs"]
    start = 50
    assert eng.physical(start, _night())[2] is True
    assert eng.physical(start, _night())[3] is True
    assert eng.physical(start, _night())[1] is False
    assert eng.physical(start + 7000 - 1, _night())[2] is True
    assert eng.physical(start + 7000, _night())[2] is False
    assert eng.physical(start + 7000, _night())[3] is False
    eng.seed_inputs({1: False, 2: False}, 10000)
    garage = _rise(eng, {2: True}, 10000, _night())
    assert garage[0]["outputs"] == [2, 3]
    assert eng.physical(10050, _night())[1] is False
    pulsed = eng.pulse_lock(0, 8000)
    assert pulsed == (1, 5000)
    fresh = core.CoreEngine("itabashi")
    assert fresh.pulse_lock(0, None) == (1, 1000)
    assert fresh.physical(0, _day())[1] is True
    assert fresh.physical(0, _day())[2] is False
    assert fresh.physical(999, _day())[1] is True
    assert fresh.physical(1000, _day())[1] is False
    fresh.apply_command({"command": "light_all_on"}, 2000)
    assert fresh.physical(2000, _day())[2] is True
    assert fresh.physical(2000, _day())[3] is True
    assert fresh.physical(2000, _day())[1] is False
    fresh.apply_command({"command": "light_all_off"}, 2010)
    assert fresh.physical(2010, _day())[2] is False
    fresh.apply_command({"command": "light_24v_strobe"}, 3000)
    assert fresh.physical(3000, _day())[2] is True
    assert fresh.physical(3000 + 250, _day())[2] is False
    assert fresh.physical(3000, _day())[1] is False


def test_keeprising_matches_live_controller():
    def pair(rules=None):
        eng = core.CoreEngine("keeprising")
        ref = kr.KeepRisingController()
        if rules:
            eng.apply_rules(rules)
            ref.apply_rules(rules)
        return eng, ref

    def same(eng, ref, levels, now, utc):
        left = eng.poll_inputs(levels, now, utc)
        right = ref.poll_inputs(levels, now, utc)
        assert [row["outputs"] for row in left] == [row["outputs"] for row in right]
        assert [row["di"] for row in left] == [row["di"] for row in right]
        assert eng.physical(now, utc) == ref.physical(now, utc)
        return left

    eng, ref = pair()
    eng.seed_inputs({1: False, 2: False, 3: False, 4: False}, 0)
    ref.seed_inputs({1: False, 2: False, 3: False, 4: False}, 0)
    same(eng, ref, {1: True}, 0, _night())
    events = same(eng, ref, {1: True}, 50, _night())
    assert events[0]["outputs"] == [1]
    assert eng.physical(50, _night())[2] is False

    eng, ref = pair()
    eng.seed_inputs({2: False}, 0)
    ref.seed_inputs({2: False}, 0)
    same(eng, ref, {2: True}, 0, _night())
    events = same(eng, ref, {2: True}, 50, _night())
    assert events[0]["outputs"] == [1, 2, 3]

    eng, ref = pair({"stageWindowSec": 10, "durationSec": 5})
    eng.seed_inputs({2: False, 3: False}, 0)
    ref.seed_inputs({2: False, 3: False}, 0)
    same(eng, ref, {2: True}, 0, _night())
    same(eng, ref, {2: True}, 50, _night())
    same(eng, ref, {2: True, 3: True}, 10100, _night())
    events = same(eng, ref, {2: True, 3: True}, 10150, _night())
    assert events[0]["outputs"] == [2, 3]

    eng, ref = pair()
    eng.seed_inputs({2: False, 3: False}, 0)
    ref.seed_inputs({2: False, 3: False}, 0)
    same(eng, ref, {2: True, 3: True}, 0, _night())
    events = same(eng, ref, {2: True, 3: True}, 50, _night())
    by_di = {row["di"]: row["outputs"] for row in events}
    assert by_di[2] == [1, 2, 3]
    assert by_di[3] == [1, 2, 3, 4]

    eng, ref = pair({"beamLinkMode": "full"})
    eng.seed_inputs({1: False}, 0)
    ref.seed_inputs({1: False}, 0)
    same(eng, ref, {1: True}, 0, _night())
    events = same(eng, ref, {1: True}, 50, _night())
    assert events[0]["outputs"] == [1, 2, 3, 4]

    eng, ref = pair({"beamLinkMode": "notify", "daytimeRelayTest": True})
    eng.seed_inputs({2: False}, 0)
    ref.seed_inputs({2: False}, 0)
    same(eng, ref, {2: True}, 0, _night())
    events = same(eng, ref, {2: True}, 50, _night())
    assert events[0]["outputs"] == []
    assert eng.physical(50, _night()) == {ch: False for ch in kr.OUTPUT_CHANNELS}

    eng, ref = pair({"beamLinkMode": "staged_blink", "durationSec": 30})
    eng.seed_inputs({2: False, 3: False}, 0)
    ref.seed_inputs({2: False, 3: False}, 0)
    same(eng, ref, {2: True}, 0, _night())
    same(eng, ref, {2: True}, 50, _night())
    assert eng.physical(50, _night()) == ref.physical(50, _night())
    assert eng.physical(300, _night()) == ref.physical(300, _night())
    assert eng.physical(300, _night())[2] is False
    assert eng.physical(300, _night())[1] is True
    same(eng, ref, {2: True, 3: True}, 1000, _night())
    same(eng, ref, {2: True, 3: True}, 1050, _night())
    assert eng.physical(1300, _night()) == ref.physical(1300, _night())
    assert eng.physical(1300, _night())[4] is True

    eng, ref = pair()
    eng.seed_inputs({2: False}, 0)
    ref.seed_inputs({2: False}, 0)
    same(eng, ref, {2: True}, 0, None)
    events = same(eng, ref, {2: True}, 50, None)
    assert events[0]["outputs"] == [1, 2, 3]

    eng, ref = pair()
    armed = eng.apply_day_test(3, 1000, 10)
    ref_armed = ref.apply_day_test(3, 1000, 10)
    assert armed == ref_armed
    assert eng.physical(1000, _day()) == ref.physical(1000, _day())
    assert eng.physical(11000, _day()) == ref.physical(11000, _day())
    assert eng.physical(11000, _day())[2] is False

    eng, ref = pair({"patliteThreatEnabled": False})
    eng.seed_inputs({2: False}, 0)
    ref.seed_inputs({2: False}, 0)
    same(eng, ref, {2: True}, 0, _night())
    events = same(eng, ref, {2: True}, 50, _night())
    assert events[0]["outputs"] == [2, 3]

    eng.apply_command(
        {"command": "manual", "channels": [2, 4], "style": "blink", "durationSec": 15},
        2000,
    )
    assert eng.physical(2000, _day())[2] is True
    assert eng.physical(2000, _day())[4] is True
    assert eng.physical(2000 + 250, _day())[2] is False
    assert eng.physical(2000 + 250, _day())[4] is False
    eng.apply_cloud({"floodChannels": [2, 3, 5]})
    assert eng.flood_channels == [2, 3, 5]


def test_standard_guards_and_bench_config():
    assert core.BOOT_ORDER[0] == "outputs_off"
    written = {}
    core.force_outputs_off(lambda channel, level: written.__setitem__(channel, level))
    assert written == {ch: 0 for ch in range(1, 9)}
    files = {}
    core.mark_ota_reboot(lambda name, text: files.__setitem__(name, text))
    assert files[".ota_reboot"] == "1"
    assert core.reset_reason(True, "WDT") == "OTA"
    query = core.version_query("corebench", "0.3.0", "staging")
    assert "ota_engine=stream" in query
    assert "channel=staging" in query
    assert "force" not in query
    plan = core.ota_file_plan(
        {
            "update_required": True,
            "force": True,
            "files": ["main.py"],
        }
    )
    assert plan == []
    plan = core.ota_file_plan(
        {
            "update_required": True,
            "files": ["main.py", "config.py"],
            "skipFiles": ["config.py"],
        }
    )
    assert plan == ["main.py"]
    store = {"main.py": "x = 1\n"}

    def compile_source(text, name):
        compile(text, name, "exec")

    assert core.commit_downloaded("config.py", "A = 1\n", store, compile_source) == "skip"
    assert ".ota_reboot" not in store
    assert core.commit_downloaded("main.py", "def (\n", store, compile_source) == "bad"
    assert store["main.py"] == "x = 1\n"
    assert core.commit_downloaded("main.py", "A = 2\n", store, compile_source) == "ok"
    assert store[".ota_reboot"] == "1"
    assert store["main_backup.py"] == "x = 1\n"
    assert store["main.py"] == "A = 2\n"
    sleeps = []
    kicks = []
    core.boot_wait(lambda: kicks.append("k"), lambda ms: sleeps.append(ms))
    assert sleeps == [500, 500, 500, 500]
    core.clear_dns()
    assert core.dns_lookup("tisly.jp", 0, lambda _host: "203.0.113.10") == "203.0.113.10"
    assert core.dns_lookup("tisly.jp", 1000, lambda _host: "203.0.113.99") == "203.0.113.10"
    assert core.note_link_result(4, False)[1] == "reinit"
    assert core.note_link_result(9, False)[1] == "reset"
    kind = core.recover_nic(
        None,
        lambda: None,
        lambda _ms: None,
        lambda: None,
        lambda: None,
        lambda: False,
        lambda: None,
    )
    assert kind == "static"
    payload = core.build_heartbeat(0, 12500, "OTA", 24.5)
    assert payload["uptime_sec"] == 12
    assert payload["reset_reason"] == "OTA"
    assert payload["board_temp"] == 24.5
    assert payload["ota_engine"] == "stream"
    assert "force" not in payload
    assert core.celsius_from_reading(0.706) == 27.0
    cfg = (ROOT / "firmware" / "config_core_bench.py").read_text(encoding="utf-8")
    assert 'OTA_CHANNEL = "staging"' in cfg
    assert 'OTA_SITE = "corebench"' in cfg
    assert 'SITE_PROFILE = "bench"' in cfg
    assert 'OTA_VERSION = "0.3.0"' in cfg
    core.main()


if __name__ == "__main__":
    test_single_file_imports_only_config_and_frozen()
    test_three_profiles_keep_their_terminals()
    test_jst_offset_is_not_written_back()
    test_cloud_json_switches_profile_without_code_change()
    test_config_object_selects_itabashi_seconds()
    test_limiter_matches_each_role()
    test_toyoshima_seconds_match_template_window()
    test_itabashi_lock_and_shared_light_seconds()
    test_keeprising_matches_live_controller()
    test_standard_guards_and_bench_config()
    print("tisly core profiles ok")
