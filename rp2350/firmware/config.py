"""
TiSLY Remote Test — 設定（Thonny で編集）

RP2350 ボード直下に config.py として保存してください。
"""

# TiSLY VPS API ベース URL（末尾スラッシュなし）
API_BASE = "https://tisly.jp"

# VPS server/.env の REMOTE_TEST_TOKEN と同じ値
REMOTE_TEST_TOKEN = "tisly2026test"

# デバイス識別子（将来拡張用・ログ表示）
DEVICE_ID = "rp2350-remote-test-01"

# HOME 防犯ルール同期用物件 ID
SITE_ID = "HOME-JP-ITABASHI-LIVE"

# 防犯ルール同期間隔（ポーリング回数）
SECURITY_RULES_SYNC_EVERY = 10

# 命令取得ポーリング間隔（秒）
POLL_INTERVAL_SEC = 3

# 生存確認（heartbeat）送信間隔（秒）
# 過負荷防止のため 5 分周期
HEARTBEAT_INTERVAL_SEC = 300
heartbeat_interval_sec = HEARTBEAT_INTERVAL_SEC  # main.py 互換エイリアス

# CH1 リレー出力 GPIO（RO1 — 実機確認済み）
CH1_GPIO = 17

# CH1〜CH8 リレー GPIO（Waveshare 02_MQTT サンプル: GPIO17〜24）
CH_GPIO = {
    1: 17,
    2: 18,
    3: 19,
    4: 20,
    5: 21,
    6: 22,
    7: 23,
    8: 24,
}

# DI1〜DI8 デジタル入力 GPIO（Waveshare サンプル: GPIO9〜16）
DI_GPIO = {
    1: 9,
    2: 10,
    3: 11,
    4: 12,
    5: 13,
    6: 14,
    7: 15,
    8: 16,
}

# 入力は active-low（基板LED点灯 = GPIO LOW）
# これは電気極性。接点の NC/NO とは別。
DI_ACTIVE_LOW = True

# 板橋自宅 DI1/DI2 は B接点（NC）。
# 基板LEDの点灯が正常待機、消灯が検知。
# OTA は config.py を上書きしない。
# 実機の main.py も同じ NC を優先する。
DI_CONTACT = {
    1: "NC",
    2: "NC",
}

# リレーは HIGH=コイルON（Waveshare 02_MQTT 準拠）
# True にすると全CHの HIGH/LOW を反転する
RO_ACTIVE_LOW = False

# チャネル単位の HIGH/LOW 反転（未指定は反転しない）
CH_INVERT = {
    1: False,
    2: False,  # DO2 / GPIO18 外側100V
    3: False,  # DO3 / GPIO19 投光器
}

# DI ハードデバウンス（ms）。確定は security_light の 50ms 継続 ON
DI_DEBOUNCE_MS = 50

# オンボード WS2812 RGB（Waveshare ETH-8DI-8RO = GPIO2）
RGB_LED_PIN = 2
RGB_LED_COUNT = 1

# ファームウェア版（PWA「RP2350接続時刻」画面に表示）
FIRMWARE_VERSION = "1.6.10-wdt"

# 物理 WDT（ms）。ループがこの時間戻らないと基板が自ら再起動する。
WDT_TIMEOUT_MS = 8000

# 全現場共通 OTA（config.py 自体は遠隔上書きしない）
OTA_SITE = "itabashi"
OTA_VERSION = "1.0.0"
OTA_CHANNEL = "production"
