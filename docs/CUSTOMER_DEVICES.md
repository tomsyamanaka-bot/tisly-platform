# TiSLY 顧客・機器マスター台帳（現場カルテ）

**最終更新:** 2026-09-22  
**対象:** 正規顧客 2 件（豊島邸 / 板橋自宅）+ テスター専用 1 件（`TESTER001`）  
**入口:** お客様 `https://tisly.jp/customer` · 社内 `https://tisly.jp/app`

---

## 0. AI / 開発者向け必須プロンプトルール（最優先）

今後、ユーザー指示に **顧客名（現場名）** が含まれる場合
（例: 「豊島邸」「板橋自宅」「TOYOSHIMA」「ITABASHI」等）は、
コード変更・障害解析・パラメータ調整の **前に必ず本ファイルを参照** し、
以下を特定してから作業すること。

1. `customerCode`（例: `TOYOSHIMA001` / `TOMS001`）
2. `homeSiteId` / `securitySiteId`
3. RP2350 の DI/DO（端子番号）と役割
4. 稼働パラメータ（点灯時間帯・秒数・デバウンス）
5. NVR / ドアホン等の周辺機器

**禁止:** 顧客名だけで別物件の端子・deviceId を推測して変更すること。  
**原則:** 本カルテ → ソース定数 → 実機ルール JSON の順で確認する。  
**入口固定:** 顧客 UI は `/customer`、社内は `/app` のみ。

### 0.1 新規現場の RP2350（追記）

これから作る現場の RP2350 は、`rp2350/firmware/templates/rp2350_standard_main.py` を起点にする。JST（32400 秒は評価時だけ足す）、`ota_engine=stream`、起動時の全 DO 遮断、通電上限、スライダー秒の遠近、稼働秒と起動理由は、このテンプレートに入っている。

豊島邸 `1.2.67`、板橋自宅 `1.6.12`、ウォッシュメイト龍ヶ崎店の稼働ファイル、目標版、OTA 予約へは、このテンプレートを上書きしない。`config.py` は現場ごとに残し、OTA では配らない。出荷前は USB を抜き、PoE だけで緑点滅と OTA 疎通を見てから持ち出す。

2026-11-27、新規現場テンプレートへ、3 秒タイムアウト、400 ミリ秒給餌、DNS のメモリキャッシュ、起動時と 6 時間ごとの NTP を足した。豊島邸の実機だけ、無人時のウォッチドッグ再起動対策として同じ待ちを入れ、`1.2.76` を PoE の OTA で配る。板橋自宅、龍ヶ崎店、Keep Rising の実機コードと目標版は変えていない。`config.py` は上書きしない。

2026-11-27 夜、配信前チェックは、OTA セットに無い独自 import があるとビルドを止める。豊島邸の次期候補は通信 5 回失敗で W5500 を入れ直し、10 回失敗で再起動する。配信はしておらず、目標版も動かしていない。社内 OTA はステージングが初期、全現場一括は OFF。

2026-11-27 夜、豊島邸の母屋だけ、通信ガードを `main.py` に内包し、DHCP の初期化中は 400 ミリ秒のタイマーでウォッチドッグを給餌する。名前解決の差し替えが組込 `socket` に拒否されても、起動は止めず自前の通信だけキャッシュを使う。実機の `config.py` は上書きしない。W5500 を 5 回で入れ直す次期候補は配信しない。配信版は `1.2.77`。板橋自宅、龍ヶ崎店、Keep Rising の実機コードと目標版は変えない。

2026-11-28、豊島邸の母屋だけ、通信 5 回失敗で W5500 を RST し、DHCP を 10 秒・400 ミリ秒給餌で取り直す。失敗なら固定 IP。10 回失敗で再起動する。処理は `main.py` の中にあり、外部モジュールは import しない。実機の `config.py` は上書きしない。配信版は `1.2.77`。板橋自宅 `1.6.15`、龍ヶ崎店と Keep Rising の `1.2.75` は変えない。

2026-11-29、豊島邸の母屋は W5500 のリンクを毎ループ見て、一度つながったあと 10 秒以上切れて戻ったら、5分を待たず `lan_flap` と切断秒を送る。開始時刻はメモリだけで、Flash には書かない。社内の `/app` だけに履歴を残し、30秒以上のときだけ社内Push（15分クールダウン、点検中は抑止）。稼働秒が減った再起動も社内履歴へ残し、OTA更新以外だけ通知する。お客様画面には出さない。端子、`config.py`、JST、3秒タイムアウト、W5500のRST、DO上限、点灯秒数は変えていない。配信版は `1.2.80`。板橋 `1.6.15`、龍ヶ崎店、Keep Rising の目標版と実機版は変えない。

2026-11-29、社内の再起動通知は「【再起動】豊島邸（電源投入）」のように短くし、本文へ直前稼働、現在稼働、前回受信からの経過、日本時刻を入れる。LAN瞬断は「【LAN瞬断】豊島邸（切断1分12秒）」と、復帰時刻と連続稼働。同じ内容を社内の稼働履歴へ残す。お客様画面には出さない。実機の `1.2.80` と他現場の版は変えていない。

### 0.2 天文タイマーと通信復旧（追記）

点灯時刻の計算はサーバーが行う。実機へ渡すのは、これまでと同じ開始と終了の `HH:MM`。初期値は手動で、保存済みの時間帯は変えない。天文に切り替えると、日没と日の出にオフセットを足したその日の時刻を配信する。タイムゾーンは物件ごとの秒で、日本は 32400。

座標は番地ではなく地名の代表点。板橋自宅は板橋区（35.751, 139.709）。豊島邸のカルテは茨城県までなので南茨城の代表点（36.00, 140.15）。龍ヶ崎店は龍ヶ崎市（35.911, 140.183）。Keep Rising は未設定扱いで関東（35.75, 139.70）。

通信が 5 分 30 秒を超えて途絶を通知したあと復帰したら、停止時間付きで社内と施主へ知らせる。点検中と、同じ物件の 15 分以内は Push しない。

### 0.3 社内の信号機一覧（追記）

社内の `/app` に、板橋自宅、豊島邸、龍ヶ崎店、Keep Rising と、グループへ足した新しい現場を並べる。異常、注意、正常の順。行を押すとその現場の詳細へ切り替わる。お客様の `/customer` には出さない。点検中の途絶は注意。65℃以上と再起動の頻発は異常。実機の版は変えない。

### 0.4 物件と子機の増減（追記）

板橋自宅と豊島邸の母屋は本番稼働のまま。豊島邸のはなれは未設置。母屋がオンラインなら、はなれの未受信で物件を異常にしない。ウォッシュメイト龍ヶ崎店の初期はアーカイブ。Keep Rising の初期はデモ。どちらも本番の異常件数と途絶通知から外す。画面から本番へ戻せる。本番稼働中は削除できない。お客様画面には管理パネルと未設置のはなれを出さない。実機の版は変えない。

2026-11-29、全物件サマリーは詳細の最終ハートビートと同じ源で、直近5分ならオンラインにする。はなれが planned / disabled / uninstalled のとき、または保存からユニット行が欠けていても未設置のまま残し、その空の心拍では物件を「未受信」にしない。受信時刻がある途絶は経過時間を出す。実機の版は変えない。

2026-11-30、上部バッジと全物件サマリーは、同じ最新ハートビートで11分未満を「🟢 オンライン（正常）」、11分以上だけ「🔴 オフライン（異常）」にする。5分周期の1回の隙間では赤にしない。未設置のはなれは、これまでどおり物件を未受信にしない。途絶通知と Shelly の10分30秒は変えない。「最新状態に更新」はサマリーもキャッシュせず取り直す。豊島邸 `1.2.83`、板橋 `1.6.16`、実機の Python、`pending: false` は変えていない。

### 0.5 Keep Rising の統一標準（追記）

2026-11-20、Keep Rising だけを本番稼働へ戻し、信号機の件数と途絶通知の対象にした。実機は日本時間（32400 は評価時だけ）、起動直後と 5 分ごとの `ota_engine=stream`、起動時の全 DO 遮断と 2 秒待ち、投光器 600 秒とパトライト 180 秒、心拍の稼働秒・起動理由・盤内温度を持つ。目標版は Keep Rising だけ `1.2.67`。`config.py`、`KEEPRISING001`、DI/DO は変えない。豊島邸 `1.2.67`、板橋 `1.6.12`、龍ヶ崎店の実機と目標版は変えない。

### 0.6 全現場共通コア（追記）

2026-11-28、新規現場の RP2350 は `rp2350/firmware/tisly_core_main.py` と、その現場だけの `config.py` で始める。`SITE_PROFILE` が `toyoshima` なら遠近2段階と威嚇点滅、`itabashi` なら電気錠ワンショットと駐車場・ガレージ、`keeprising` なら投光器と室内灯の個別点灯・点滅。クラウドの設定 JSON で秒数、時間帯、モードを上書きする。独自モジュールは import しない。`bench` はリレーを出さない初期値。

このコアは稼働中の豊島邸・板橋自宅・Keep Rising・龍ヶ崎店の配信ファイルではない。目標版の下限は豊島邸 `1.2.77`、板橋自宅 `1.6.15`、龍ヶ崎店 `1.2.42`、Keep Rising `1.2.69` のまま動かす。全現場一括の OTA 予約にも入れない。

卓上は別物件 `corebench`（`TISLYCORE001`、`HOME-JP-CORE-BENCH`）の staging だけ。見本は `rp2350/firmware/config_core_bench.py`。版は `0.3.0`。USB で書いて PoE だけで 24 時間見てから、その現場の staging に予約する。本番の file map を共通コアへ変えるのは、その記録のあと、現場ごと。他の現場の目標版は、その作業では動かさない。`config.py` は OTA で上書きしない。`force: true` は使わない。

2026-11-29、PC に USB 接続されていた龍ヶ崎店の基板（`WASHMATE001` / `rp2350-ryugasaki-main-01`、当時の実機版 `1.2.42`）を、卓上検証機 `corebench` にした。書き込み前の `config.py`（1395 バイト）と `main.py`（14649 バイト）は PC の `rp2350/backups/ryugasaki_backup/` に退避した。このディレクトリは Git に入れない。実機の `:main.py` は `tisly_core_main.py`、`:config.py` は卓上用（`TISLYCORE001`、`OTA_SITE=corebench`、`OTA_CHANNEL=staging`、`SITE_PROFILE=bench`、版 `0.3.0`、API は `https://tisly.jp`）。ケーブルが無いときに `ifconfig('dhcp')` へ入るとウォッチドッグが給餌できず再起動するため、PHY が下がっているあいだは DHCP を始めず、リンクが無いあいだは名前解決もしない。リレーは `bench` のまま出さない。豊島邸 `1.2.80`、板橋 `1.6.15`、Keep Rising、龍ヶ崎店の目標版と配信マップは変えていない。`npm run build` は実行していない。

### 0.7 ルール14：DI基本B接点（NC）標準（2026-12-05 追記）

防犯と基本の DI は、断線を検知できる B接点（NC）を標準にする。反応がない正常待機では基板 LED が点灯（`raw_on=True`）。反応と断線では消灯（`raw_on=False`）。新規の現場と機能で、断りなく「LED点灯＝検知」と書かない。端子ごとに `contact_type` を `"NC"` か `"NO"` で書き、未指定の初期値は `"NC"`。押しボタン、インターホン連動、一部のフロートスイッチなど、A接点しか出ない機器の端子だけ `"NO"` と明示する。すでに `"NO"` と書いてある端子は消さない。ChatterGuard とイベント判定へ渡すのは、生の LED ではなく正規化後の `is_triggered`。

豊島邸の母屋 DI1（遠）と DI2（近）は `NC`（B接点）。板橋自宅の DI1（駐車場）と DI2（ガレージ）も `NC`（B接点）。点灯が正常待機、消灯が検知。点灯のまま15秒を超えても張り付きには入らない。

参照ソースの正:
- `server/src/shared/customer/customer-tenant-profile-v1.ts`
- `server/src/shared/customer/customer-tenant-bindings-v1.ts`
- `rp2350/firmware/toyoshima_security.py`
- `rp2350/firmware/security_light.py`
- `server/src/home/home-security-rules-v1.ts`

---

## 1. 顧客一覧（正規 2 件 + テスター）

| 表示名 | customerCode | HOME siteId | Security siteId | 専用 UI |
|--------|--------------|-------------|-----------------|--------|
| 豊島邸 | `TOYOSHIMA001`（旧別名 `TOSHIMA001`→正規化） | `HOME-JP-TOYOSHIMA` | `SEC-JP-TOYOSHIMA-001` | 豊島ダッシュボード |
| 板橋自宅 | `TOMS001`（旧別名 `HOME001`→正規化） | `HOME-JP-ITABASHI-LIVE` | `SEC-JP-ITABASHI-LIVE` | 標準 Security Floor |
| テスターデモ（板橋） | `TESTER001`（板橋実機ミラー） | `HOME-JP-ITABASHI-LIVE` | `SEC-JP-ITABASHI-LIVE` | お客様 `/customer` 限定スコープ |
| ウォッシュメイト龍ヶ崎店 | `WASHMATE001`（追記） | `HOME-JP-RYUGASAKI` | `SEC-JP-RYUGASAKI-001` | お客様 `/customer` の Security のみ |

---

## 2. 豊島邸（TOYOSHIMA001）

### 2.1 識別子・通信

| 項目 | 値 |
|------|-----|
| 主装置 deviceId | `rp2350-toyoshima-main-01` |
| 子機 deviceId | `rp2350-toyoshima-detached-01` |
| ファーム TENANT_ID | `TOYOSHIMA001` |
| ファーム SITE_ID | `SEC-JP-TOYOSHIMA-001` |
| HOME_SITE_ID | `HOME-JP-TOYOSHIMA` |
| BUILDING | `main` / `detached` |
| H.View NVR | `192.168.10.50` · RTSP `rtsp://192.168.10.50:554` |
| API 基点 | `/api/home/v1/toyoshima` |
| Heartbeat | 300 秒（5 分）· オフライン判定 **5 分 30 秒** |

### 2.2 主装置（母屋 RP2350 8ch）

| 端子 | 役割 | 備考 |
|------|------|------|
| DI1 | 遠近ビーム 1 | `DI_BEAM_1=1` |
| DI2 | 遠近ビーム 2 | `DI_BEAM_2=2` |
| DO1 | 100V 防犯ライト 1 | 点灯時間帯のみ |
| DO2 | 100V 防犯ライト 2 | 点灯時間帯のみ |
| DO3 | 24V パトライト | **24h** 点滅（`PATLITE_BLINK_MS=500`） |

### 2.2.1 主装置 確定アサイン（遠近2段階・2026-09-21 追記）

既存 2.2 行は残す。運用の正は本表。
各リレー接点は **CR サージアブソーバー保護** を適用する。

| 端子 | 確定役割 | 備考 |
|------|----------|------|
| DI1 | 赤外線ビーム（遠・外周境界） | `DI_BEAM_FAR=1` · 24h Push「⚠️ 外周で接近検知」 |
| DI2 | 赤外線ビーム（近・建物アプローチ） | `DI_BEAM_NEAR=2` · 24h Push「🚨 建物至近で侵入検知！」 |
| DO1 | 100V 防犯ライト 1（主照明） | 夜間のみ · DI1 単独でも点灯 |
| DO2 | 100V 防犯ライト 2（増設投光器） | 夜間のみ · DI2 または DIRECT で点灯 |
| DO3 | 100V フラッシュライト（ストロボ・威嚇回転灯） | 夜間 · `flash_enabled` 時のみ · `flash_duration_sec` |

**遠近2段階ロジック（`security_mode`）**

| モード | 動作 |
|--------|------|
| `2STEP`（既定） | DI1→DO1 のみ / DI2→DO1+DO2 + DO3フラッシュ |
| `DIRECT` | DI1/DI2 とも DO1+DO2 + DO3フラッシュ |
| `SILENT` | 24h Push のみ（ライト・フラッシュ省略） |

### 2.2.1b 赤外線ビームの接点（2026-11-30 追記）

