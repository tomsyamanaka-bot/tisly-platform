"""
卓上検証機の config.py。稼働中の現場へは置かない。
SITE_PROFILE を toyoshima / itabashi / keeprising にすると
同じ tisly_core_main.py のまま、端子と点灯のルールが切り替わる。
未設定の bench はリレーを出さない。OTA は staging だけを見る。
"""

API_BASE = "https://tisly.jp"
API_HOST = "tisly.jp"
API_PORT = 443

TENANT_ID = "TISLYCORE001"
SITE_ID = "SEC-JP-CORE-BENCH"
HOME_SITE_ID = "HOME-JP-CORE-BENCH"
DEVICE_ID = "rp2350-core-bench-01"

# 卓上の初期値。現場へ出す前にプロファイル名を書く。
SITE_PROFILE = "bench"
TIMEZONE_OFFSET_SEC = 32400

SCHEDULE_START = "18:00"
SCHEDULE_END = "06:00"
DURATION_SEC = 30
SECURITY_MODE = "SILENT"
BEAM_LINK_MODE = "notify"
STAGE_WINDOW_SEC = 60
DI_DEBOUNCE_MS = 50

DI_ACTIVE_LOW = True
RO_ACTIVE_LOW = False

STATIC_IP = "192.168.1.200"
STATIC_MASK = "255.255.255.0"
STATIC_GATEWAY = "192.168.1.1"
STATIC_DNS = "8.8.8.8"

RGB_LED_PIN = 2
RGB_LED_COUNT = 1
WDT_TIMEOUT_MS = 8000
HEARTBEAT_INTERVAL_SEC = 300

# 製品の 1.2 / 1.6 とは別番号。ビルドでは上げない。
FIRMWARE_VERSION = "0.3.0"
OTA_SITE = "corebench"
OTA_VERSION = "0.3.0"
OTA_CHANNEL = "staging"