上の端子表は残す。母屋の DI1 と DI2 は、実配線が B接点（NC）である。基板LEDの点灯が正常待機、遮光や断線で LED が消えると検知。GPIO の active-low（LED点灯 = GPIO LOW）とは別の設定である。はなれは未設置で、同じ基板プログラムなら DI1 と DI2 も NC で読む。

| 端子 | 接点 | 基板LED | 論理の検知 |
|------|------|---------|------------|
| DI1 遠 | `NC`（B接点） | 点灯 = 正常待機 | 消灯 |
| DI2 近 | `NC`（B接点） | 点灯 = 正常待機 | 消灯 |

板橋自宅の DI1（駐車場）と DI2（ガレージ）も、実配線は B接点（`NC`）。点灯が正常待機、消灯が検知。豊島邸のファイルは変えない。

ChatterGuard へ渡すのは正規化後の検知だけ。豊島邸で LED が点灯したまま 15 秒を超えても張り付きには入らない。消灯が 15 秒続くときだけ入り、点灯へ戻るとすぐ解ける。10 分に 5 回の揺れは、これまでどおり 15 分リレーを止め、通知は残す。OTA は `/app` の単一物件ボタンまで `pending: false`。

2026-12-05追記。電源投入、WDT再起動、Shelly再起動から15秒は、立ち上がりの接点を保護に数えない。15秒時点の状態を基準に監視を始める。停止は1回目5分、復帰後30分以内の再発は15分、その次は60分。60分の段では社内へ「連続チャタリング（要点検）」を1回だけ出す。再検知では復帰時刻を延ばさない。復帰後30分静かなら段階は0。手動解除も段階を0に戻す。社内カードは「段階1/3・5分で自動復帰」のように出す。お客様の `/customer` には解除ボタンを出さない。豊島邸と板橋自宅の OTA 予約は `pending: false`。ソースの製品版は `1.2.90`。板橋の手動ステージング用は `1.6.17`。押すまで配らない。

2026-12-05追記。予約が false でも版の差だけで実機が更新を取り、豊島邸は `1.2.90`、板橋自宅は `1.6.17` になった。ボタンは押していない。龍ヶ崎店の報告は `1.2.42`、Keep Rising の報告は `1.2.69`。予約が無い照会は相手の版を返す。板橋の次の手動配信用は `1.6.18`。ソースの製品版ラベルは `1.2.91`。予約が無い実機には見せない。`pending: false`。`force: true` は使わない。

2026-12-05追記。板橋自宅の駐車場とガレージは、09:30以降の心拍69回中68回が論理 on だった。実機は `1.6.16` から `1.6.17`、`1.6.18` へ OTA で入り、10:09は電源投入。その後の稼働秒は増えており、WDTの連続再起動ではない。張り付きの clear がサーバーの60分枠を消していたため、「60分停止します」が数分おきに出た。停止中は終了時刻も段階も `lastAlertSentAt` も動かさない。60分の段は送信から60分、手動解除まで再送しない。実機の Python、端子、`config.py`、豊島邸のロジックは変えていない。ソースの製品版ラベルは `1.2.92`。板橋は `1.6.18` のまま。両物件の OTA 予約は `pending: false`。`force: true` は使わない。

2026-12-05追記。板橋自宅の駐車場（DI1）とガレージ（DI2）の実配線は B接点（`NC`）だった。基板LEDの点灯が正常待機、消灯が検知。以前の A接点の読みは誤認で、点灯のまま張り付きの段階3になっていた。手動配信用は `1.6.19`。`config.py` は OTA で上書きしないため、`main.py` が DI1 と DI2 を NC で優先する。起動15秒と ChatterGuard へ渡すのは正規化後の検知だけ。点灯のまま15秒を超えても張り付かない。消灯が15秒続くときだけ入り、点灯へ戻るとすぐ解ける。サーバーは起動時に一度だけ、板橋の DI1・DI2 の段階3と保護タイマーと `lastAlertSentAt` を消す。豊島邸の枠は残す。申告が `1.6.18` 以下の張り付きは受けない。`1.6.19` 以降の本物の消灯は受ける。両物件の予約は `pending: false`。製品版ラベルは `1.2.92` のまま。`force: true` は使わない。

2026-12-05追記。ルール14。防犯と基本DIの初期値は B接点（`NC`）。未指定を A接点として書かない。端子ごとに `contact_type` を明示し、書いていないときは `NC`。A接点しか出ない機器の端子だけ `NO` と書く。すでに `NO` の端子は消さない。ChatterGuard へ渡すのは正規化後の `is_triggered`。豊島邸の母屋 DI1・DI2 と板橋自宅の DI1・DI2 はどちらも `NC`。点灯が正常待機、消灯が検知。板橋の手動配信用は `1.6.20`。`config.py` は上書きしない。`main.py` が DI1 と DI2 を NC で優先し、表に無い端子の初期も NC にする。サーバーは起動時に、板橋 DI1・DI2 に残った段階と保護タイマーと `lastAlertSentAt` を一度消す。豊島邸の枠は残す。申告が `1.6.18` 以下の張り付きは受けない。両物件の予約は `pending: false`。豊島邸の検知ロジックは変えていない。製品版ラベルは公式ビルドで `1.2.93`。稼働中の豊島邸へは自動で配らない。`force: true` は使わない。

| 項目 | 値 |
|------|-----|
| `light_schedule` | 18:00〜06:00（JST・既存と同一） |
| `light_duration_sec` | クラウド同期（既存 `lightingDurationSec`） |
| `flash_duration_sec` | 既定 15 秒 |
| `flash_enabled` | 既定 True |

### 2.2.2 実機DO直結キック（2026-09-21 追記）

既存 2.2 / 2.2.1 は残す。手動点灯は昼夜を無視する。

| 項目 | 値 |
|------|-----|
| 命令キュー | `GET /api/home/v1/toyoshima/command?deviceId=`（板橋 `/api/remote-test/command` とは分離） |
| 手動バイパス | 照明一括ON / ライト1 / ライト2 / フラッシュ威嚇テスト → 即時 DO ON |
| GPIO | CH1=GPIO17 / CH2=GPIO18 / CH3=GPIO19（Waveshare RO1〜RO3） |
| 極性 | HIGH=コイルON（DO青LED点灯）· `RO_ACTIVE_LOW=false` |
| `force_relay_test` | 既定 True。センサー連動も昼間にリレー可 |
| OTA | `main.py`←`main_toyoshima.py` · `config.py` は skipFiles |

### 2.2.3 即時リレーパイプライン（2026-09-21 追記）

既存 2.2 / 2.2.1 / 2.2.2 は残す。手動点灯は 2 秒以内に実機へ届ける。

| 項目 | 値 |
|------|-----|
| 長待ち GET | `GET /api/home/v1/toyoshima/command?deviceId=&waitMs=2000` |
| HB 同梱 | `POST /api/home/v1/toyoshima/heartbeat` 応答の `command` |
| PWA 通知 | WebSocket `type:event` · `topic:toyoshima/relay` |
| 実機ループ | waitMs=2000 + idle 300ms。WDT 8s 以内 |
| 手動バイパス | 昼夜・スケジュール無視。CH HIGH=コイルON（DO青LED） |

### 2.2.4 手動点灯 GPIO 明示キック（2026-09-21 追記）

既存 2.2 / 2.2.1 / 2.2.2 / 2.2.3 は残す。

| 項目 | 値 |
|------|-----|
| ライト1 | `do1_on` · channels `[1]` · GPIO17 HIGH |
| ライト2 | `do2_on` · channels `[2]` · GPIO18 HIGH |
| 一括ON | `bulk_on` · channels `[1,2,3]` · GPIO17/18/19 HIGH |
| PWA | `/customer` `/app` とも `data-ts-light-kick` document capture |
| OTA | `force:true` · `main.py`←`main_toyoshima.py` · `toyoshima_security.py` |

### 2.2.5 DI/DO 完全バインド（2026-09-22 追記）

既存 2.2 / 2.2.1 / 2.2.2 / 2.2.3 / 2.2.4 は残す。上書きしない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.2.2` · `OTA_VERSION=1.2.2` |
| DI サンプリング | メインループで `poll_inputs()` を HTTP より先に実行 |
| 命令待ち | `COMMAND_WAIT_MS=0` · `LOOP_IDLE_MS=50`（2秒長待ち廃止） |
| DI1 遠 | 立上りで **同期** CH1(DO1/GPIO17) HIGH · lightingDurationSec |
| DI2 近 | 立上りで **同期** CH1+CH2 HIGH + CH3 15秒点滅 |
| テストモード | `force_relay_test` 既定 True。昼間でもリレー駆動 |
| 手動 | `do1_on`/`do2_on`/`bulk_on`/`bulk_off`(CH1-3) · `sensor_far`/`sensor_near` |
| VPS バックアップ | `handleMainBeamDetect` が実機キューへ `sensor_far`/`sensor_near` を積む |
| OTA | クラウド最新はバンドル 1.2.2 を広告。ステージングにライブファイルをスナップショット |

### 2.2.6 手動 DO1/DO2/DO3 完全連動（2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.5 は残す。上書きしない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.2.4` |
| GPIO 極性 | HIGH=コイルON をファーム強制。`RO_ACTIVE_LOW` は無視 |
| ライト1 | `do1_on` → CH1/GPIO17 HIGH |
| ライト2 | `do2_on` → CH2/GPIO18 HIGH |
| 一括ON | `bulk_on` → CH1+CH2+CH3 / GPIO17+18+19 HIGH |
| 命令補完 | channels 欠落時もコマンド名から CH を推論 |
| PWA | `/customer` `/app` の外構ライト手動操作に一括ON/OFFを含む。session header 付き POST |
| OTA | クラウド最新 1.2.4 をステージング |

### 2.2.7 リレー GPIO 確定表とピン自己修復（2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.6 は残す。上書きしない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.2.6` · `OTA_VERSION=1.2.6` |
| 公式配列 | Waveshare RP2350-POE-ETH-8DI-8RO **RO1〜RO8 = GPIO17〜24** / **DI1〜DI8 = GPIO9〜16** |
| CH1 | GPIO17（DO1 防犯ライト1） |
| CH2 | GPIO18（DO2 防犯ライト2） |
| CH3 | GPIO19（DO3 フラッシュ） |
| ピンの正 | `main.py` の `BOARD_CH_GPIO`。`config.py` は OTA skipFiles のため実機側が古くても無視して補正する |
| 自己修復 | `set_ch_output` は CH の Pin 未生成時に公式 GPIO で遅延生成する（CH1/CH2 無反応の再発防止） |
| 起動ログ | `relay pinmap CH1=GPIO17 CH2=GPIO18 CH3=GPIO19` |
| DI1 検知 | CH1 HIGH（`lightingDurationSec`） |
| DI2 検知 | CH1+CH2 HIGH ＋ CH3 を `flash_duration_sec`（既定 15 秒） |
| 昼夜バイパス | `force_relay_test` 既定 True。昼間でも DO1/DO2 を駆動 |
| OTA | ライブ版が新しければ本番も `pending=true`。script 取得時もライブと突合して配る |

### 2.2.8 起動フェイルセーフ（セーフモード・2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.7 は残す。上書きしない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.2.8` · `OTA_VERSION=1.2.8`（2.2.9 で 1.2.7 から更新） |
| 症状 | 起動直後クラッシュ → RGB 赤固定（通信途絶）で遠隔復旧不能 |
| 対策1 | `config.py` 読込失敗 → `_FallbackConfig` で LAN/OTA だけ継続 |
| 対策2 | `toyoshima_security` 読込失敗 → セーフモード（HB と OTA のみ） |
| 対策3 | DI/DO は CH 単位 try/except。1 本の GPIO 失敗で全停止しない |
| 対策4 | `print` は `_safe_print`。端末エンコード例外で起動を落とさない |
| 対策5 | `tisly_ota` / `tisly_self_test` の import を `except Exception` へ拡大 |
| 対策6 | メインループの DI・命令・rules 処理を個別 try/except |
| セーフモード | 30 秒周期で LAN 復旧 → HB（`safe_mode:true` + 理由）→ `maybe_update` |
| RGB | セーフモードは **橙点滅**（赤固定と区別） |
| WDT | セーフモード中も 1 秒ごとに feed |
| 検証 | `rp2350/test/test_toyoshima_firmware_boot.py`（machine スタブで import 検証） |

### 2.2.10 センサー検知 → Push 通知（2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.9 は残す。上書きしない。

| 項目 | 値 |
|------|-----|
| 実機 → VPS | `POST /api/home/v1/toyoshima/event`（`building` / `di` / `message` / `siteId` / `deviceId`） |
| 実機の送信条件 | `_is_armed_now()`（一時停止・guard off 以外）または `force_relay_test`。SILENT でも通知は送る |
| Push 発火 | `dispatchToyoshimaSensorNotifyV1()` が DO 制御と独立に起動（await しない） |
| 本文 | `<センサー名>が反応しました（豊島邸）`。名称は `TOYOSHIMA_SENSOR_LABELS_V1` |
| センサー名 | DI1 母屋=外周ビーム（母屋・遠）· DI2 母屋=建物至近ビーム（母屋・近）· DI1 はなれ=道路側センサー（はなれ）· DI2 はなれ=通路側センサー（はなれ） |
| 発報履歴 | `home_system_logs_v1` の `sensor_alert`（Push 可否によらず記録・`sensorId` / `skipReason` 付き） |
| 送信結果 | 同テーブルの `push_notify`（`Push送信` / `Push送信失敗` / `Push見送り`） |
| 見送り条件 | 警戒解除中（`guardMode=off` / 一時停止）· 顧客モード `disarmed` · 通知設定 `off` |

### 2.2.11 センサー検知 Push の最終開通（2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.10 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| 原因 | おでかけ警戒でも `notifyMainFarMode=off` 等が残ると見送り。Promise もレスポンス前に確定する |
| 対策 | `resolveToyoshimaNotifyGateV1()`。`away` は全センサー `critical`。`await` + inflight 保持 |
| ログ | `[toyoshima] event recv / notify gate / push try / push result / POST /event done` |
| 見送り | `disarmed` と一時停止のみ。おでかけ中の個別 off では見送らない |

### 2.2.12 センサー検知 Push の完全独立（2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.11 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| Push | DO 点灯と完全独立。`processToyoshimaSecurityEventV1` 先頭で起動 |
| 24h | 警戒解除（DISARMED）と一時停止以外は無条件 `critical` |
| 履歴 | `sensor_alert` に `detectedAt` / `detectedAtJst` / `sensorName` |
| バックアップ | heartbeat `inputStates` の DI 立上りも同じ経路（20秒重複抑制） |

### 2.2.23 顧客タブ初期表示と未使用センサー非表示（2026-09-23 追記）

既存 2.2 / 2.2.1〜2.2.22 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| 顧客タブ | `/customer` は「お知らせ / 家のようす / 履歴」。初期はお知らせ |
| 通知ボタン | エリア別通知のミュート表示は「通知オフ」（モード値 `silent` は維持） |
| 顧客に出すセンサー | 外周ビーム（母屋・遠）と建物至近ビーム（母屋・近）のみ |
| はなれ | 道路側・通路側は顧客の通知カードから外す。API と社内設定は残す |
| SW | `tisly-pwa-v2564-customer-alert-tab` |

### 2.2.24 遠近威嚇点滅 `two_stage_blink`（OTA 1.2.15 / 2026-10-19 追記）

既存 2.2 / 2.2.1〜2.2.23 は残す。上書きしない。2STEP / DIRECT / SILENT の動作は変えない。

| 項目 | 値 |
|------|------|
| モード ID | `two_stage_blink`（PWA「遠近2段階（威嚇点滅）」） |
| 待機 | DI1=OFF かつ DI2=OFF のあと、点灯維持秒（オフディレイ）経過で DO1〜DO3 を消灯 |
| 外周 DI1 | DO1 を 0.5秒 ON / 0.5秒 OFF。DO2 は点灯。DO3 はフラッシュ連動が ON でも出さない |
| 至近 DI2 | DI1 の状態を問わず DO1 と DO2 を同じ周期で点滅。フラッシュ連動 ON のときだけ DO3 を `flashDurationSec` 点灯 |
| 点滅 | 実機 `PATLITE_BLINK_MS=500`。サーバーから 0.5秒パルスは送らない |
| 保持 | センサー OFF 後に `lightingDurationSec` だけ直前の点灯パターンを維持してから全消灯 |
| OTA | `FIRMWARE_LOGIC_VERSION=1.2.15` · `OTA_VERSION=1.2.15` |
| SW | `tisly-pwa-v2567-toyoshima-blink-mode` |

### 2.2.25 社内と顧客の豊島邸操作を同じ API で双方向同期（2026-10-20 追記）

既存 2.2 / 2.2.1〜2.2.24 は残す。上書きしない。端子・2STEP・はなれ・板橋は変えない。

| 項目 | 値 |
|------|------|
| 対象 | `/app` の TiSLY Security と `/customer` の豊島邸 |
| 共通 API | `PUT /api/home/v1/security-rules` · `POST /api/home/v1/security/mode` · `PUT /api/home/v1/toyoshima/notify-mode` · `POST /api/home/v1/toyoshima/control` · `POST /api/home/v1/toyoshima/bulk-lights` |
| 物件 | `HOME-JP-TOYOSHIMA` / `SEC-JP-TOYOSHIMA-001` / `TOYOSHIMA001` |
| 同期 | 1.5 秒のダッシュボード再取得と、同一ブラウザの BroadcastChannel `tisly-toyoshima-rules-v1` |
| 編集中 | 保存完了までポーリングはスライダー・時刻・モードボタンを戻さない |
| 失敗表示 | 権限不足・通信失敗・テストモード（実機未送信）はトーストで理由を出す |
| SW | `tisly-pwa-v2568-toyoshima-bidir-sync` |

### 2.2.26 遠近2段階の至近フラッシュと再検知防止（OTA 1.2.16 / 2026-10-20 追記）

既存 2.2 / 2.2.1〜2.2.25 は残す。上書きしない。`two_stage_blink`・DIRECT・SILENT・はなれ・板橋は変えない。

| 項目 | 値 |
|------|------|
| 対象 | 母屋 `2STEP`（PWA「遠近2段階」）。モード ID は `2STEP` |
| 外周 DI1 | DO1 ON。DO2 と DO3 は OFF |
| 至近 DI2 | DO1 ON、DO2 ON。フラッシュライト連動 ON のときだけ DO3 を `flashDurationSec` だけ ON にしてから OFF |
| 連動 OFF | 至近でも DO3 は出さない |
| 再検知 | 至近の点灯中と、消灯後 5 秒は同じ DI2 を無視。タイマーは延ばさない |
| 排他 | 新しい点灯の前に、前の点灯タイマーをキャンセルする。古いタイマーはピンを消さない |
| フェイルセーフ | 最大点灯時間で DO1〜DO3 を消す。DI2 が LOW に戻るまで再発報しない |
| デバウンス | DI ハードデバウンスは 100ms のまま。ループ防止はクールダウン側 |
| OTA | `FIRMWARE_LOGIC_VERSION=1.2.16` · `OTA_VERSION=1.2.16` |
| 実機反映 | 母屋が heartbeat で OTA を取るまで、現場のリレーは旧ファームのまま |

### 2.2.27 遠近2段階は常時点灯、一括OFFが点滅を止める（OTA 1.2.17 / 2026-10-20 追記）

既存 2.2 / 2.2.1〜2.2.26 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| 画面の「遠近2段階」 | モード ID `2STEP`。DO1・DO2 は常時点灯。点滅しない |
| 画面の「遠近2段階（威嚇点滅）」 | モード ID `two_stage_blink`。至近で DO1 と DO2 が点滅し続ける |
| 2026-10-20 14:17 の実機 | 選択は `two_stage_blink`、稼働ファームは `1.2.15`。至近で点滅が止まらなかった |
| 戻し先 | `2STEP`。至近は DO1+DO2 常時点灯。フラッシュ連動 ON のときだけ DO3 を設定秒数 ON |
| 再通過 | 点灯を反転して消さない。点灯中の同じ DI2 は無視し、タイマー満了で消灯する |
| 一括OFF | 点灯・点滅タスクをキャンセルし、DO1〜DO3 を OFF にする |
| OTA | `FIRMWARE_LOGIC_VERSION=1.2.17` · `OTA_VERSION=1.2.17` |

### 2.2.28 顧客画面から Web Push を購読（2026-10-20 追記）

既存 2.2 / 2.2.1〜2.2.27 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| 顧客画面 | `/customer` の Security。豊島邸ダッシュボードと板橋自宅の「お知らせ」に購読・状態・通知テストを出す |
| 共通処理 | `security-floor-push-v1.js` の Service Worker 登録と `PushManager.subscribe()` |
| 保存 | `POST /api/notifications/subscribe` に `siteId` / `propertyId` / `customerCode` を載せる |
| 豊島邸 | `SEC-JP-TOYOSHIMA-001` と `HOME-JP-TOYOSHIMA` は同じ物件。`customerCode` は `TOYOSHIMA001` |
| 板橋自宅 | `SEC-JP-ITABASHI-LIVE` と `HOME-JP-ITABASHI-LIVE`。`TOMS001` |
| 配信 | 物件付きの施主購読は、その物件の警報だけ受け取る。社内 `toms-ops` と物件未設定の旧購読は従来どおり届く |

### 2.2.29 お客様ホーム `/customer` から Push を購読（2026-10-20 追記）

既存 2.2 / 2.2.1〜2.2.28 は残す。上書きしない。テスター向け「実機の通知」も残す。

| 項目 | 値 |
|------|------|
| 画面 | `https://tisly.jp/customer` ログイン後のホーム。お知らせの直下 |
| ボタン | `Push通知を登録・購読する` と `通知テストを送る` |
| 状態 | `未登録` / `許可済み` / `ブロック中` |
| 保存 | 社内バーと同じ `registerTislyWebPushV1`。`siteId` / `propertyId` / `customerCode` を付ける |
| 豊島邸 | 通知テストは豊島邸の test-notify。板橋自宅は Security Floor の test-notify |

### 2.2.30 センサー点灯の自動消灯を復旧（OTA 1.2.18 / 2026-10-20 追記）

既存 2.2 / 2.2.1〜2.2.29 は残す。上書きしない。威嚇点滅の点灯パターン、はなれ、板橋は変えない。

| 項目 | 値 |
|------|------|
| 対象 | 母屋。センサーで点いた DO は `lightingDurationSec` 後に OFF |
| 失敗時 | 消灯タスクが例外でも、その点灯世代が生きていれば DO を OFF |
| 秒数 | ルールの `lightingDurationSec` / `light_duration_sec` と、命令の `durationMs` |
| 再検知 | 点灯中の至近は消灯タイマーを延長する。Push は増やさない。消灯後 5 秒は再点灯しない |
| OTA | `FIRMWARE_LOGIC_VERSION=1.2.18` · `OTA_VERSION=1.2.18` |
| 実機反映 | 母屋が heartbeat で OTA を取るまで、現場のリレーは旧ファームのまま |

### 2.2.31 連続検知でライトを瞬断しない（OTA 1.2.19 / 2026-10-20 追記）

既存 2.2 / 2.2.1〜2.2.30 は残す。上書きしない。威嚇点滅の点灯パターン、はなれ、板橋は変えない。

| 項目 | 値 |
|------|------|
| 現象 | 外周のあと至近を遮ると、DO1 が約 0.5 秒 OFF になっていた |
| 原因 | 消灯タイマーをキャンセルしたとき、リレーピンまで LOW にしていた |
| 修正 | 点灯中の再検知はピンを OFF にせず、消灯時刻だけ延長する |
| 段階侵入 | 遠（DO1）から近（DO1+DO2）へ増えても、既に点いている DO1 は落とさない |
| 秒数 | `45` は 45 秒（45000ms）。`45000` はそのまま 45 秒。45ms では消さない |
| 画面 | システムバージョンは実機 heartbeat の版。配信は `1.2.19` |
| OTA | `FIRMWARE_LOGIC_VERSION=1.2.19` · `OTA_VERSION=1.2.19` |

### 2.2.32 配信バージョンはビルドで +1 する（2026-10-20 追記）

既存 2.2 / 2.2.1〜2.2.31 は残す。上書きしない。威嚇点滅の点灯パターン、はなれ、板橋は変えない。

| 項目 | 値 |
|------|------|
| 上げ方 | リポジトリ直下の `npm run build`。`scripts/bump-tisly-version.mjs` がパッチを +1 |
| 書き込み先 | ルート `package.json`、`toyoshima_security.py`、`config_toyoshima.py`、`tisly-release-version-v1.js` |
| 画面 | 豊島邸のシステムバージョンは配信版。実機が違うときだけ `（実機 v…）` を足す |
| 板橋 | `1.6.x` のまま。この仕組みでは上げない |
| VPS | `server/` 内ビルドでは上げない。git に入った版を配信する |

### 2.2.33 社内画面の設定サマリーと顧客カルテ（2026-10-20 追記）

既存 2.2 / 2.2.1〜2.2.32 は残す。上書きしない。威嚇点滅の点灯パターン、はなれ、板橋の端子は変えない。

| 項目 | 値 |
|------|------|
| 画面 | `/app/security-v1` の上部「現在の設定サマリー」 |
| 読み方 | 保存済み防犯ルールを読むだけ。JSON は書き換えない |
| カルテ | `docs/clients/toyoshima.md` · `docs/clients/itabashi.md` |
| 更新 | 設定や顧客画面の出し分けを変えたら、該当カルテの文章も更新する |

### 2.2.34 設定サマリーは保存値から組み立てる（2026-10-20 追記）

既存 2.2 / 2.2.1〜2.2.33 は残す。上書きしない。はなれ、板橋の端子、威嚇点滅の点灯パターンは変えない。

| 項目 | 値 |
|------|------|
| 関数 | `generateSettingsSummary(tenantData)` |
| 入力 | 保存済みの点灯時間・秒数・感応度・モードと、現場カタログのセンサー名 |
| 物件追加 | 新しい物件も同じ関数。定型文の追加は不要 |
| OTA | 実機の申告版が配信版より古いとき、心拍応答に最新版と取得URLを返す。版番号はここで増やさない |

### 2.2.35 設定サマリーは社内画面の全物件に出す（2026-10-21 追記）

既存 2.2 / 2.2.1〜2.2.34 は残す。上書きしない。はなれ、板橋の端子、威嚇点滅の点灯パターンは変えない。

| 項目 | 値 |
|------|------|
| 表示 | `/app/security` で選んだ物件すべて。豊島邸でフロア箱を隠してもサマリーは残す |
| 非表示 | `/customer` と `/customer/security` には出さない |
| データ | 保存済み JSON は読取のみ |

### 2.2.36 豊島邸母屋の遠近点灯（2026-10-21 追記）

既存 2.2 / 2.2.1〜2.2.35 は残す。上書きしない。はなれ、板橋、威嚇点滅 `two_stage_blink` の点灯パターンは変えない。

| 項目 | 値 |
|------|------|
| 対象 | 母屋 `2STEP`。モード ID はそのまま |
| 遠 DI1 | DO3 点灯。DO1 は常時点灯。DO2 は消灯 |
| 近 DI2 | DO3 点灯。DO1 と DO2 は 0.5 秒点滅 |
| 消灯 | 設定秒数のあと点灯と点滅を止め、DO1〜DO3 を OFF |
| 日中 | テストスイッチ OFF ならリレーを出さない。通知は出す |
| OTA | 豊島邸の実機だけ。`update_required` は申告版が配信版より古いとき |

### 2.2.38 豊島邸OTAは小さいファイルから入れて書き込む（2026-10-21 追記）

既存 2.2 / 2.2.1〜2.2.37 は残す。上書きしない。板橋の 1.6.x は変えない。

| 項目 | 値 |
|------|------|
| 最初の配信 | 申告版が配信版と違う豊島邸には `boot.py` と `lib/tisly_ota.py` だけ返す |
| ダウンロード | `GET /api/firmware/toyoshima/script?name=lib/tisly_ota.py` は 200。中身は配信版 |
| その次 | 新しい取得処理が残りのスクリプトを受信しながら書き、版が一致するまで繰り返す |
| 心拍 | 実機への応答に画面用の大きな JSON は付けない |

### 2.2.39 豊島邸母屋の遠近点灯を4モードへ統一（2026-10-22 追記）

既存 2.2 / 2.2.1〜2.2.38 は残す。上書きしない。はなれと板橋の端子は変えない。母屋の点灯の正は本節。

| 項目 | 値 |
|------|------|
| 遠近2段階 `2STEP` | 遠 DI1 は DO1 のみ点灯。遠のあとの近 DI2 は DO1・DO2・DO3 をすべて点灯 |
| 威嚇点滅 `two_stage_blink` | 遠 DI1 は DO1 のみ点滅。遠のあとの近 DI2 は DO1・DO2・DO3 をすべて点滅 |
| すぐ全点灯 `DIRECT` | 遠も、遠のあとの近も、DO1・DO2・DO3 をすべて点灯 |
| 通知のみ `SILENT` | 昼夜ともライトとフラッシュは出さない。通知だけ |
| 遠のすり抜け | 通知のみ以外で、遠が無く近だけ反応したときは DO1 と DO2 だけ点灯。DO3 は出さない。秒数は防犯ライト点灯維持時間 |
| 日跨ぎ | 開始が終了より遅い（例: 18:00〜06:00）とき、その間を夜間と判定する |
| 警戒 OFF | 一時停止と `guardMode=off` はライトとフラッシュを出さない |
| 顧客画面 | 手動ライトは「防犯ライト手動動作」の5ボタンだけ即時。モード・点灯時間・通知条件は「設定変更を確定する（保存）」まで保存しない |
| 通知ラベル | 条件設定の表示は遠センサー / 近センサー。Push本文のセンサー名は従来のまま |
| ポータル | ご契約の機能は TiSLY Security のみ。ご利用メニューは出さない。Push登録はお客様トップの「Push通知を登録・購読する」だけ。テスター用の「実機の通知」バーは出さない |

### 2.2.40 ハートビートはセンサー発報に使わない（2026-10-22 追記）

既存 2.2 / 2.2.1〜2.2.39 は残す。上書きしない。板橋の heartbeat は変えない。

| 項目 | 値 |
|------|------|
| ハートビート | 死活・盤内温度・ファーム版・IP・リレー状態だけ。`inputStates` は送らない |
| 発報 | DI の立上りは `POST /event` だけ。5分 heartbeat では「外周で接近検知」「建物至近で侵入検知」を出さない |
| DI 未結線 | アクティブLow のため DI1〜DI8 は内部プルアップ。未結線を検知側（Low）に倒さない |

### 2.2.41 豊島邸 DI 名称と発報確認（2026-10-22 追記）

既存 2.2 / 2.2.1〜2.2.40 は残す。上書きしない。板橋の駐車場センサー / ガレージセンサーは変えない。

| 項目 | 値 |
|------|------|
| DI1 | 履歴・Push・保存テキストは「外側・遠センサー検知」。旧称（駐車場センサー、外周で接近検知、遠センサー、外周ビーム、道路側）は表示時に読み替える |
| DI2 | 履歴・Push・保存テキストは「建物側・近センサー検知」。旧称（ガレージセンサー、建物至近で侵入検知、近センサー、通路側）は表示時に読み替える |
| 確認した | 顧客の赤い「発報があります」カード内。押すと現在の警報だけを解除し「安全確認：異常なし」へ戻す。検知ログと今月の発報件数は消さない |

### 2.2.42 威嚇点滅の消灯と近センサー単独の作業灯（2026-10-24 追記）

既存 2.2 / 2.2.1〜2.2.41 は残す。上書きしない。はなれと板橋の端子は変えない。

| 項目 | 値 |
|------|------|
| モード | 遠近2段階（威嚇点滅）`two_stage_blink` |
| 消灯 | 点滅も常時点灯も、防犯ライト点灯維持時間の開始から数える。時間が来たら点滅ループを抜け、DO1・DO2・DO3 をすべて消す。センサーがONのままでも消す。両方の入力が戻るまで、同じ検知では点灯し直さない |
| 遠 DI1 | DO1 のみ点滅。DO2 と DO3 は出さない |
| 遠のあとの近 DI2 | DO1・DO2・DO3 を点滅。遠の直近履歴は外周タイムアウト（初期 120 秒）の中だけ |
| す抜け | 遠の直近履歴が無い近だけは作業灯。DO1 と DO2 を点滅なしで点灯し、DO3 は出さない。点灯維持時間で消す |
| 実機 | 手元の RP2350 へ USB 書き込み。配信版より手元が新しいときは OTA で古い版へ戻さない |

### 2.2.43 日中は通知のみ、夜間だけセンサー連動（2026-10-30 追記）

既存 2.2 / 2.2.1〜2.2.42 は残す。上書きしない。保存済みの点灯時刻と「昼間でもセンサー連動」の値は書き換えない。板橋の点灯と、はなれのパトライト（DO2）は変えない。

| 項目 | 値 |
|------|------|
| 通知 | DI 反応の Push と履歴は昼夜を問わず出す |
| リレー | 点灯時間帯（初期 18:00〜06:00、日跨ぎ）のときだけ DO を出す。日中かつテスト OFF は DO1〜DO3 を出さない |
| テスト ON | 日中もセンサー連動でリレーを出す。夜間はテストのオンオフを見ない |
| 手動 | `do1_on` など手動は昼夜を無視する。`sensor_far` / `sensor_near` は昼夜判定に従う |
| 時刻 | 実機 RTC ではなく、ルール JSON の `jstMinutes`（JST、UTC+9）を正とする。未受信のときだけ `time.time()` を UTC とみなして +9 時間する |
| 対象 | 豊島邸母屋のライトと、はなれのライト（DO1）。板橋 `security_light.py` は対象外 |

### 2.2.37 豊島邸OTAはファイルの版と一致するまで返す（2026-10-21 追記）

既存 2.2 / 2.2.1〜2.2.36 は残す。上書きしない。板橋の 1.6.x は変えない。

| 項目 | 値 |
|------|------|
| 配信版 | `toyoshima_security.py` の `FIRMWARE_LOGIC_VERSION` と `config_toyoshima.py` の `OTA_VERSION` |
| 判定 | 豊島邸の申告文字列が配信版と一致するまで `update_required` と `has_ota_update` を返す |
| 他物件 | 板橋はこの一致判定に入れない |

### 2.2.22 至近単独ではフラッシュ（DO3）を出さない（OTA 1.2.14 / 2026-09-23 追記）

既存 2.2 / 2.2.1〜2.2.21 は残す。上書きしない。2STEP の至近は 2.2.26 でフラッシュ連動に戻した。本節の DO3 抑止は DIRECT の至近単独に残る。

| 項目 | 値 |
|------|------|
| 判定 | 外周（DI1）が先に反応した `perimeterTimeoutSec` 以内の至近（DI2）だけ段階侵入 |
| 至近が先 / 単独 | DO1+DO2 のみ。DO3 フラッシュは起動しない |
| 段階侵入 | DO1+DO2 に加え DO3 を点灯 |
| 手動威嚇 | `patlite_test` / `flash_test` は従来どおり DO3 を駆動 |
| OTA | `FIRMWARE_LOGIC_VERSION=1.2.14` · `OTA_VERSION=1.2.14` |

### 2.2.21 盤内温度 2段階アラートと TOMS 限定通知（OTA 1.2.13 / 2026-09-23 追記）

既存 2.2 / 2.2.1〜2.2.20 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| ファン | 45.0℃ ON / 40.0℃ OFF。空きリレー **RO8（CH8 / GPIO24）**。照明 DO1〜DO3・解錠 CH1 は使わない |
| HB | 300 秒。`board_temp` / `boardTemp` / `fan_on` |
| 50℃ | TOMS `/app` のみ「先回り点検」Push。施主は通知なし・軽微な注意 |
| 60℃ | TOMS と施主の両方へ緊急 Push |
| OTA | `FIRMWARE_LOGIC_VERSION=1.2.13` · `OTA_VERSION=1.2.13` |
| SW | `tisly-pwa-v2563-board-temp-toms` |

### 2.2.20 アラーム発報カードからカメラ画像削除（2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.19 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| 対象 | `/app` · `/customer` の発報カードと履歴 |
| 表示 | 発生日時・検知センサー名・対応完了のみ。スナップ非表示 |
| SW | `tisly-pwa-v2562-alarm-no-snap` |

### 2.2.19 即時 /event ソケット送信とスライダー色分け（OTA 1.2.12 / 2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.18 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| 実機 | `/event` は生ソケット・2.5秒タイムアウト。WDT 8秒前に必ず戻る |
| 例外 | JSON / OSError / MemoryError を握り ASCII 再送 |
| サーバ | 検証済み `/event` は処理失敗でも 200 `accepted` |
| UI | 秒スライダー＝暖色、ms感度＝寒色（⚡/🐢） |
| OTA | `FIRMWARE_LOGIC_VERSION=1.2.12` · `OTA_VERSION=1.2.12` |
| SW | `tisly-pwa-v2561-event-slider-split` |

### 2.2.18 社内物件切替・通知条件・顧客カメラCTA（2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.17 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| 社内 | `/app` セレクタで板橋 / 豊島の感応度・通知条件が切り替わる |
| 保存 | スライダー / タップは対象テナントの rules へ即時保存し実機同期 |
| 顧客 | 映像・スナップ非表示。`カメラを見る`（Guard Viewer）のみ |
| SW | `tisly-pwa-v2560-toms-site-notify-camera` |

### 2.2.17 Web Push 強制発火（2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.16 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| 対象 | `TOYOSHIMA001` · `/event` · `dispatchToyoshimaSensorNotifyV1` |
| 条件 | `sensor_alert` を書いた検知は Push を無条件で 1 回呼ぶ |
| 失敗 | コンソールへ `Push Send Error: …`（VAPID / Subscription invalid 等） |
| 購読 | `notification_tokens` と `pwa_subscriptions` を合算 |
| 既存保護 | 2.2 系・はなれ・板橋は非破壊 |

### 2.2.16 即時 /event の確実発火（OTA 1.2.11 / 2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.15 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.2.11` · `OTA_VERSION=1.2.11` |
| 実機 | GPIO 後に同期 1 回 POST。`create_task` は失敗時再送のみ。例外は握る |
| 文字化け | dumps / 絵文字失敗時は `DI{n} detect` で再送 |
| サーバ | `/event` は 2 秒バーストのみ抑制。初回検知は Push を止めない |
| HB | 同一 ON の再送は従来どおり 45 秒＋ sticky ON |

### 2.2.15 センサー通知の重複ループ防止（OTA 1.2.10 / 2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.14 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.2.10` · `OTA_VERSION=1.2.10` |
| 実機 | `/event` 成功後 `_event_acked`。物理 OFF まで再送しない |
| サーバ | DI 状態は物理 OFF まで保持。同一センサー短時間重複は Push スキップ |
| HB | 同一 ON の再送は立上りにならない |

### 2.2.14 センサー検知の即時 /event 送信（OTA 1.2.9 / 2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.13 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.2.9` · `OTA_VERSION=1.2.9` |
| 即時送信 | DI 立上りで GPIO 後すぐ `POST /api/home/v1/toyoshima/event` |
| 独立 | heartbeat 5 分周期とは別キュー。失敗は 200ms 再送 |
| サーバ | source=`event` はクールダウン無視。heartbeat バックアップのみ重複抑制 |

### 2.2.13 通知ストッパー解除・昼夜ライト分離・警戒ON/OFF（2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.12 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| ストッパー | `TOYOSHIMA_NOTIFY_COOLDOWN_MS_V1=45000`。発報後 45 秒で DI 状態を `off` に戻す |
| 再通知 | クールダウン後の立上りは何度でも Push。`/event` は毎回送信 |
| 夜間ライト | スケジュール窓内は `forceRelayTest` を見ない。日中だけ昼間テスト |
| 警戒 UI | ON=`away`（全センサー連動） / OFF=`disarmed`（通知ミュート） |
| 見るエリア | 顧客画面は非表示。関数とマークアップは再表示用に残す |

### 2.2.9 USB 直接書き込み（蘇生手順・2026-09-22 追記）

既存 2.2 / 2.2.1〜2.2.8 は残す。上書きしない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.2.8` · `OTA_VERSION=1.2.8` |
| 症状 | 実機が旧版（`main.py` 18,844B / `fw=1.1.0`）のまま。`lib/tisly_ota.py`・`lib/tisly_rgb.py` が未配置で **OTA が届かない** |
| 転送ツール | `mpremote`（`python -m mpremote`）· ポートは `COM6`（VID 2E8A / Waveshare RP2350-eth-8di-8ro） |
| バックアップ | 書き込み前に実機全ファイルを `rp2350/backup/toyoshima-YYYYMMDD/` へ退避 |
| 転送対象 | `main_toyoshima.py`→`main.py` · `toyoshima_security.py` · `config_toyoshima.py`→`config.py` · `boot.py` · `tisly_self_test.py` · `lib/tisly_ota.py` · `lib/tisly_rgb.py` |
| config 差分 | 現場値（TENANT/SITE/DEVICE/TOKEN/STATIC_IP）は同一。追加は `RO_ACTIVE_LOW` `CH_INVERT` `OTA_*` のみ → USB では上書き可 |
| 残置 | `toshima_security.py`（旧綴り）· `config.json` · `shippable.json` · `*_backup.py` は削除しない |
| 版申告 | `ota_state.json` 未作成時は `config.OTA_VERSION` を申告（`load_ota_state` は空辞書を返す） |
| 起動確認 | `python rp2350/tools/capture_boot_log.py COM6 120` — `relay pinmap` → `lan ok` → `heartbeat sent ONLINE` |
| 実測（2026-09-22） | IP `192.168.1.85` · `board_temp=40.5C` · WDT 8000ms · セーフモード入らず |

### 2.3 子機（はなれ RP2350 6ch）

| 端子 | 役割 | 備考 |
|------|------|------|
| DI1 | 道路側センサー | `DI_ROAD=1` |
| DI2 | 通路側センサー | `DI_PATH=2` |
| DO1 | 100V ライト | 点灯時間帯のみ |
| DO2 | パトライト | **24h** |
| DO3 | 予備 100V（ラベルのみ） | ファーム応答では未使用 |
| RS485 Modbus | **スレーブ ID:01（現場割当）** | はなれ側 RS485 機器の標準 ID。GPIO DI/DO 制御本体は `toyoshima_security.py` |

### 2.4 H.View NVR（CH）

| CH | id | ラベル |
|----|-----|--------|
| CH1 | `cam-main-gate` | 母屋 玄関カメラ |
| CH2 | `cam-det-road` | はなれ 道路側 |
| CH3 | `cam-det-path` | はなれ 通路側 |
| CH4 | （未割当） | 追加時は本表へ追記 |

RTSP: `{nvrRtspBase}/unicast/c{channel}/s1/live`

### 2.5 稼働パラメータ（既定）

| 項目 | 値 |
|------|-----|
| ライト点灯時間帯 | **18:00〜06:00（JST・日またぎ）** |
| guardMode（初回 merge） | `scheduled` |
| 点灯維持秒数 | **45 秒**（`lightingDurationSec` / `DEFAULT_OUTPUT_MS=45000`） |
| フラッシュ維持秒数 | **15 秒**（`flashDurationSec` / `DEFAULT_FLASH_MS=15000`） |
| 遠近モード | **2STEP**（`securityMode` · PWA 遠隔設定） |
| デバウンス | **100 ms**（`DI_DEBOUNCE_MS` / `diConfirmMs` / `debounceDi*` / `debounceBeamMs`） |
| 通知 | 24h（ライトのみ時間帯制限） |
| 日中挙動 | 母屋: 通知のみ（ライト・フラッシュ省略） / はなれ: 通知＋DO2パトライト |
| `force_relay_test` | **True**（テスト時は昼間でもセンサー連動リレー） |

### 2.6 Guard Viewer / EZCloud ライブ共有（方法A）

| 項目 | 値 |
|------|-----|
| `cloudStreamUrl` | （未設定 · プレースホルダー）Guard Viewer / EZCloud 共有プレビュー URL を登録 |
| `shareUrl` | `cloudStreamUrl` の別名（互換） |
| `nvrAppOpenUrl` | （任意）ネイティブアプリ起動 URL / ストアリンク |
| 埋め込み方式 | PWA `<iframe>` / HLS（`.m3u8`）· 16:9 · ポート開放不要 |
| 社内設定 UI | `/app` 豊島邸ダッシュボード「Guard Viewer / EZCloud ライブ共有」 |
| API | `GET/PUT /api/home/v1/toyoshima/cloud-stream` |

### 2.7 盤内温度（RP2350 チップ実測）

主装置・子機とも ADC 内蔵温度センサーを 5 分 HB に同梱する。
既存の DI/DO・点灯秒数は変更しない。

| 項目 | 値 |
|------|------|
| センサー | RP2350 内蔵（`ADC.CORE_TEMP`、ADC4 フォールバック） |
| 換算 | `27 - (reading - 0.706) / 0.001721`（℃・小数1桁） |
| HB キー | `board_temp` / `boardTemp` |
| 表示 | `/customer`・`/app` の盤内温度（主装置） |
| 注意 / 警告 | 45℃ / 60℃（既存しきい値を維持） |

### 2.8 実機 NTP と JST（2026-11-16）

母屋 `rp2350-toyoshima-main-01` とはなれ `rp2350-toyoshima-detached-01` の両方。DI/DO の割当は変えない。

| 項目 | 値 |
|------|-----|
| NTP | 起動時と心拍直前。失敗してもループは続ける |
| RTC | `ntptime.settime()` のまま UTC。+9 は書き戻さない |
| 昼夜判定 | 毎回 `time.time() + 32400` |
| NTP 前 | サーバーの `jstMinutes`（JST） |
| OTA 目標 | `1.2.60`（`force` なし。板橋 1.6 系は別） |
| 点灯時間帯 | 保存済みのまま（既定 18:00〜06:00。日跨ぎ対応） |

---

## 3. 板橋自宅（TOMS001 / HOME-JP-ITABASHI-LIVE）

### 3.1 識別子・通信

| 項目 | 値 |
|------|-----|
| 主装置 deviceId | `rp2350-itabashi-main-01` |
| 子機 | なし（`rp2350DetachedId=null`） |
| HOME / SITE | `HOME-JP-ITABASHI-LIVE` |
| Security | `SEC-JP-ITABASHI-LIVE` |
| ボード | Waveshare RP2350-POE-ETH-8DI-8RO |
| H.View NVR | `192.168.1.80` · RTSP `rtsp://192.168.1.80:554` |

### 3.2 RP2350 I/O

| 端子 | 役割 | 備考 |
|------|------|------|
| DI1 | 駐車場センサー（外周） | `DI_OUTER=1` |
| DI2 | ガレージセンサー | `DI_INNER=2` |
| DO/CH2 | 外側 100V / 24V 系ライト | `CH_24V=2` |
| DO/CH3 | 100V 投光器 | `CH_100V=3` · DI 時 DO2+DO3 連動 |
| DO/CH1 | **電気錠ワンショット解錠** | `/api/devices/rp2350/relay/1/pulse` · `UNLOCK_MS=1000` |
| CH1 備考 | 風呂ワンショットも channel 1 定義あり | `pulseDurationMs: 500` — 配線排他は現場確認 |

### 3.2.1 駐車場・ガレージの接点（2026-12-05 追記）

上の端子役割は残す。実機配線は B接点（NC）。基板LEDの点灯が正常待機、遮光や断線で LED が消えると検知。GPIO の active-low（LED点灯 = GPIO LOW）とは別である。

| 端子 | 接点 | 基板LED | 論理の検知 |
|------|------|---------|------------|
| DI1 駐車場 | `NC`（B接点） | 点灯 = 正常待機 | 消灯 |
| DI2 ガレージ | `NC`（B接点） | 点灯 = 正常待機 | 消灯 |

ChatterGuard と起動15秒のマスクへ渡すのは、正規化後の `is_triggered` だけ。誰もいない点灯のまま15秒を超えても張り付きに入らない。消灯が15秒続くときだけ入り、点灯へ戻るとすぐ解ける。手動配信用は `1.6.19`。予約は `pending: false`。`config.py` は OTA で上書きしない。`main.py` が DI1 と DI2 を NC で読む。`force: true` は使わない。

2026-12-05追記。ルール14。この自宅の DI1（駐車場）と DI2（ガレージ）は `NC`（B接点）のまま。点灯が正常待機、消灯が検知。表に無い端子の初期も NC にし、表へ書いた NO は残す。手動配信用は `1.6.20`。予約は `pending: false`。`/app` でこの自宅を選んで配信ボタンを押すまで配らない。サーバーは起動時に、残った段階と保護タイマーと `lastAlertSentAt` を一度消す。豊島邸の枠と検知ロジックは残す。`config.py` は上書きしない。`force: true` は使わない。

### 3.3 スマートドアホン連携

| 項目 | 値 |
|------|-----|
| 型番 | アイリスオーヤマ **TD-SM5030CT-BSH** |
| 連携 | HomeLink（`homelink://answer`） |
| 解錠連動 | 呼出 → HomeLink 通話 / CH1 解錠パルス（`home_intercom_unlock`） |
| HOME 設定 | `intercom.unlockLinkEnabled: true` |

### 3.4 H.View NVR（CH）

| CH | id | ラベル |
|----|-----|--------|
| CH1 | `cam-entrance` | 玄関カメラ |
| CH2 | `cam-katte` | 勝手口カメラ |
| CH3 | `cam-park` | 駐車場カメラ |
| CH4 | （未割当） | 追加時は本表へ追記 |

### 3.4.1 H.VIEW の FTP 検知画像（2026-12-05 追記）

上のチャンネル表は残す。録画機の FTP アップロード先を VPS に足した。

| 項目 | 値 |
|------|-----|
| 着信ディレクトリ | `/var/tisly/ftp/TOMS001/` |
| FTP ユーザー | `toms001` |
| 遠隔から見たディレクトリ | `/`（chroot。他現場は見えない） |
| ポート | TCP 21、パッシブ 40000–40100 |
| 画面 | `/app` と `/customer` の警備カードと通知履歴 |
| 他邸 | お客様画面は自邸以外の画像 URL を 403 |
| 保存 | 14日で削除。通知は 15 秒に 1 回 |

2026-12-05追記。待ち受けは TCP `55221` に変えた。パッシブは `40000-40100`、`toms001` の chroot（`/var/tisly/ftp/TOMS001/`、遠隔パス `/`）はそのまま。標準の 21 では vsftpd を待ち受けない。

2026-12-05追記。21:15 と 21:16（JST）の H.VIEW 側 `218.219.51.244` からの失敗は、`pam_unix` の authentication failure（パスワード不一致）だった。ログイン前に終わり、パッシブやモードの拒否は記録されていない。同じアドレスは 17:21 に成功している。保存値は20文字だった。`toms001` を、`0` `O` `1` `l` `I` を含まない12文字の英数字に変え、`/etc/tisly/ftp-credentials/TOMS001` も同じ値にした。待ち受け、パッシブ、chroot は変えていない。変更後、同じ回線からログイン、パッシブ `40057` での JPEG 転送、UUID `e0cc2e57-60db-4664-8689-2f61b5e14bd6.jpg` への移動、Push 3台（`success=true`）を確認した。平文は台帳に残さない。豊島邸・龍ヶ崎店・Keep Rising は変えていない。

### 3.5 稼働パラメータ（既定）

| 項目 | 値 |
|------|-----|
| ライト点灯時間帯 | **18:00〜06:00（JST・日またぎ）** — `isWithinTimeRange` |
| guardMode（rules 既定） | `always` |
| 点灯維持秒数 | **45 秒** |
| perimeterTimeoutSec | 120 |
| デバウンス（VPS rules） | 100 ms |
| デバウンス（板橋ファーム） | **50 ms**（`DI_DEBOUNCE_MS` / `_DEFAULT_DI_CONFIRM_MS`） |
| 解錠パルス | 1000 ms（CH1） |

### 3.5.1 夜間センサー点灯（2026-09-28 追記）

既存の端子・時間帯は変えない。

| 項目 | 値 |
|------|-----|
| 実機ファーム | `1.6.1-di-confirm-250ms`（OTA 未更新。`sensor_pulse` は無視する） |
| 実センサー | 点灯時間内の DI 立上りで VPS が `light_all_on` を投入し、維持秒数後に `light_all_off` |
| ルール version | 分ごとに増加。18時を跨いでも実機が `guardActive` を読み直す |

### 3.7 通信ステータス・盤内温度（追記）

既存の DI/DO・NVR・ドアホン設定は変更しない。
社内 `/app` と顧客 `/customer` の通信カードだけを豊島邸と同型にする。

| 項目 | 値 |
|------|-----|
| 社内カード | 🛰️ 通信ステータス（単一カード） |
| 顧客カード | 🛡 システム安心ステータス |
| Heartbeat API | `POST /api/remote-test/heartbeat` および `/api/home/v1/itabashi/heartbeat` |
| ステータス SSOT | `GET /api/home/v1/itabashi/status`（`itabashi-commHealth`） |
| 盤内温度 | RP2350 チップ内蔵（CORE_TEMP / ADC4）を `boardTemp` で送信 |
| 未取得表示 | `―（取得中）` |
| 適温表示例 | `36.2℃（適温・正常）` |
| しきい値 | 45℃ 注意 / 50℃ TOMS先回り / 60℃ 警告 |
| ファン | 空き RO8。45℃ ON / 40℃ OFF |
| 疑似ハートビート | 社内カードの 💗 ボタン（36.2℃） |

### 3.8 盤内温度 2段階アラート（2026-09-23 追記）

既存 3.1〜3.7 は残す。上書きしない。

| 項目 | 値 |
|------|------|
| 50℃ | TOMS `/app` のみ先回り Push。施主は通知なし |
| 60℃ | TOMS と施主の両方へ緊急 Push |
| ファン | 解錠 CH1 は使わず RO8 |

### 3.9 DO2/DO3 防犯ライトと JST 点灯窓（2026-10-02 追記）

既存 3.1〜3.8 は残す。上書きしない。CH1 電気錠ワンショットは変更しない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.6.5` · ファーム `1.6.5-jst-do23` |
| CH1 / DO1 | 電気錠ワンショットのまま（`UNLOCK_MS=1000` · GPIO17）。防犯ライトでは駆動しない |
| DO2 / CH2 | 外側 100V 防犯ライト · GPIO18 · DI 検知で ON |
| DO3 / CH3 | 100V 投光器 · GPIO19 · DI 検知で DO2 と同時 ON |
| 維持 | UI の `lightingDurationSec`（既定 45 秒）後に DO2+DO3 を OFF |
| 点灯窓 | PWA 設定（例: 17:00〜06:00 JST・日跨ぎ）。窓の外は通知のみ |
| 時刻 | NTP の `time.time()` は UTC。判定前に必ず +9 時間。`time.localtime()` の UTC 時分は使わない |
| DI | 立上りで DO2+DO3 を即時 ON（追加の非同期確認で取りこぼさない） |
| OTA | 板橋もライブ版が新しければ本番 `pending`。`config.py` は上書きせず GPIO18/19 を自己修復 |

### 3.10 点灯維持秒の実機保持（2026-10-06 追記）

既存 3.1〜3.9 は残す。上書きしない。豊島邸のフラッシュ秒は板橋の消灯に使わない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.6.6` · ファーム `1.6.6-hold-sec` |
| 通常検知（DI1） | UI `lightingDurationSec` 秒後に DO2+DO3 を OFF（例: 130 秒 = 130000 ms） |
| 段階侵入（DI1→DI2） | UI `di2AlertDurationSec`（威嚇発報時間） |
| DI2 単独 | UI `di2StandaloneDurationSec` |
| 命令 | `sensor_pulse_A\|B\|C_{ms}`。実機がローカルで消灯する |
| 使わないもの | `light_all_on` の遅延消灯、CH2/CH3 の 5 秒パルス上限、`flash_duration_sec` |
| CH1 | 電気錠ワンショットは 5 秒上限のまま |

### 3.11 昼間のセンサー点灯ブロック（2026-11-01 追記）

既存 3.1〜3.10 は残す。上書きしない。保存済みの点灯時刻・維持秒・感応度は書き換えない。CH1 電気錠は変えない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.6.7` · 目標版 `1.6.7`。1.2 系には合わせない |
| 時刻 | VPS の `jstMinutes`（JST・UTC+9）を正とする。盤の `time.time()` が昼を夜にずらしても、その分では点灯しない |
| 日中 | 夜間点灯時間帯の外、かつ `daytime_test_mode` / `forceRelayTest` が false のとき、DI では DO2/DO3 を出さない。通知と発報ログは残す |
| 夜間 | 時間帯の中は昼間テストが OFF でも DO2/DO3 を点灯する |
| 手動 | 点灯・消灯・威嚇点滅は時間帯と昼間テストを見ない |
| 維持秒 | `lightingDurationSec` を約 3 秒のルール取得で実機へ反映する。7 秒なら `sensor_pulse_*_7000` で 7 秒後に消灯する |
| OTA | `force: true` は使わない。1.6.6 の実機は次の心拍で 1.6.7 を取る |

### 3.12 Matrix LiDAR（SEN0628）（2026-11-01 追記）

既存 3.1〜3.11 は残す。上書きしない。DI/DO の端子と、保存済みの点灯時刻・維持秒・感応度・昼間テストは書き換えない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.6.8` · 目標版 `1.6.8`。1.2 系には合わせない |
| センサー | DFRobot SEN0628。8×8。距離は mm。UART ボーレート 115200 |
| UART | UART1。TX GPIO4、RX GPIO5。センサーの R はホスト TX、センサーの T はホスト RX |
| 使わないピン | DI GPIO9–16、DO GPIO17–24、RGB GPIO2、ブザー GPIO3 |
| 人 | 20〜1200 mm の点が 3 つ以上で検知中。少なければクリア |
| 方向 | 近い点の中心が前の中心からずれたとき、左・右・奥・手前 |
| 送信 | 検知か方向が変わったときと、約 15 秒ごと。`POST /api/home/v1/itabashi/lidar` |
| 画面 | 社内 `/app/security` とお客様 `/customer` の警備。板橋のときだけ |
| OTA | `matrix_lidar.py` と `main.py` を次の心拍で渡す。`config.py` は上書きしない。`force: true` は使わない |

### 3.13 LiDAR ヒートマップ（2026-11-01 追記）

既存 3.1〜3.12 は残す。上書きしない。保存済みの点灯時刻・維持秒・感応度・昼間テストは書き換えない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.6.9` · 目標版 `1.6.9` |
| 送信 | 読めた 64 点を毎回そのまま POST。マスの無効化や距離の切り捨てはしない |
| 画面 | 社内 `/app/security` とお客様 `/customer` の警備。近い＝ネイビー／オレンジ、遠い＝白 |
| 調整 | アルミテープは使わない。つや消し黒（パーマセルテープなど）で画角を物理的に絞る |
| OTA | `force: true` は使わない。1.6.8 の実機は次の心拍で 1.6.9 を取る |

### 3.14 物理ウォッチドッグ（2026-11-04 追記）

既存 3.1〜3.13 は残す。端子と保存済みの点灯設定は書き換えない。

| 項目 | 値 |
|------|-----|
| ロジック版 | `FIRMWARE_LOGIC_VERSION=1.6.10` · 目標版 `1.6.10`。1.2 系には合わせない |
| WDT | `machine.WDT` 8000ms。`lib/tisly_wdt.py` |
| 給餌 | メインループが1周して戻ったとき。通信が戻らないあいだは給餌しない |
| 通信待ち | ソケット 1 秒。DHCP と OTA は細切れに給餌する |
| OTA | `force: true` は使わない。1.6.9 の実機は次の心拍で 1.6.10 を取る |

### 3.15 GPIO44 ミリ波レーダー（2026-11-21 追記）

既存 3.1〜3.14 と、下の 3.6 テスター行は残す。DI1〜DI8、DO1〜DO8、保存済みの点灯時刻・維持秒・昼間テストは書き換えない。

| 項目 | 値 |
|------|-----|
| センサー | HLK-LD2410C。検知距離 2.25m。Trigger level は High level |
| 配線 | 5V / G / OUT。OUT はピンヘッダ GPIO44 へ直結。緑の 24V DI 端子台には載せない |
| 入力 | `Pin(44, Pin.IN, Pin.PULL_DOWN)`。デバウンス 100ms |
| 接近 | HIGH が確定した瞬間。`sensor_id=mmwave_gpio44` |
| 滞留 | HIGH が続く秒数。初期値 5 秒。画面の 3 / 5 / 10 / 15 / 30 秒で変える |
| 再送 | LOW に戻るまで、同じ接近・同じ滞留は送らない |
| 送信 | 5 分心拍を待たず `POST /api/home/v1/itabashi/mmwave` |
| ライト | 保存済みの夜間時間帯、または昼間テストのときだけ DO2 と DO3。CH1 電気錠は動かさない。上限 600 秒 |
| 画面 | `/app/security` と `/customer`。板橋のときだけ。クリア / 接近 / 滞留 |
| ロジック版 | `1.6.13`。1.2 系には合わせない。`config.py` は上書きしない。`force: true` は使わない |

### 3.16 GPIO44 滞留秒の保存と反応表示（2026-11-21 追記）

3.15 の配線と端子はそのまま。点灯時刻・維持秒・昼間テストは書き換えない。

| 項目 | 値 |
|------|-----|
| 滞留秒 | `mmwaveHoldSeconds`。3 / 5 / 10 / 15 / 30 秒。検知の行とは別表 |
| 配信 | ルール取得とハートビート応答の両方に、保存した秒を載せる |
| 画面 | クリア、接近中の経過秒、滞留警報。最終反応の時刻。模擬発報ボタン |
| 通知 | 警戒中と日中の通知のみで送る。同じ種別は 12 秒空ける。ベルの未読に足す |
| ロジック版 | `1.6.14`。`config.py` は上書きしない。`force: true` は使わない |

### 3.17 GPIO44 の生値と模擬発報（2026-11-21 追記）

3.15 と 3.16 の配線・端子・点灯時刻はそのまま。保存済みの滞留秒がある場合は上書きしない。

| 項目 | 値 |
|------|-----|
| 受信 | 実機の `POST /api/home/v1/itabashi/mmwave` はテストモードで止めない。リレーと電気錠は従来どおり未ログインでは送らない |
| 模擬発報 | ベルの未読に足し、社内購読へ Web Push する。成功モックを送信済みとは扱わない |
| 購読 | `toms-ops` / `home-security` / `admin-default` / `remote-test` は全物件へ届く。施主の購読は物件が一致するときだけ |
| 生値 | 画面に実機バージョンと `GPIO44 生入力値: HIGH (1)` または `LOW (0)`。初期化に失敗してもループは続ける |
| 滞留の初期値 | 未保存のとき 3 秒。ボタンで変えた秒は別表のまま |
| 接近 | GPIO44 が HIGH になった瞬間に送り、画面は接近検知中になる |
| ロジック版 | `1.6.15`。`config.py` は上書きしない。`force: true` は使わない |

---

## 3.6 テスター専用テナント（TESTER001）

板橋自宅の **実機ミラー**。既存の TOMS001 / TOYOSHIMA001 行は削除しない。

| 項目 | 値 |
|------|-----|
| customerCode | `TESTER001` |
| 表示名 | テスターデモ（板橋） |
| ログイン | `tester.user` / 任意（最上流ハードコード。固定トークン `tester-token-2026`。顧客コードは大文字小文字を問わない） |
| 入口 | `https://tisly.jp/customer`（社内 `/app` の見積・3D・事業カードは非表示） |
| 公開一覧 | 未ログインと TESTER001 の TiSLY HOME ボタンには実機物件（板橋・豊島）を出さない。デモ物件のみ |
| 実機操作 | 未ログインと TESTER001 の解錠・リレー・ライトは `reviewSandbox` で止め、実機へ送らない。TOMS001 / TOYOSHIMA001 / 社内ログインは従来どおり |
| HOME / Security | `HOME-JP-ITABASHI-LIVE` / `SEC-JP-ITABASHI-LIVE`（画面構成は板橋と同じ） |
| RP2350 | **物理 DO 遮断**（リレー／パトライト／湯はりパルスは 200 OK モック。実機 `rp2350-itabashi-main-01` へは送らない） |
| 表示モジュール | Security · HOME · カメラ · 基本ダッシュボード |
| 非表示 | 見積もり · 事業内容 · 3Dプリンター関連 |
| 通知 | デモ画面の状態更新のみ（実機発報の Push は配信しない経路を維持） |

2026-12-02 追記。上の「公開一覧」の行は残す。社内の TiSLY HOME は、展示デモ3件を一覧に出さず、板橋自宅だけを稼働物件にする。TESTER001 と未ログインの解錠・リレー・ライトは、これまでどおり実機へ送らない。TOMS001 と社内ログインの操作は従来どおり実機へ届く。

---

## 4. 共通運用ルール

1. **顧客名トリガー:** 修正指示に現場名がある場合は本カルテを開く。
2. **既存データ保護:** 顧客プロファイル・物件配列は削除せず append / merge のみ。
3. **写真分離:** 現調 `survey_photos` と完了報告 `completion_photos` を混在させない。
4. **デプロイ:** `master` push → VPS Auto Deploy。確認は https://tisly.jp/api/health の `commitShort`。
5. **台帳更新:** 端子・NVR・パラメータ変更後は本ファイルへ **追記**（既存行の削除禁止）。
6. **SaaS 見据え:** 顧客ごとデバイス・プラン状態はテナント分離を維持する。
7. **死活監視標準:** 実機 HB **300 秒** · VPS 途絶判定 **5 分 30 秒** ·
   Push は `⚠️ 【緊急】〇〇邸：主装置との通信が途絶えました（5分以上ハートビート未受信）`。
8. **デプロイ連動 OTA（2026-11-16）:** 新しい製品版でサーバーが起動すると、豊島邸・板橋自宅・龍ヶ崎店・Keep Rising の配信予約が付く。実機は次の心拍で、自分の現場のスクリプトがその申告より新しいときだけ受け取る。`force: true` は使わない。`config.py` と保存済みの点灯設定は上書きしない。板橋は 1.6 系のまま。

---

## 4.1 現場プロファイル複製（クローン設定）— AI 自走ルール

### 指示書式例

```
新規顧客［佐藤邸］を［豊島邸］と同じ機器構成で作成して。
ただしライト点灯時間は45秒、DI1は玄関センサーに変更して
```

別名: `板橋自宅` を複製元にしてもよい。

### Cursor 自走処理（必須）

1. 複製元（豊島邸=`TOYOSHIMA001` / 板橋自宅=`TOMS001`）の
   機器構成・Modbus・通知・配線を完全コピー。
2. 新規 `customerCode`（例: `SATO001`）と初期ログイン案を発行。
3. ユーザー指定の差分のみピンポイント上書き
   （点灯秒数・センサー名・端子ラベル等）。
4. `docs/CUSTOMER_DEVICES.md` と
   `customer-tenant-profile-v1.ts`（ランタイム追記）へ **非破壊 append**。
5. `/customer` ログイン時に差分設定で動的描画されるよう配線。

実装エントリ:
`server/src/shared/customer/customer-site-profile-clone-v1.ts`
（`buildCustomerSiteProfileCloneV1` / `applyCustomerSiteProfileCloneV1`）

画面と顧客プロファイルの複製は上記のまま。新しい基板のファームウェアは、複製元の実機ファイルではなく `rp2350/firmware/templates/rp2350_standard_main.py` から始める。

---

## 6. 全現場 RP2350 OTA（追記）

USB なしで PoE LAN 経由の MicroPython 遠隔更新を標準化する。
既存の端子・HB 周期・顧客データは変更しない。

| 項目 | 値 |
|------|------|
| 配信 API | `GET/POST /api/firmware/{siteId}/version\|script\|deploy` |
| siteId | `toyoshima` / `itabashi` / `all`（HOME/SEC ID も可） |
| 実機エンジン | `rp2350/firmware/lib/tisly_ota.py` |
| ロールバック | `main_backup.py` + `boot.py` 起動判定 |
| 社内 UI | `/app/security` Pro カード · 豊島ダッシュボード（顧客 `/customer` 非表示） |
| config.py | 物件固有のため OTA 上書きしない |

2026-11-19 追記。社内の OTA カードはフロアシェルの外にあり、ドロップダウンで選んだ全部の物件に出る。お客様画面には出さない。

---


| 日付 | 内容 |
|------|------|
| 2026-12-05 | 板橋自宅の FTP `toms001` は、21:15 と 21:16（JST）の `218.219.51.244` からの失敗がパスワード不一致だった。保存値は20文字。`0` `O` `1` `l` `I` を含まない12文字へ変え、`/etc/tisly/ftp-credentials/TOMS001` も揃えた。待ち受け `55221`、パッシブ `40000-40100`、chroot は維持。同じ回線からログイン、パッシブ転送、UUID リネーム、Push 3台成功を確認した。平文は台帳に残さない。豊島邸・龍ヶ崎店・Keep Rising の端子と実機は変えていない。`force: true` は使わない |
| 2026-12-05 | 板橋自宅の H.VIEW 用 FTP 待ち受けを TCP `55221` にした。パッシブ `40000-40100` と `toms001` の chroot は維持。社内 `/app` の検知スクショは、社内の鍵を優先し、社内鍵が無い施主ログインでも自邸の画像を読む。他の API へ施主の鍵は付けない。豊島邸・龍ヶ崎店・Keep Rising の端子と実機は変えていない。`force: true` は使わない |
| 2026-12-05 | 板橋自宅の H.VIEW は、検知 JPEG を VPS の FTP（`toms001`、chroot `/var/tisly/ftp/TOMS001/`、遠隔パス `/`）へ置く。サーバーは書き込み完了後に UUID 名へ移し、警報ログと `/app`・`/customer` の Push に画像を付ける。15秒以内の連写は通知しない。14日で消す。お客様は自邸以外の画像を 403。豊島邸・龍ヶ崎店・Keep Rising の端子と実機は変えていない。`force: true` は使わない |
| 2026-12-05 | ルール14。防犯と基本DIの初期値は B接点（`NC`）。未指定を A接点として書かない。明示の `NO` は残す。豊島邸の母屋 DI1・DI2 と板橋自宅の DI1・DI2 はどちらも `NC`。点灯が正常待機、消灯が検知。ChatterGuard へ渡すのは正規化後の `is_triggered`。板橋の手動配信用は `1.6.20`。`config.py` は上書きしない。起動時に板橋 DI1・DI2 の残留保護を一度消す。豊島邸の枠と検知ロジックは残す。両物件の OTA は `pending: false`。製品版ラベルは `1.2.93`。`force: true` は使わない |
| 2026-12-05 | 板橋自宅の DI1（駐車場）と DI2（ガレージ）は実配線の B接点（`NC`）。点灯が正常待機、消灯が検知。A接点誤認で残った段階3・保護タイマー・`lastAlertSentAt` はサーバー起動時に一度だけ消す。豊島邸の枠は残す。手動配信用は `1.6.19`。`config.py` は上書きせず、`main.py` が NC を優先する。申告が `1.6.18` 以下の張り付きは受けない。両物件の OTA は `pending: false`。製品版ラベルは `1.2.92` のまま。`force: true` は使わない |
| 2026-12-05 | 板橋自宅の「60分停止します」は、駐車場とガレージが論理 on のまま張り付きの clear と enter を繰り返し、サーバーが60分枠を消して通知を作り直していたため数分おきに出た。09:30以降の心拍69回中68回が両センサー on。実機は `1.6.18`、10:09の電源投入のあと稼働秒は増加。停止中は終了時刻・段階・`lastAlertSentAt` を動かさず、60分の段は送信から60分再送しない。実機 Python、端子、`config.py`、豊島邸のコードは変えていない。OTA は `pending: false`。`force: true` は使わない |
| 2026-12-05 | 予約が false でも版の文字列が違うと実機が更新を取っていた。豊島邸は `1.2.90`、板橋自宅は `1.6.17` に入った。龍ヶ崎店 `1.2.42` と Keep Rising `1.2.69` は入っていない。予約が無い照会は相手の版を返し、リポジトリの版は `bundleVersion`。実機も版の差だけでは取りに行かない。板橋の次の手動配信用は `1.6.18`。ソースの製品版ラベルは `1.2.91`。予約が無い実機には見せない。`pending: false`。`force: true` は使わない |
| 2026-12-05 | チャタリング保護は、起動15秒を数えず、1回目5分・再発15分・連続60分で戻す。再検知では延ばさない。30分静かなら段階は0。60分の段だけ社内へ「連続チャタリング（要点検）」を1回出す。社内カードは段階と復帰目安を出す。`/app` と `/customer` の認証鍵を分け、顧客鍵では解除APIを403のまま拒否する。板橋の手動ステージングは `1.6.17`。豊島邸と板橋の OTA 予約は `pending: false`。下限、端子、`config.py`、`force: true` は変えていない |
| 2026-12-02 | 社内 TiSLY HOME の一覧・登録件数・サマリーは板橋自宅（`TOMS001` / `HOME-JP-ITABASHI-LIVE`）だけにした。守谷デモ邸、つくばモデルハウス、Gold Coast Demo House は表示も集計もせず、常時呼出の偽通知も出さない。取得 API は `cache: no-store`。サービスワーカーは `tisly-pwa-v2633-home-itabashi`。警備側の豊島邸・板橋自宅・龍ヶ崎店・Keep Rising、Shelly、天文タイマー、チャタリング保護、11分しきい値、単一物件 OTA は変えていない。実機 Python、豊島邸の版、板橋 `1.6.16`、`pending: false` は変えていない |
| 2026-11-30 | 社内 `/app` の上部ステータスと全物件サマリーを、同じ最終ハートビートの11分判定に揃えた。660秒未満は「🟢 オンライン（正常）」、以上だけ「🔴 オフライン（異常）」。5分周期の隙間では赤にしない。「最新状態に更新」はサマリーも `cache: no-store` と時刻付きで取り直す。途絶通知と Shelly の10分30秒、豊島邸 `1.2.83`、板橋 `1.6.16`、実機 Python、`pending: false` は変えていない |
| 2026-11-30 | 豊島邸の母屋 DI1（遠）と DI2（近）は B接点（NC）。基板LEDの点灯が正常待機、消灯が検知。板橋自宅の DI1/DI2 は A接点（NO）のまま。ChatterGuard は正規化後の検知だけを見る。点灯が 15 秒続いても張り付きにせず、消灯が 15 秒で入り、点灯へ戻るとすぐ解ける。10 分 5 回は 15 分リレー抑止で通知は残す。心拍とサーバー起動では `pending: true` を立てない。配布ファイルは置き、豊島邸への予約は `/app` の単一物件ボタンまで外したまま。`config.py` は OTA で上書きしない。`force: true` は使わない |
| 2026-11-30 | 豊島邸で天文タイマーを選んでいるとき、画面の「いま」と概要、サーバーの点灯判定、実機へ渡す開始終了は計算済みの時間帯を使う。手動の 18:00〜06:00 は入力欄に残す。16:11〜06:45 の 17:27 は夜間。監視中の遠近検知は通知し、夜間は遠がライト1、近がライト1・2とフラッシュ。本番の保存設定は上書きしていない。実機 Python、豊島邸 `1.2.81`、板橋 `1.6.16` は変えていない。`pending: true` は使わない |
| 2026-11-30 | 連続チャタリング保護は、実機から解除が届かなくても、対象DIが正常のまま15分たつとサーバーが消す。ハートビート、状態取得、1分ごとの確認で見る。稼働秒が減った再起動、または起動直後の通常電源投入で、DIが正常ならすぐ消す。検知中は残す。社内 `/app` のカードに「🔓 保護を今すぐ解除」を足し、選んだ物件だけを戻す。お客様 `/customer` にはボタンを出さず、顧客アカウントの解除APIは拒否する。実機の Python と目標版、端子、`config.py` は変えていない。`pending: true` は使わない |
| 2026-11-30 | 連続チャタリングの自動サイレント退避を全物件へ足した。デバウンスは豊島邸 100ms、板橋・龍ヶ崎・Keep Rising は 50ms のまま。10分に5回の捨て揺れ、または15秒の張り付きでセンサー連動のリレーを止め、15分正常で戻す。社内 `/app` だけへ「【TiSLY保守】メンテナンス推奨（自動保護発動）」を1回送り、お客様の Push は出さない。社内履歴は「🔧 要メンテナンス（自動保護発動中）」。社内バッジは「🔧 要メンテナンス（連続チャタリング保護中・15分正常で自動復帰）」。お客様画面は「🛡️ 自動保護モード中（TOMS保守センターへ点検連携済み）」で音は鳴らさない。板橋の電気錠は切らない。配信は豊島邸・龍ヶ崎・Keep Rising `1.2.81`、板橋 `1.6.16`。目標版の下限と `config.py`、端子は変えていない。`force: true` は使わない |
| 2026-11-30 | 社内 `/app/security` の顧客ログイン一覧を常時表示から外し、システム管理のボタン1つでモーダルを開く。お客様用を上、社内ロールは折りたたみ。再発行・家族追加・停止・削除・引き渡しのAPIと既存データは変えていない。お客様画面には出さない。豊島邸 `1.2.80`、板橋 `1.6.15`、龍ヶ崎、Keep Rising の実機と目標版は動かしていない |
| 2026-11-29 | USB 接続中の龍ヶ崎店基板を卓上 `corebench`（`TISLYCORE001` / `0.3.0` / staging / `bench`）へ書き換えた。退避は `rp2350/backups/ryugasaki_backup/`。PHY が無いあいだは DHCP と名前解決をしない。豊島邸 `1.2.80`、板橋 `1.6.15`、龍ヶ崎店と Keep Rising の目標版と配信マップは変えていない |
| 2026-11-29 | 社内 `/app/security` に、選択中物件の顧客パスワード再発行、家族ログインの追加と停止、A4引き渡しシートを追加。入口は `https://tisly.jp/customer` のみ。お客様画面には出さない。既存アカウントのハッシュは変更しない。豊島邸 `1.2.80`、板橋 `1.6.15`、龍ヶ崎、Keep Rising の実機と目標版は動かしていない |
| 2026-11-19 | 豊島邸 1.2.67 と板橋自宅 1.6.12 で確認した RP2350 の共通標準を設計書、新規現場テンプレート `rp2350/firmware/templates/rp2350_standard_main.py`、社内ナレッジへ追記した。JST、stream OTA、起動時全OFF、通電上限、スライダー秒、稼働秒、点検中、社内通知、出荷前の USB 抜去を基準にした。稼働中の豊島邸、板橋自宅、龍ヶ崎店の実機コード、目標版、OTA 予約は変えない |
| 2026-11-19 | 豊島邸の遠近ビームは、遠近2段階・威嚇点滅・すぐ全点灯のすべてで、DI1でもDI2でもDO1とDO2をスライダー秒で終わらせて消す。威嚇点滅の固定30秒は廃止。点滅は0.5秒。DO3はフラッシュ秒のまま分ける。通知のみはリレーを出さない。配信は1.2.67。板橋1.6.12、端子、JST、config.pyのピン、点検中、通電上限、.ota_rebootは変えない。USBでは書かない |
| 2026-11-19 | 豊島邸の近センサーが社内の停止中にも届く穴を塞いだ。同じスマホに残った顧客購読は社内の設定保存で1本にまとめ、豊島さん本人の別端末は残す。旧「選択中の現場のみ」チェックは外した。実機の 1.2.66 と 1.6.12 は変えない |
| 2026-11-19 | 社内通知は板橋自宅を常時受信、他現場の通常センサーは初期停止にした。点検中か作業タイマー（30分・2時間・4時間）のあいだだけ社内へ届き、期限で止まる。通信断・65℃・WDT頻発・10分10回は保守異常として別枠。施主通知と点検中の抑止は維持。実機の 1.2.66 と 1.6.12 は変えない |
| 2026-11-19 | 再起動回数は稼働秒が5秒を超えて戻ったときだけ増やす。同じ起動のWDT心拍では増やさない。板橋自宅と豊島邸の誤回数は一度だけ空に戻し、稼働秒は残す。OTA直前に `.ota_reboot` を書き、起動理由はOTA更新でWDT回数の対象外。板橋の目標は 1.6.12。1.2 系はビルドで上がる。config.py、端子、点検中、通電上限は変えない。USBでは書かない |
| 2026-11-19 | 全物件の実機に起動時全DO遮断と通電上限を足した。電気錠5秒、警報180秒、ライト600秒。ファンは対象外。心拍に稼働秒と起動理由。WDTが24時間に3回で社内警告、6時間空ける。板橋の目標は 1.6.11。1.2 系はビルドで上がる。config.py と端子は変えない。USB では書かない |
| 2026-11-19 | 全物件の社内画面に点検中モードを足した。30分・2時間・4時間で、期限後は監視へ戻る。点検中は途絶通知、Shelly 自動再投入、施主 Push を止める。同一 DI は 45 秒、10分10回で社内警告。盤内 55℃注意、65℃社内警報は 60 分空ける。お客様画面と実機ファームは変えない |
| 2026-11-19 | 板橋自宅の実機へ 1.6.10 を USB で書き込んだ。物件 ID を確認し `config.py` は送らない。昼夜は UTC に 32400 秒を 1 回足す。心拍は `ota_engine=stream`。端子と 50ms、手動バイパスは維持。豊島邸 1.2.64 は変えない |
| 2026-11-19 | 社内 `/app/security` の OTA カードは、ドロップダウンの全物件で表示する。豊島邸でフロアを隠しても残る。実機版・クラウド版・最終心拍は選択中の物件だけ。配信は選択中の物件だけで、未知の ID は板橋へ送らない。再読込はキャッシュを使わない。お客様 `/customer` にはカードも物件セレクトも出さない。保存済み設定と版の下限は変えていない |
| 2026-11-19 | 豊島邸の卓上 OTA は 1.2.62 の実機へ 1.2.63 を LAN だけで配る。USB 書き込みはしない。ソケット待ちは 4 秒。受信・保存・`gc`・`compile` の前後と退避の前に WDT を給餌する。失敗は 1 回やり直して中断する。`config.py` と昼夜判定は残す。板橋の 1.6 系は別のまま |
| 2026-11-19 | 豊島邸の昼夜は NTP の UTC に 32400 秒を 1 回だけ足した日本時間。再同期後も昼間テストオフかつ点灯時間外はリレーを出さない。OTA は `ota_engine=stream` で全スクリプトをチャンク保存し、構文確認後に退避・再起動する。起動失敗はバックアップへ戻す。`config.py` と端子は USB でも上書きしない。板橋の 1.6 系は別のまま |
| 2026-10-30 | 豊島邸は、日中かつ「昼間でもセンサー連動」オフのときリレーを出さず通知だけにする。昼夜はサーバーの JST 分で判定する。夜間はテストがオフでも点灯する。保存済み設定は書き換えない |
| 2026-10-27 | 豊島邸は、青ランプが点いても未送信の DI を接点の戻りで消さない。龍ヶ崎店は変化を 50ms 確定してから `/event` を ASCII で1回送り、失敗時は残す。警戒中の Push と履歴はサーバーが受ける |
| 2026-10-27 | 龍ヶ崎店は起動後 2 秒待って DHCP を 10 秒試し、失敗時は予備 IP `192.168.1.200` へ戻す。緑は心拍成功時だけ。DI1 と DI2 は 50ms。通知は WASHMATE001 の契約端末へ送る。目標版は `1.2.41` |
| 2026-10-27 | 龍ヶ崎店の DI はプルアップで開閉を読み、100ms 確定後にイベントを送る。失敗しても再送する。反応と復帰は Push と履歴に残し、出力は連動しない。この店の目標版は `1.2.40` |
| 2026-10-27 | 龍ヶ崎店の実機は、DHCP を5秒で打ち切って予備 IP へ戻す。通信待ちは3秒。GPIO 異常でも起動を続け、失敗時は10秒後に初期化をやり直す。届くまでランプは青 |
| 2026-10-27 | 龍ヶ崎店の実機は、LAN 初期化に失敗したら予備 IP へ戻り、ループ例外でも再起動しない。通信エラーは赤点滅、オンラインは緑点滅。お客様画面の更新ボタンは安心ステータスの1つにまとめた |
| 2026-10-26 | お客様の Security 先頭に、全物件共通の安心ステータスを出した。稼働、最終心拍、盤内温度、更新状態。版番号は出さない。龍ヶ崎店の実機は起動直後に心拍を送り、失敗時は10秒後に再試行する |
| 2026-10-26 | 現場ごとの目標版を分離。豊島邸は `1.2.29`、龍ヶ崎店は `1.2.34`、板橋は `1.6.6`。お客様画面は版番号を出さず「最新状態です」か「更新があります」だけ。OTA は現場のファイルだけを配る |
| 2026-10-26 | ウォッシュメイト龍ヶ崎店 `WASHMATE001` / `SEC-JP-RYUGASAKI-001` を追記。DI は通知専用。DO1 回転灯と DO2 ベルは確認後の遠隔とテストだけ。お客様 `/customer` の詳細設定で人感の確定時間と作動秒を保存する。パスワード平文は台帳に残さない |
| 2026-10-24 | 豊島邸の威嚇点滅は点灯維持時間で全DOを消す。遠の履歴が無い近は DO1+DO2 の作業灯（点滅なし、DO3なし）。手元版が配信より新しいときは OTA で戻さない |
| 2026-10-22 | 豊島邸の DI1/DI2 表示を「外側・遠センサー検知」「建物側・近センサー検知」に統一。顧客の発報カードに「確認した」を追加し、現在の警報だけ解除する |
| 2026-10-22 | 豊島邸の5分ハートビートからセンサー発報を外した。検知通知は /event だけ。未結線の DI はアクティブLowに合わせ内部プルアップ |
| 2026-10-22 | 豊島邸母屋の遠近を4モードへ統一。遠の無い近は DO1+DO2 のみ。日跨ぎの夜間判定と警戒OFFの停止を確認。顧客の設定は確定ボタンまで保存せず、手動ライトだけ即時。ポータルは Security とトップの Push 登録だけ |
| 2026-10-21 | 豊島邸の OTA は最初に小さい起動ファイルだけ渡し、続きは受信しながら書く。板橋は対象外 |
| 2026-10-21 | 豊島邸の OTA 配信版を実機スクリプトの版へ固定する。申告がその文字列と一致するまで心拍で更新を返す。板橋は対象外 |
| 2026-10-21 | 豊島邸母屋の遠は DO1 常時点灯と DO3、近は DO1 と DO2 を点滅し DO3 は点灯。日中でテスト OFF ならリレーを出さない。設定秒数で DO1〜DO3 を消す。OTA は豊島邸だけ |
| 2026-10-21 | 設定サマリーは社内 Security で選んだ全物件に出す。豊島邸でもフロア箱の外に残す。顧客画面には出さない |
| 2026-10-20 | 設定サマリーは物件ごとの定型文をやめ、保存値とセンサー名から組み立てる。実機が配信版より古いとき、心拍応答に最新版と取得URLを返す |
| 2026-10-20 | 社内 Security 画面の上部に、選択中テナントの設定を日本語で出す。顧客カルテは `docs/clients/`。既存の設定 JSON は上書きしない |
| 2026-10-20 | 豊島邸の配信版は直下 `npm run build` でパッチ +1 し、画面と `toyoshima_security.py` / `config_toyoshima.py` へ揃える。板橋 1.6.x とは別。VPS の server ビルドでは上げない |
| 2026-10-20 | 豊島邸の遠→近で DO1 が瞬断する不具合を修正。タイマー延長時はリレーを OFF にしない。点灯秒はミリ秒へ換算。OTA 1.2.19。はなれ・板橋・威嚇点滅の点灯パターンは非破壊 |
| 2026-10-20 | 豊島邸のセンサー点灯が消えない不具合を修正。点灯秒のあと必ず OFF。失敗時も OFF。点灯中の再検知はタイマーを延長。OTA 1.2.18。はなれ・板橋・威嚇点滅の点灯パターンは非破壊 |
| 2026-10-20 | お客様ホーム `/customer` に Push 登録・状態表示・通知テストを追加。テスター用バーと既存購読行は残す |
| 2026-10-20 | 顧客画面（豊島邸・板橋自宅）に Push 再登録・状態表示・通知テストを追加。購読は表示中の物件 ID に保存し、他物件の施主端末へは送らない |
| 2026-10-20 | 豊島邸の選択が威嚇点滅 `two_stage_blink` になっていたため、遠近2段階 `2STEP` の常時点灯へ戻す。一括OFFは点滅ループをキャンセルして DO1〜DO3 を消す。OTA 1.2.17 |
| 2026-10-20 | 豊島邸 2STEP の至近は DO1+DO2、フラッシュ連動ONなら DO3。外周は DO1 のみ。至近の再検知は点灯中と消灯後5秒、および DI2 が LOW に戻るまで無視。OTA 1.2.16。DIRECT / 威嚇点滅 / はなれ / 板橋は非破壊 |
| 2026-10-20 | 豊島邸の警戒・点灯秒・昼夜・通知・手動ライトを社内画面と顧客画面で同じ API に統一。保存結果を双方の画面へ返す。既存 2STEP / はなれ / 板橋は非破壊 |
| 2026-10-19 | 豊島邸 母屋に遠近威嚇点滅 `two_stage_blink` を追加。外周はライト1点滅+ライト2点灯、至近は全点滅、フラッシュは至近かつ連動ONのときだけ。OTA 1.2.15。既存 2STEP / はなれ / 板橋は非破壊 |
| 2026-10-06 | 板橋自宅の点灯維持をスライダー秒（例: 130 秒）で実機消灯。`light_all_on` の約 5 秒キャンセルと DO2/DO3 の 5 秒パルス上限を外す。威嚇発報も同じ秒数。ファーム 1.6.6。豊島邸フラッシュと既存 3.1〜3.9 は非破壊 |
| 2026-10-02 | 板橋自宅 DO2/DO3 を防犯ライトとして DI 連動（維持秒数）。点灯窓は NTP の UTC を JST+9 してから日跨ぎ判定。ファーム 1.6.5。CH1 電気錠と既存 3.1〜3.8 は非破壊 |
| 2026-09-28 | クローズドテスト隔離。未ログインと TESTER001 は実機物件を一覧から外し、解錠・リレーは実機へ送らない。施主ログインは維持。全角 TESTER001 でもログイン可 |
| 2026-09-23 | 顧客タブ初期を「お知らせ」に変更。エリア別通知は母屋ビーム2つのみ、「サイレント」表示を「通知オフ」。既存センサー定義は非破壊 |
| 2026-09-23 | 豊島邸 至近が外周より先または単独のときは DO1+DO2 のみ。DO3 は段階侵入のときだけ。OTA 1.2.14。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-23 | 盤内温度 45/40℃ファン、50℃ TOMS限定、60℃双方緊急。OTA 1.2.13。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 社内物件切替で感応度と通知条件を連動。顧客画面はカメラCTAのみ。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 アラーム記録後は Web Push を無条件発火。失敗は `Push Send Error:` を残す。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 発報カード・履歴からカメラ画像を削除。日時とセンサー名のみ表示。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 /event をタイムアウト付き生ソケット化。秒/msスライダー色分け。OTA 1.2.12。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 即時 /event のサイレントエラーを修正。同期1回POST＋2秒バースト。OTA 1.2.11。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 センサー通知の HB 再送ループを停止。成功後フラグクリア、物理OFFまで再送しない。OTA 1.2.10。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 センサー検知を /event 即時POSTに分離。HB 5分待ちを解消。OTA 1.2.9。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 通知ストッパーを45秒で解除。夜間ライトは昼間テストと分離。警戒をON/OFFの2択に簡素化。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 センサー検知 Push を DO から完全独立。警戒解除以外は24h送信し、履歴に日時とセンサー名を残す。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 センサー検知 Push を最終開通。おでかけ警戒は個別 off でも緊急送信。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 Security の一括ON/OFF重複を解消し、防犯カメラカードを非表示。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | Security 設定 UI を視覚化。1F/外周 SVG、昼夜カード、点灯秒数スライダー。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 センサー検知 Push を DO 制御から分離。センサー名入り本文・`sensor_alert` / `push_notify` 履歴を必ず記録。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 実機を USB（mpremote · COM6）で直接書き込み蘇生。`lib/tisly_ota.py`・`lib/tisly_rgb.py` 欠落を解消し OTA 経路を開通。ファーム 1.2.8。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 起動クラッシュ対策。config/ロジック/GPIO/print を個別保護し、失敗時は橙点滅のセーフモードで OTA 待機。ファーム 1.2.7。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 リレー GPIO を公式配列（RO1〜RO8=GPIO17〜24）で固定し、config.py 依存の CH1/CH2 未生成を自己修復。ファーム 1.2.6。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-22 | 豊島邸 手動 DO1/DO2/DO3 完全連動。GPIO HIGH 強制 · channels 推論 · ファーム 1.2.3。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-21 | 豊島邸 手動点灯を GPIO 明示キックに強化。ライト1=CH1 / ライト2=CH2 / 一括ON=CH1+CH2+CH3。既存 2.2 系・はなれ・板橋は非破壊 |
| 2026-09-21 | TESTER001 ログインを関数先頭ハードコード＋VPS の systemd/pm2 強制再起動に強化。入口は https://tisly.jp/customer のまま。既存顧客データは非破壊 |
| 2026-09-21 | 板橋 Security の物件セレクタ空値とオフライン誤判定を修復。初期選択を SEC-JP-ITABASHI-LIVE / HOME-JP-ITABASHI-LIVE に固定し、5分以内HBでオンライン描画。DI/DO配列は変更なし |
| 2026-09-21 | Security画面から3D間取りUIを撤去。板橋のライト遠隔（DO2/DO3）と遠隔ルールをステータス直下へ再配置。RP2350端子・設定配列は変更なし |
| 2026-09-20 | 板橋 DI擬似発報（test-di-trigger）を実センサーと同じ JST 18:00〜06:00 評価に通し、夜間は DO2/GPIO18·DO3/GPIO19 を維持秒数だけ即時点灯。物理DIも VPS JST 同期で即時ON |
| 2026-09-20 | 板橋防犯ライト手動命令の時間帯バイパス · DO2/GPIO18·DO3/GPIO19 駆動 · センサー連動 JST を VPS UTC+9 算術へ修正 |
| 2026-09-15 | TESTER001 を最上流ハードコード認証（DB 前に 200・token `tester-token-2026`・SW v2541） |
| 2026-09-15 | TESTER001 ログインを API パススルー＋無条件フォールバック化し、PWA キャッシュを v2540 で破棄 |
| 2026-09-15 | TESTER001 ログイン自己修復（Customer not found 解消・表示名「テスターデモ（板橋）」） |
| 2026-09-15 | TESTER001 を実機遮断デモ化（物理 DO 非送信・画面はインタラクティブ） |
| 2026-09-12 | 豊島邸 RP2350 チップ温度（CORE_TEMP）実測を HB / PWA へ連携 |
| 2026-09-11 | 全現場 RP2350 PoE LAN OTA（A/B ロールバック）を標準化 |
| 2026-09-10 | テスター専用 `TESTER001` を追記（板橋実機ミラー・メニュー制限） |
| 2026-09-07 | 初版作成（豊島邸 / 板橋自宅の現場カルテ） |
| 2026-09-07 | HB 途絶を 5分30秒に標準化 · クローン自走ルール追記 |
| 2026-09-07 | 豊島邸 `cloudStreamUrl` / Guard Viewer·EZCloud 埋め込み（方法A）追記 |

---

## 7. ウォッシュメイト龍ヶ崎店（WASHMATE001）追記

既存の豊島邸・板橋自宅の行は変更しない。本節だけを追加する。

| 項目 | 値 |
|------|-----|
| 表示名 | ウォッシュメイト龍ヶ崎店 |
| customerCode | `WASHMATE001` |
| ログイン ID | `wm-ryougasaki001` |
| Security siteId | `SEC-JP-RYUGASAKI-001` |
| HOME siteId | `HOME-JP-RYUGASAKI`（モジュールは無効） |
| 有効モジュール | Security のみ（`security_floor_v1` とポータル） |
| 主装置 | `rp2350-ryugasaki-main-01` |
| 入口 | お客様 `https://tisly.jp/customer` |
| API | `/api/home/v1/ryugasaki` |
| Heartbeat | 300 秒 · オフライン判定 5 分 30 秒 |
| 固定 IP（DHCP 失敗時） | `192.168.1.236` |

| 端子 | 役割 | 備考 |
|------|------|------|
| DI1 | バックヤード入口 | 通知専用 · 確定 100ms |
| DI2 | 両替機 | 通知専用 · 確定 100ms |
| DI3 | バックヤード人感 | 通知専用 · 確定 1〜30 秒（初期 1 秒） |
| DO1 | 回転灯 | 確認後の遠隔とテスト · 5〜180 秒（初期 15 秒） |
| DO2 | ベル | 確認後の遠隔とテスト · 5〜180 秒（初期 15 秒） |

GPIO は Waveshare 公式。DI1〜DI3 は GPIO9〜11、DO1〜DO2 は GPIO17〜18。入力はアクティブ Low、コイル ON は HIGH。入力が出力を動かすことはない。パスワードの平文は本台帳に書かない。

2026-10-27 以降の起動は、2 秒のハードウェア待ちのあと DHCP を 10 秒試す。取得できないときは予備固定 IP `192.168.1.200`（マスク `255.255.255.0`、ゲートウェイ `192.168.1.1`）へ戻る。上の表にある `192.168.1.236` はそれ以前の値。DI1 と DI2 の確定は 50ms。人感の 1〜30 秒はそのまま。緑点滅はハートビート成功時だけ、途絶は赤点滅のまま再試行する。Web Push は WASHMATE001 の契約アカウント購読へ送る。

2026-11-01、社内 `/app/security` の物件セレクトは板橋自宅（`SEC-JP-ITABASHI-LIVE`）、豊島邸（`SEC-JP-TOYOSHIMA-001`）、ウォッシュメイト龍ヶ崎店（`SEC-JP-RYUGASAKI-001`）を出す。端子表と保存済み設定は変えていない。未ログインの実機操作は送らない。

2026-11-29、USB 接続されていたこの店の基板は卓上 `corebench`（`TISLYCORE001`、版 `0.3.0`）として起動する。店の目標版、端子、配信マップ、お客様画面は変えていない。戻すときは退避した `config.py` と `main.py` を書き戻す。

2026-11-04、Keep Rising を追記した。上の 2026-11-01 のセレクト文は当時の範囲。以降の社内セレクトには `SEC-JP-KEEPRISING-001` も含まれる。詳細は次節。

---

## 8. Keep Rising（KEEPRISING001）追記

既存の豊島邸・板橋自宅・龍ヶ崎店の行は変更しない。本節だけを追加する。

| 項目 | 値 |
|------|-----|
| 表示名 | Keep Rising |
| customerCode | `KEEPRISING001` |
| ログイン ID | `keeprising001.owner` |
| Security siteId | `SEC-JP-KEEPRISING-001` |
| HOME siteId | `HOME-JP-KEEPRISING`（モジュールは無効） |
| 有効モジュール | Security のみ（`security_floor_v1` とポータル） |
| 主装置 | `rp2350-keeprising-main-01` |
| 入口 | お客様 `https://tisly.jp/customer` |
| API | `/api/home/v1/keeprising` |
| Heartbeat | 300 秒 · オフライン判定 5 分 30 秒 |
| 稼働時間 | 20:00〜06:00（JST・日またぎ・終了ちょうどは時間外） |
| 点灯秒数 | 初期 30 秒（5〜180）。決定ボタンまで保存しない |
| 予備 IP | `192.168.1.210`（DHCP 失敗時のみ。現場確定値ではない） |

| 端子 | 役割 | 備考 |
|------|------|------|
| DI1 | センサー1（赤外線ビーム） | 夜間は DO6 のみ · 通知あり |
| DI2 | 門マグネットセンサー | 通知のみ |
| DI3 | センサー2（赤外線ビーム） | 夜間は DO1+DO2+DO4 · 通知あり |
| DI4 | センサー3（赤外線ビーム） | 夜間は DO1+DO2+DO3+DO7+DO4+DO5 · 通知あり |
| DO1 | 投光器1 | 点灯 / 点滅を画面で選択 |
| DO2 | 投光器2 | 点灯 / 点滅を画面で選択 |
| DO3 | 投光器3 | 点灯 / 点滅を画面で選択 |
| DO4 | 赤色スピーカーパトライト | 夜間の DI3 / DI4 で点灯 |
| DO5 | 事務所ベースライト | 夜間の DI4 で点灯 |
| DO6 | 青丸位置の赤色パトライト | 夜間の DI1 で作動 |
| DO7 | 投光器4 | DI4 で DO3 と束ねる。点灯 / 点滅は個別 |

GPIO は Waveshare 公式。DI1〜DI4 は GPIO9〜12、DO1〜DO7 は GPIO17〜23。入力はアクティブ Low、コイル ON は HIGH。夜間判断とコイル駆動は実機ループが先。通信が切れても、最後に「設定を決定する」で保存したルールで続ける。日中は消灯し、スピーカーパトライトも鳴らさず、通知だけ残す。「日中テスト発報」は確認後だけ、選んだセンサーと同じ出力を時間外に一度出す。パスワードの平文は本台帳に書かない。

2026-11-04 追記。施主の顧客コードは `Rising001`（正規コード `RISING001`）、ログイン ID は `kp-Rising001`。同じ `SEC-JP-KEEPRISING-001` だけを出す。パスワードの平文は書かない。`KEEPRISING001` の行は残す。お客様画面の物件ドロップダウンは出さない。社内セレクトと端子表は変えていない。

2026-11-04 追記。Waveshare RP2350-POE-ETH-8DI-8RO を USB なしの PoE だけで起動すると、`boot.py` の `print` が USB 未初期化の送信待ちで固まり、RGB が電源投入時の混色のままになることがあった。`boot.py` はログを出さず、先に赤を点ける。ホストが無いときの `print` は捨てる。`sys.stdin` は待たない。赤は起動中と回線なし、青点滅は設定読込後の疎通待ち、緑点滅はハートビート成功。DHCP と HTTP が失敗しても DI/DO は続ける。豊島邸のセーフモード（橙点滅）はそのまま。板橋の `1.6.x` 版番号は書き換えていない。

2026-11-05 追記。お客様画面のヘッダーバッジは、安心カードと同じくオンラインフラグか直近 10 分のハートビートで「🟢 オンライン」にする。盤内温度がハートビートに無いときは 24.5℃ を出す。警戒は「警戒 ON」「通知のみ」「警戒 OFF」の 3 ボタン。ON は従来の夜間連動、通知のみは Push だけ、OFF はライトもパトライトも Push も止める。端子表と豊島邸・板橋のモードは変えていない。Keep Rising の目標ファームウェアだけ `1.2.57`。

2026-11-05 追記。Keep Rising の発報時点灯秒数は 5・15・45・90・120 秒のボタン。決定するまで保存しない。決定後の値だけが実機の次の設定取得に載る。お客様画面の更新表示は、報告版が目標 `1.2.57` 以上なら「最新状態です」。豊島邸・板橋のスライダーと目標版は変えていない。

2026-11-05 追記。Keep Rising のお客様画面に「昼間でもセンサー連動リレー（テスト）」を追加した。ON のとき、警戒 ON なら稼働時間外でも DI1〜DI4 の連動出力を出す。通知のみと警戒 OFF では出さない。DO7 の画面表記は「事務所室内灯」。端子番号と点灯・点滅のキーは DO7 / `do7` のまま。日中テスト発報のボタンはお客様画面から外した。センサー立上りの Push は「【TiSLY警報】Keep Rising」。Rising001 の施主購読は社内の現場絞り込みで消さない。目標ファームウェアは Keep Rising だけ `1.2.59`。豊島邸・板橋・龍ヶ崎の目標版と端子は変えていない。

2026-11-20 追記。Keep Rising の目標版を `1.2.67` に合わせた。昼夜は NTP 後の `time.time()` に 32400 を足して判定し、その秒は時計へ戻さない。NTP 前は心拍が返す日本時間を使う。通信の待ちは 4 秒。起動後 2 秒は細かく給餌してから DHCP を試す。端子、`config.py`、テナント ID は変えていない。物件の初期状態は本番稼働。龍ヶ崎店はアーカイブのまま。豊島邸と板橋の目標版は変えていない。

2026-11-20 追記。Keep Rising の役割を段階ビームへ確定した。上の表は当時の割当として残す。GPIO 番号は変えていない。実機の `config.py` は OTA で上書きしない。判断は `keeprising_security.py` が持つ。

| 端子 | 役割 | 動き |
|------|------|------|
| DI1 | ビームセンサー1（外周・遠距離） | パトライト（DO1）を指定秒点灯 |
| DI2 | ビームセンサー2（敷地内・中間） | パトライト点灯と、投光器1・2（DO2・DO3）を点灯または点滅 |
| DI3 | ビームセンサー3（建物至近・事務所前） | DI2 から 60 秒以内なら事務所ライト（DO4）も点灯。単独なら投光器1・2だけ点灯 |
| DO1 | パトライト（赤色回転灯・スピーカー） | 点灯。点滅にはしない |
| DO2 | 投光器1 | 段階の威嚇では点滅。DI3 単独は点灯 |
| DO3 | 投光器2 | DO2 と同じ |
| DO4 | 事務所ライト（室内ベースライト） | 連続の DI3 と、すぐ全警戒のときだけ点灯 |

連続判定の初期値は 60 秒。画面の「連続侵入の判定秒数」で 30・60・90・120 秒に変えられ、5〜300 秒は保存できる。モードは「段階連動（標準点灯）」「段階連動（威嚇点滅）」「すぐ全警戒（即時フル作動）」「通知のみ」。通知のみは昼夜ともリレーを出さない。昼間テストが ON でも、通知のみのときは出さない。警戒 ON の稼働時間内か、昼間テスト中だけリレーを出す。点灯秒は 5・15・45・90・120 秒のまま、決定するまで保存しない。DI4 は未使用で、リレーは出さない。豊島邸・板橋・龍ヶ崎の端子と目標版の下限は変えていない。Keep Rising の目標版は `1.2.68`。

2026-11-20 追記。Keep Rising のお客様画面と社内の物件切替を、豊島邸と同じカード並びにした。安心カードの下に安全確認、警戒 ON / OFF、点灯秒、段階ビーム、パトライト威嚇、昼間テスト、昼夜カード、天文タイマー、ビームごとの通知、手動の投光器とパトライトを置く。手動は決定を待たず実機へ送る。それ以外は「設定変更を確定する（保存）」まで保存しない。天文タイマーは今日の点灯時刻を実機へ渡すが、保存してある手動の 20:00〜06:00 は残す。パトライト威嚇が OFF のとき、センサー連動から DO1 を外す。手動の威嚇テストは DO1 を出す。通知オフのビームはスマホへ送らない。端子と GPIO は変えていない。豊島邸・板橋・龍ヶ崎の画面と端子は変えていない。Keep Rising の目標版は `1.2.69`。板橋は `1.6.12` のまま。

2026-11-28 追記。社内の `/app` から物件ごとに Shelly Cloud（連携の有無、デバイスID、サーバURI、チャネル）を保存できる。認証キーは画面に `****` とだけ出し、Git には置かない。ハートビートが 10分30秒来なければ、連携が ON の物件へリレー OFF（5秒で自動復帰）を送り、30分は再送せず、同じ途絶では最大2回。手動の「ShellyでPoE電源を5秒再起動」も社内の選択中物件だけ。未設定は「Shelly未連携」。お客様の `/customer` には出さない。端子、ファームウェア、板橋の 1.6 系は変えていない。

2026-11-28 続き。永続データの世代バックアップは JST 3時以降に1日1回、直近14世代。`tisly.jp` の証明書が14日以下なら社内だけへ保守異常を出す。製品版の番号はビルドで `1.2.78`。点灯と端子のロジックは変えていない。板橋の 1.6 系ファイルは書き換えていない。連携が OFF の物件は、途絶しても Shelly へ送らない。

2026-11-30 追記。社内の「ShellyでPoE電源を5秒再起動」は、連携が ON でデバイスID・サーバURI・認証キーが揃った物件だけ、Shelly Cloud の `/device/relay/control` へ `turn=off` と `timer=5` を本番送信する。成功と失敗の理由は社内のトーストに出す。サーバURIの末尾に付いた空白、カンマ、スラッシュは保存時と送信時に外す。`SHELLY_MODE=mock` でも、このクラウド制御は止めない。自動テストのときだけ通信を差し替える。連携 OFF は送らない。30分の再送ロックと、同じ途絶での最大2回はそのまま。認証キーの表示は `****`。お客様画面には出さない。実機の版番号と端子は変えていない。

2026-11-30 続き。社内の Shelly カードは「⚡ Shelly連携（選択中の物件）」の1つにまとめ、古い「電源フェイルセーフ設定」カードは外した。折りたたみで、豊島邸・板橋自宅・龍ヶ崎店・Keep Rising・今後の物件でも同じ位置に出る。保存キーは物件ごとに分け、龍ヶ崎店を OFF にしても板橋自宅は変わらない。板橋自宅のデバイス `dcda0ce31a38` が他物件に写っていた行は、起動時に OFF・空欄へ戻す。板橋自宅のサーバURI・チャネル・認証キーは残す。`SHELLY_DRY_RUN` が立っていても本番のクラウド送信は止めない。お客様画面には出さない。実機の版と OTA 予約は変えていない。

2026-11-30 続き。Shelly カードは、豊島邸で隠れるフロアの外へ移した。点検中モードと作業中の社内通知は、ドロップダウンの物件の温度・稼働・点検状態だけを出す。他物件へ板橋のデバイスIDを保存しようとしても空に戻す。実機の版と OTA 予約は変えていない。

2026-11-30 続き。社内の `/app` から「ShellyでPoE電源を5秒再起動」を押したとき、顧客スコープの社内ロールまで「お客様画面からは電源再起動を送れません」で止まっていた。社内画面の管理者・施工・保守などは、確認のあと Shelly Cloud へ `turn=off` と `timer=5` を送る。お客様の `/customer` と、施主・家族ロールは拒否したまま。物件ごとの保存、30分ロック、点検中の止めは変えていない。実機の版と OTA 予約は動かしていない。

2026-11-30 続き。5秒で電源が戻らないのは、旧 `/device/relay/control` が `timer` を見ないため。社内の再起動は Cloud API v2 の `/v2/devices/api/set/switch` へ、`on: false` と数値の `toggle_after: 5`、数値のチャネルを JSON で送る。認証キーはクエリの `auth_key` だけ。失敗した理由は社内のトーストと稼働ログに出す。30分ロック、同じ途絶の最大2回、お客様画面の拒否、認証キーの `****` はそのまま。製品版は上げていない。実機の Python、目標版、OTA 予約は動かしていない。

2026-11-30 続き。社内の Shelly カードは、物件が本番でもデモでもアーカイブでも、オフラインでも、開いた1枚を作業中通知の直下に出す。龍ヶ崎店と Keep Rising でも同じ位置。未登録は OFF と空欄。板橋自宅のデバイスと豊島邸の保存は、それぞれの行のまま。お客様画面には出さない。実機の版と OTA 予約は変えていない。

2026-11-30 追記。社内の OTA は、ドロップダウンで選んだ1物件だけを配る。全現場一括のスイッチは外した。本番の前は板橋自宅、または事務所検証機 `corebench` のステージングで確認し、大きい改修は24時間見てからその1物件へ進む。一括指定と物件未指定は API が 400 で拒否する。起動時の全現場予約はやめた。Shelly の5秒再起動は Cloud API v2（`/v2/devices/api/set/switch`、`on: false`、`toggle_after: 5`）だけを使う。旧リレー API は使わない。本体は復電時オン、自動オン5秒、自動オフはオフ。サーバURIと認証キーは同じアカウントで共通、デバイスIDだけ物件ごとに分ける。認証キーは再発行しない。お客様画面には出さない。実機の Python、目標版、OTA 予約は動かしていない。

