import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import request from "supertest";
import { createApp } from "../src/app.js";
import { buildPracticalHubCards } from "../src/pwa/pwa-hub.js";
import { CUSTOMER_HOME_CARDS_V1 } from "../src/shared/customer/customer-labels-v1.js";
import { buildCustomerHomeStateV1 } from "../src/shared/customer/customer-home-state-v1.js";
import {
  SECURITY_FLOOR_SITES_V1,
  securitySiteHasAlertV1,
  setSecurityGuardModeV1,
  setSecuritySensorStateV1,
} from "../src/security-floor/security-floor-sites-v1.js";
import {
  buildSecurityFloorCustomerDashboardV1,
  buildSecurityFloorOperatorDashboardV1,
  buildSecurityFloorOperatorSiteV1,
} from "../src/security-floor/security-floor-dashboard-v1.js";
import {
  ackSecurityAlarmsV1,
  recordHomeDiSecurityAlarmV1,
} from "../src/security-floor/security-floor-soc-v1.js";
import {
  TISLY_CUSTOMER_RESERVED_SEGMENTS,
  TISLY_CUSTOMER_ROUTES_V1,
  TISLY_INTERNAL_ROUTES_V1,
} from "../src/shared/routes/tisly-routes-v1.js";

const app = createApp();
const publicDir = path.resolve("public");

describe("security-floor-v1", () => {
  it("appends JP/AU floor sites without shrinking catalog", () => {
    assert.ok(SECURITY_FLOOR_SITES_V1.length >= 4);
    const jp = SECURITY_FLOOR_SITES_V1.find(
      (s) => s.id === "SEC-JP-TSUKUBA-001"
    );
    const au = SECURITY_FLOOR_SITES_V1.find(
      (s) => s.id === "SEC-AU-SYDNEY-001"
    );
    const moriya = SECURITY_FLOOR_SITES_V1.find(
      (s) => s.id === "SEC-JP-MORIYA-001"
    );
    const itabashi = SECURITY_FLOOR_SITES_V1.find(
      (s) => s.id === "SEC-JP-ITABASHI-LIVE"
    );
    assert.ok(jp);
    assert.ok(au);
    assert.ok(moriya);
    assert.ok(itabashi);
    assert.equal(itabashi.displayName, "板橋自宅");
    assert.equal(itabashi.addressLabel, "東京都板橋区");
    assert.equal(
      itabashi.propertyId,
      "HOME-JP-ITABASHI-LIVE"
    );
    assert.match(itabashi.notes.join(" "), /HOME-JP-ITABASHI-LIVE/);
    assert.ok(
      itabashi.rooms.some(
        (r) =>
          r.id === "my-out-approach" &&
          r.propertyId === "HOME-JP-ITABASHI-LIVE"
      )
    );
    assert.ok(
      itabashi.rooms.some(
        (r) =>
          r.floorId === "1f" &&
          r.propertyId === "HOME-JP-ITABASHI-LIVE"
      )
    );
    assert.equal(
      moriya.rooms.some((r) => r.id === "my-out-approach"),
      false
    );
    assert.equal(moriya.addressLabel.includes("守谷"), true);
    assert.equal(moriya.displayName.includes("平屋"), true);
    assert.ok(moriya.rooms.some((r) => r.label === "勝手口キッチン"));
    assert.ok(moriya.rooms.some((r) => r.label === "リビング洋"));
    assert.ok(moriya.rooms.some((r) => r.label === "和8畳"));
    assert.ok(moriya.sensors.some((s) => s.id === "my-door-katte"));
    assert.equal(
      moriya.floors.find((f) => f.id === "1f")?.enabled,
      true
    );
    assert.equal(
      moriya.floors.find((f) => f.id === "2f")?.enabled,
      false
    );
    assert.equal(
      moriya.rooms.some((r) => r.id === "my-2f-empty"),
      false
    );
    assert.ok(jp.floors.find((f) => f.id === "roof"));
    assert.equal(
      jp.floors.find((f) => f.id === "roof")?.enabled,
      false
    );
    assert.ok(jp.sensors.some((s) => s.kind === "camera"));
    assert.ok(moriya.sensors.some((s) => s.kind === "camera"));
    assert.equal(jp.countryCode, "JP");
    assert.equal(au.countryCode, "AU");
    assert.equal(jp.currency, "JPY");
    assert.equal(au.currency, "AUD");
    assert.ok(
      jp.floors.find((f) => f.id === "2f")?.enabled
    );
    assert.equal(
      au.floors.find((f) => f.id === "2f")?.enabled,
      false
    );
    for (const kind of [
      "lock",
      "door",
      "mmwave",
      "gas",
      "panel",
    ]) {
      assert.ok(jp.sensors.some((s) => s.kind === kind));
      assert.ok(au.sensors.some((s) => s.kind === kind));
    }
  });

  it("pulses living alert unless disarmed", () => {
    const jp = SECURITY_FLOOR_SITES_V1.find(
      (s) => s.id === "SEC-JP-TSUKUBA-001"
    );
    assert.ok(jp);
    const prevMode = jp.guardMode;
    setSecurityGuardModeV1(jp.id, "away");
    assert.equal(securitySiteHasAlertV1(jp), true);
    const dash = buildSecurityFloorCustomerDashboardV1(
      jp.id
    );
    assert.equal(dash.status, "alert");
    assert.ok(
      dash.rooms.some(
        (r) => r.id === "jp-1f-living" && r.alertVisible
      )
    );
    setSecurityGuardModeV1(jp.id, "disarmed");
    assert.equal(securitySiteHasAlertV1(jp), false);
    setSecurityGuardModeV1(jp.id, prevMode);
  });

  it("toggles sensor without removing other sensors", () => {
    const au = SECURITY_FLOOR_SITES_V1.find(
      (s) => s.id === "SEC-AU-SYDNEY-001"
    );
    assert.ok(au);
    const count = au.sensors.length;
    const target = au.sensors.find(
      (s) => s.kind === "mmwave"
    );
    assert.ok(target);
    const prev = target.state;
    const updated = setSecuritySensorStateV1(
      au.id,
      target.id,
      prev === "alert" ? "normal" : "alert"
    );
    assert.ok(updated);
    assert.equal(updated.sensors.length, count);
    setSecuritySensorStateV1(au.id, target.id, prev);
  });

  it("builds operator dashboard with plan fields", () => {
    const dash = buildSecurityFloorOperatorDashboardV1();
    assert.ok(dash.totalSites >= 2);
    assert.ok(
      dash.sites.every(
        (s) => s.tenantId && s.planCode && s.planStatus
      )
    );
  });

  it("appends hub and customer cards without removing home", () => {
    const cards = buildPracticalHubCards("surveyor");
    assert.ok(cards.some((c) => c.id === "tisly_home_v1"));
    const sec = cards.find(
      (c) => c.id === "security_floor_v1"
    );
    assert.ok(sec);
    assert.equal(sec.label, "TiSLY Security");
    assert.match(sec.subtitle || "", /実機センサー/);
    assert.equal(sec.url, "/security-v1");
    assert.ok(
      CUSTOMER_HOME_CARDS_V1.some(
        (c) => c.id === "tisly_home"
      )
    );
    assert.ok(
      CUSTOMER_HOME_CARDS_V1.some(
        (c) => c.id === "home_security"
      )
    );
    const home = buildCustomerHomeStateV1({
      shareId: "demo-share",
      propertyName: "デモ物件",
    });
    const card = home.cards.find(
      (c) => c.id === "home_security"
    );
    assert.equal(card?.href, "/customer/security");
  });

  it("registers routes and reserved segment", () => {
    assert.ok(
      TISLY_INTERNAL_ROUTES_V1.some(
        (r) => r.path === "/security-v1"
      )
    );
    assert.ok(
      TISLY_CUSTOMER_ROUTES_V1.some(
        (r) => r.path === "/customer/security"
      )
    );
    assert.ok(TISLY_CUSTOMER_RESERVED_SEGMENTS.has("security"));
  });

  it("serves pages CSS keyframes and APIs", async () => {
    const pages = [
      "/customer/security",
      "/security-v1",
      "/app/security-v1",
      "/app/security",
    ];
    for (const p of pages) {
      const res = await request(app).get(p);
      assert.equal(res.status, 200, p);
    }

    const css = fs.readFileSync(
      path.join(
        publicDir,
        "css/features/security/security-floor-v1.css"
      ),
      "utf8"
    );
    assert.match(css, /pulse-glow/);
    assert.match(css, /pulse-alarm/);
    assert.match(css, /alert-beacon/);
    assert.match(css, /#ef4444/i);
    assert.match(css, /#1e3a8a/i);
    assert.match(css, /#f8fafc/i);
    assert.match(css, /#2563eb/i);
    assert.match(css, /sf-iso3d-room-label/);
    assert.match(css, /rgba\(255,\s*255,\s*255,\s*0\.82\)/);
    assert.match(css, /backdrop-filter:\s*blur\(3px\)/);
    assert.match(css, /font-size:\s*9px/);
    assert.match(css, /padding:\s*2px\s+6px/);
    assert.match(css, /\.sf-iso3d-mount[\s\S]*touch-action:\s*none/);
    assert.match(css, /perspective:\s*1000px/);
    assert.match(css, /backface-visibility:\s*hidden/);
    assert.match(css, /transition:\s*transform\s+0\.35s\s+ease-out/);
    assert.match(css, /max-width:\s*360px/);
    assert.match(css, /height:\s*320px/);
    assert.match(css, /padding:\s*16px/);
    assert.match(css, /#ffffff/i);
    assert.match(css, /#1e293b/i);
    assert.match(css, /#334155/);
    assert.match(css, /touch-action: pan-y/);
    assert.match(css, /display: none !important/);
    assert.match(css, /sf-soc-hero--compact/);
    assert.match(css, /auto-fit/);
    assert.match(css, /clamp\(260px|max-height:\s*300px|isometric-container/);

    const customer = await request(app).get(
      "/api/security-floor/v1/customer?siteId=SEC-JP-TSUKUBA-001"
    );
    assert.equal(customer.status, 200);
    assert.equal(customer.body.ok, true);
    assert.equal(
      customer.body.dashboard.siteId,
      "SEC-JP-TSUKUBA-001"
    );

    const operator = await request(app).get(
      "/api/security-floor/v1/operator"
    );
    assert.equal(operator.status, 200);
    assert.ok(operator.body.dashboard.totalSites >= 3);

    const opSites = await request(app).get(
      "/api/security-floor/v1/operator-sites"
    );
    assert.equal(opSites.status, 200);
    assert.equal(opSites.body.ok, true);
    assert.ok(opSites.body.sites.length >= 2);
    assert.ok(
      opSites.body.sites.some((s: { siteId: string }) =>
        s.siteId === "SEC-JP-ITABASHI-LIVE"
      )
    );
    assert.ok(
      opSites.body.sites.some((s: { siteId: string }) =>
        s.siteId === "SEC-JP-TOYOSHIMA-001"
      )
    );
    assert.equal(opSites.body.locked, false);

    const customerSitesNoAuth = await request(app).get(
      "/api/security-floor/v1/customer-sites"
    );
    assert.ok(
      customerSitesNoAuth.status === 401 ||
        customerSitesNoAuth.status === 403
    );

    const mode = await request(app)
      .post("/api/security-floor/v1/guard-mode")
      .send({
        siteId: "SEC-AU-SYDNEY-001",
        mode: "away",
      });
    assert.equal(mode.status, 200);
    assert.equal(mode.body.ok, true);
    await request(app)
      .post("/api/security-floor/v1/guard-mode")
      .send({
        siteId: "SEC-AU-SYDNEY-001",
        mode: "home",
      });

    const notify = await request(app)
      .post("/api/security-floor/v1/test-notify")
      .send({ siteId: "SEC-AU-SYDNEY-001" });
    assert.equal(notify.status, 200);
    assert.ok(notify.body.operatorSite.soc);
    assert.ok(
      Array.isArray(notify.body.operatorSite.soc.alarmLogs)
    );
    assert.ok(notify.body.push);
    assert.equal(typeof notify.body.push.success, "boolean");
    assert.equal(typeof notify.body.push.subscriptionCount, "number");
    assert.ok(Array.isArray(notify.body.push.attempts));
    await request(app)
      .post("/api/security-floor/v1/test-notify")
      .send({ siteId: "SEC-AU-SYDNEY-001" });

    const light = await request(app)
      .post("/api/security-floor/v1/lighting")
      .send({ siteId: "SEC-JP-MORIYA-001", on: true });
    assert.equal(light.status, 200);
    assert.equal(
      light.body.operatorSite.soc.lightingOn,
      light.body.operatorSite.soc.lightingTotal
    );

    const ack = await request(app)
      .post("/api/security-floor/v1/alarm-ack")
      .send({ siteId: "SEC-JP-MORIYA-001" });
    assert.equal(ack.status, 200);
    assert.equal(ack.body.operatorSite.hasAlert, false);

    const html = fs.readFileSync(
      path.join(publicDir, "security-v1.html"),
      "utf8"
    );
    assert.doesNotMatch(html, /sf-iso-wrap/);
    assert.doesNotMatch(html, /sf-iso-orbit/);
    assert.doesNotMatch(html, /sf-iso3d-mount/);
    assert.doesNotMatch(html, /data-room-id="my-1f-katte"/);
    assert.doesNotMatch(html, />3Dマップ</);
    assert.doesNotMatch(html, /階層展開/);
    assert.match(html, />警報</);
    assert.match(html, />ログ</);
    assert.match(html, /防犯ライト手動遠隔操作（DO2\/DO3）/);
    assert.match(html, /sf-soc-hero--compact/);
    assert.ok(
      html.indexOf("sf-status-hero") < html.indexOf("sf-manual-light")
    );
    assert.ok(
      html.indexOf("sf-manual-light") < html.indexOf("sf-remote-config")
    );
    assert.match(html, /アラーム対応完了/);
    assert.match(html, /TiSLY Security/);
    assert.match(html, /sf-remote-config/);
    assert.match(html, /sf-notify-policy/);
    assert.match(html, /DI1単独：サイレント/);
    assert.match(html, /DI1➔DI2段階侵入：緊急通知ON/);
    assert.match(html, /DI2単独：即時Web Push/);
    assert.match(html, /data-notify-mode/);
    assert.match(html, /sf-remote-apply/);
    assert.match(html, /security-floor-remote-config-v1\.js\?v=\d+/);
    assert.match(html, /security-floor-intercom-v1\.js\?v=\d+/);
    assert.match(html, /sf-intercom-link/);
    assert.match(html, /玄関インターホン連携/);
    assert.match(html, /sf-intercom-unlock-arm/);
    assert.match(html, /呼出シミュレーション/);
    assert.match(html, /security-floor-push-v1\.js\?v=\d+/);
    assert.match(html, /security-floor-light-v1\.js\?v=\d+/);
    assert.match(html, /security-floor-operator-v1\.js\?v=\d+/);
    assert.doesNotMatch(html, /security-floor-iso3d-v1\.js/);
    assert.match(html, /toyoshima-security-dashboard-v1\.js\?v=\d+/);
    assert.match(html, /security-floor-v1\.css\?v=\d+/);
    assert.match(html, /sf-brand-logo/);
    assert.match(html, /tisly-shield-logo-128\.png/);
    assert.match(html, /icons\/icon-128\.png\?v=2508/);
    assert.match(html, /防犯ライト点灯時間帯/);
    assert.match(html, /sf-light-schedule-panel/);
    assert.match(html, /sf-schedule-start/);
    assert.match(html, /data-value="always"/);
    assert.match(html, /data-value="off"/);
    assert.doesNotMatch(html, /data-value="scheduled"/);
    assert.doesNotMatch(html, /夜間のみ/);
    assert.doesNotMatch(html, /data-value="paused"/);
    assert.doesNotMatch(html, /data-value="night_only"/);
    assert.doesNotMatch(html, /sf-crystal/);
    const socTs = fs.readFileSync(
      path.resolve("src/security-floor/security-floor-soc-v1.ts"),
      "utf8"
    );
    assert.match(socTs, /isHeartbeatUiOnlineV1/);
    assert.doesNotMatch(
      socTs,
      /DEVICE_ONLINE_WINDOW_MS\s*=\s*TISLY_HEARTBEAT_OFFLINE_MS_V1/
    );
    assert.doesNotMatch(html, /sf-live-feed|sf-cam-thumbs|sf-cam-expand|ライブカメラ/);
    assert.doesNotMatch(html, /勝手口カメラ 01/);
    assert.doesNotMatch(html, /sf-push-reregister/);
    assert.doesNotMatch(html, /Push通知を再登録・購読/);
    assert.doesNotMatch(html, /sf-iso3d-stack/);
    assert.doesNotMatch(html, /sf-iso3d-toolbar/);
    assert.doesNotMatch(html, /sf-iso3d-floor-switch/);
    assert.doesNotMatch(html, /id="sf-floor-tabs"/);
    assert.doesNotMatch(html, /縦スワイプ/);
    assert.doesNotMatch(html, /タブでフロア切替/);
    assert.doesNotMatch(html, /sf-orbit-hint/);
    assert.doesNotMatch(html, /sf-iso3d-hint/);
    assert.doesNotMatch(html, /sf-iso3d-floor-label/);
    assert.match(html, /sf-lighting-duration/);
    assert.match(html, /sf-log-compact/);
    assert.match(html, /sf-log-dialog/);
    assert.match(html, /詳細を見る（もっと見る）/);
    assert.match(html, /センサー検知・セキュリティ履歴（直近50件）/);
    assert.match(html, /sf-sec-history-list/);
    assert.match(html, /✕ 閉じる/);
    assert.match(html, /security-history-modal-v1\.js\?v=\d+/);
    assert.doesNotMatch(html, /importmap/);
    assert.doesNotMatch(html, /viewBox="-10 -12 120 124"/);
    assert.match(html, /← 戻る/);
    assert.doesNotMatch(html, /data-focus="1f"/);
    assert.doesNotMatch(html, /読み込み中/);
    assert.doesNotMatch(html, /3Dマップを再描画しています/);
    assert.doesNotMatch(html, /home-quick-switch/);
    assert.doesNotMatch(html, /屋根\/太陽光/);
    assert.doesNotMatch(html, /美園の家/);
    assert.doesNotMatch(html, /玄関ホール/);
    const mapJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-map-v1.js"
      ),
      "utf8"
    );
    assert.match(mapJs, /renderIsoStack/);
    assert.match(mapJs, /--drum-i/);
    assert.match(mapJs, /pulse-alarm/);
    assert.match(mapJs, /alert-beacon/);
    assert.match(mapJs, /sf-iso-orbit/);
    assert.match(mapJs, /sf-iso3d-mount/);
    assert.match(mapJs, /floorHasContent/);
    assert.match(mapJs, /sf-iso3d-alert-badge/);
    assert.doesNotMatch(mapJs, /縦スワイプで階層/);
    assert.doesNotMatch(mapJs, /sf-iso3d-hint/);
    assert.doesNotMatch(mapJs, /sf-iso3d-floor-label/);
    assert.doesNotMatch(mapJs, /屋根\/太陽光/);
    const iso3dJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-iso3d-v1.js"
      ),
      "utf8"
    );
    assert.match(iso3dJs, /3Dマウントが無い画面では何もしない/);
    assert.match(iso3dJs, /OrbitControls/);
    assert.match(iso3dJs, /createNeonPinMesh3d/);
    assert.match(iso3dJs, /TislySecurityIso3d/);
    assert.match(iso3dJs, /setAlert/);
    assert.match(iso3dJs, /wallHeight/);
    assert.match(iso3dJs, /tisly-neon-pin-mesh/);
    assert.match(iso3dJs, /deviceToWorldPosV1|worldX/);
    assert.match(iso3dJs, /外壁フレーム/);
    assert.match(iso3dJs, /stackExpand|STACK_GAP/);
    assert.match(iso3dJs, /perimeter|critical/);
    assert.match(iso3dJs, /発報地点/);
    assert.match(iso3dJs, /0xf8fafc|f8fafc|0xf1f5f9|f1f5f9/);
    assert.match(iso3dJs, /0x475569|475569|0x334155|334155/);
    assert.match(iso3dJs, /roomStyleFromLabel|addRoomWallRibs|makeFloorTexture/);
    assert.match(iso3dJs, /ウォールリブ|白カプセル|お掃除ロボ/);
    assert.match(iso3dJs, /herringbone|ヘリンボーン/);
    assert.match(iso3dJs, /sf-iso3d-room-ico/);
    assert.match(iso3dJs, /WALL_TOP|WALL_THICK/);
    assert.match(iso3dJs, /0x4f5e38|4f5e38/);
    assert.match(iso3dJs, /0x6e5d4f|6e5d4f/);
    assert.match(iso3dJs, /CAM_ELEV|cameraElevationDeg/);
    assert.match(iso3dJs, /setOrbitEnabled/);
    assert.match(iso3dJs, /enableZoom\s*=\s*true/);
    assert.match(iso3dJs, /CAM_ZOOM_MIN|minDistance/);
    assert.match(iso3dJs, /CAM_ZOOM_MAX|maxDistance/);
    assert.match(iso3dJs, /TOUCH\.DOLLY_PAN|DOLLY_PAN/);
    assert.match(iso3dJs, /enablePan\s*=\s*true/);
    assert.match(iso3dJs, /screenSpacePanning/);
    assert.match(iso3dJs, /PAN_LIMIT|clampPanTarget/);
    assert.match(iso3dJs, /beginCameraReset|camResetAnim|CAM_RESET_DURATION/);
    assert.match(iso3dJs, /new OrbitControls\(\s*camera,\s*mountEl/);
    assert.match(iso3dJs, /zoomSpeed\s*=\s*1\.25/);
    assert.doesNotMatch(iso3dJs, /enablePan\s*=\s*false/);
    assert.match(iso3dJs, /resetCameraHome|DOUBLE_TAP/);
    assert.match(iso3dJs, /addAerialPerimeterSite|航空写真/);
    assert.match(iso3dJs, /asphalt|gravel|母屋|進入路|植栽/);
    assert.match(iso3dJs, /HOME-JP-ITABASHI-LIVE/);
    assert.match(iso3dJs, /isItabashiLiveAerialSite|propertyId/);
    assert.match(iso3dJs, /0xea580c|オレンジ屋根|houseRoof/);
    assert.match(iso3dJs, /my-out-approach|my-out-house|my-out-hedge/);
    assert.match(iso3dJs, /shadeRoomMaterials/);
    assert.match(iso3dJs, /focusAnim/);
    assert.match(iso3dJs, /reelAnim|startReelTransition|REEL_SLIDE/);
    assert.match(iso3dJs, /ResizeObserver|onResize/);
    assert.match(iso3dJs, /EDGE_ASH|0x334155|334155/);
    assert.match(iso3dJs, /layer\.visible\s*=/);
    assert.match(iso3dJs, /SOLID_OPACITY|transparent:\s*false/);
    assert.match(iso3dJs, /labelRenderer\.domElement\.innerHTML\s*=\s*""/);
    assert.match(iso3dJs, /isCSS2DObject/);
    assert.match(iso3dJs, /children\.slice\(\)/);
    assert.doesNotMatch(iso3dJs, /NON_FOCUS_OPACITY/);
    assert.doesNotMatch(iso3dJs, /buildDevicePinHtml/);
    assert.doesNotMatch(iso3dJs, /new CSS2DObject\(el\)/);
    assert.doesNotMatch(html, /sf-opt-cam/);
    const pinMeshJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/shared/tisly-neon-pin-mesh-v1.js"
      ),
      "utf8"
    );
    assert.match(pinMeshJs, /drawDeviceIconSvgV1/);
    assert.match(pinMeshJs, /0x2563eb/);
    assert.match(pinMeshJs, /0x16a34a/);
    assert.match(pinMeshJs, /0xea580c|0xf59e0b/);
    assert.match(pinMeshJs, /0x7c3aed|0xa855f7/);
    assert.match(pinMeshJs, /0xeab308/);
    assert.match(pinMeshJs, /castShadow/);
    assert.match(pinMeshJs, /shadowDisk|CircleGeometry/);
    assert.match(pinMeshJs, /白カプセル|capsule/);
    assert.doesNotMatch(pinMeshJs, /emoji:\s*"/);
    const orbitJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-orbit-v1.js"
      ),
      "utf8"
    );
    const lightJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-light-v1.js"
      ),
      "utf8"
    );
    assert.match(lightJs, /rotateX/);
    assert.match(lightJs, /translateZ|drum-r/);
    assert.match(lightJs, /pulse-alarm/);
    assert.match(lightJs, /alert-beacon/);
    assert.match(lightJs, /my-1f-katte/);
    assert.match(lightJs, /\\uFEFF/);
    assert.match(lightJs, /TislySecurityIso3d/);
    assert.match(lightJs, /setFloor|sf-floor-tabs/);
    assert.match(lightJs, /階層切替は枠外ボタンのみ/);
    assert.doesNotMatch(lightJs, /stepFloor|DRUM_SWIPE|cancelDrumForPinch/);
    assert.doesNotMatch(lightJs, /addEventListener\(\s*"wheel"/);
    assert.doesNotMatch(lightJs, /sf-cam-thumbs|sf-live-feed|setLive\(/);
    assert.match(orbitJs, /rotateX/);
    assert.match(orbitJs, /drum-r/);
    assert.match(orbitJs, /__TISLY_SF_ORBIT_BOUND/);
    assert.match(orbitJs, /TislySecurityIso3d/);
    assert.match(orbitJs, /setSecurityDrumFloor/);
    assert.match(orbitJs, /ボタン専用|ジェスチャ階層切替は登録しない/);
    assert.doesNotMatch(orbitJs, /stepFloor|DRUM_SWIPE|cancelDrumForPinch/);
    assert.doesNotMatch(orbitJs, /addEventListener\(\s*"wheel"/);
    assert.doesNotMatch(orbitJs, /capture:\s*true/);
    assert.doesNotMatch(orbitJs, /rotateZ/);
    const opJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-operator-v1.js"
      ),
      "utf8"
    );
    assert.match(opJs, /bootFallback/);
    assert.match(opJs, /applyLocalPrimaryAlert/);
    assert.match(opJs, /pane: "alert"/);
    assert.match(opJs, /bindSecurityOrbit/);
    assert.match(opJs, /updateSecurityIso3d/);
    assert.match(opJs, /sf-log-compact|logIconFor/);
    assert.match(opJs, /sf-log-dialog|sf-log-open-detail|bindSecurityHistoryModalV1/);
    assert.match(opJs, /\\uFEFF/);
    assert.match(opJs, /startAlarmPolling|alarmSignature|refreshLiveAlarms/);
    assert.match(opJs, /【発報中】/);
    assert.match(opJs, /発報中/);
    assert.match(opJs, /sf-demo-alert|toggleLivingAlert/);
    assert.match(opJs, /sf-ack|ackAlarms/);
    assert.match(opJs, /ネットワーク遅延|稼働ステータス|最新ハートビート/);
    assert.match(opJs, /formatHeartbeatAt|lastHeartbeatAt|deviceOnline/);
    assert.doesNotMatch(opJs, /消費電力|スマート照明/);
    assert.doesNotMatch(opJs, /setLiveScene|renderThumbs|sf-cam-thumbs/);
    const fbJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-fallback-v1.js"
      ),
      "utf8"
    );
    assert.match(fbJs, /SEC-JP-MORIYA-001/);
    assert.match(fbJs, /SEC-JP-ITABASHI-LIVE/);
    assert.match(fbJs, /勝手口キッチン/);
    assert.match(fbJs, /平屋デモ宅/);
    assert.match(fbJs, /つくばモデルハウス/);
    assert.match(fbJs, /板橋自宅/);
    assert.match(fbJs, /my-out-approach|北側進入路/);
    assert.match(fbJs, /my-out-house|母屋/);
    assert.match(fbJs, /my-di1-park|my-di2-garage|my-do2-light/);
    assert.doesNotMatch(fbJs, /屋根\/太陽光/);
    assert.doesNotMatch(fbJs, /美園の家/);
    const customerHtml = fs.readFileSync(
      path.join(publicDir, "security-customer-v1.html"),
      "utf8"
    );
    assert.doesNotMatch(customerHtml, /sf-cam-expand|sf-live-feed|ライブカメラ|カメラを表示/);
    assert.match(customerHtml, /TiSLY Security/);
    assert.match(customerHtml, /role="tablist"/);
    assert.match(customerHtml, /data-pane="alert"/);
    assert.match(customerHtml, /security-floor-light-v1\.js/);
    assert.doesNotMatch(customerHtml, /security-floor-iso3d-v1\.js/);
    assert.match(customerHtml, /security-floor-push-v1\.js/);
    assert.doesNotMatch(customerHtml, /sf-customer-camera|カメラを見る|guardviewer:\/\/|data-gv-store/);
    assert.match(customerHtml, /sf-customer-lighting-duration/);
    assert.match(customerHtml, /日常詳細設定/);
    assert.ok(
      customerHtml.indexOf('id="sf-customer-daily-settings"') <
        customerHtml.indexOf('class="sf-soc-mid"')
    );
    assert.match(customerHtml, /昼夜のスマート点灯制御/);
    assert.match(customerHtml, /日中（通知のみ）/);
    assert.match(customerHtml, /夜間（ライト点灯＋通知）/);
    assert.match(customerHtml, /id="sf-floor-tabs"/);
    assert.match(customerHtml, /sf-tab--iconed/);
    assert.match(customerHtml, /防犯ライト手動動作/);
    assert.match(customerHtml, /ライト1点灯/);
    assert.match(customerHtml, /設定変更を確定する（保存）/);
    assert.doesNotMatch(customerHtml, /照明を点灯（3分間）/);
    assert.match(customerHtml, /toyoshima-security-dashboard-v1\.js\?v=\d+/);
    assert.match(customerHtml, /security-time-range-v1\.js\?v=\d+/);
    assert.match(customerHtml, /security-floor-customer-v1\.js\?v=\d+/);
    assert.match(customerHtml, /security-history-modal-v1\.js\?v=\d+/);
    assert.match(customerHtml, /センサー検知・セキュリティ履歴（直近50件）/);
    assert.match(customerHtml, /sf-sec-history-list/);
    assert.match(customerHtml, /詳細を見る（もっと見る）/);
    assert.match(customerHtml, /sf-customer-assure-card/);
    assert.match(customerHtml, /最新ハートビート/);
    assert.match(customerHtml, /盤内温度/);
    assert.match(customerHtml, /システムバージョン/);
    assert.match(customerHtml, /正常稼働中（オンライン）|通信途絶（オフライン）/);
    assert.match(customerHtml, /最新状態です/);
    assert.match(customerHtml, /toyoshima-security-v1\.css\?v=\d+/);
    assert.match(customerHtml, /security-floor-light-v1\.js\?v=\d+/);
    assert.match(customerHtml, /sf-status-refresh|最新状態に更新/);
    assert.doesNotMatch(customerHtml, /sf-pro-tools/);
    assert.doesNotMatch(customerHtml, /最新ファームウェアを現場実機へ遠隔配信/);
    assert.doesNotMatch(customerHtml, /擬似発報/);
    assert.doesNotMatch(customerHtml, /デバウンス/);
    assert.doesNotMatch(customerHtml, /1秒テスト/);
    assert.doesNotMatch(customerHtml, /リブート/);
    assert.doesNotMatch(customerHtml, /Shelly/);
    assert.doesNotMatch(customerHtml, /しきい値/);
    assert.doesNotMatch(customerHtml, /工事写真/);
    assert.doesNotMatch(customerHtml, /結線図/);
    assert.doesNotMatch(customerHtml, /security-floor-pro-tools/);
    assert.doesNotMatch(customerHtml, /sf-customer-push-card/);
    assert.doesNotMatch(customerHtml, /sf-push-reregister/);
    assert.doesNotMatch(customerHtml, /Push通知を再登録・購読/);
    assert.match(customerHtml, /sf-demo-alert/);
    assert.match(customerHtml, /sf-brand-logo/);
    assert.match(customerHtml, /tisly-shield-logo-128\.png/);
    assert.doesNotMatch(customerHtml, /sf-crystal/);
    assert.doesNotMatch(customerHtml, /sf-iso3d-mount/);
    assert.doesNotMatch(customerHtml, /sf-iso3d-stack/);
    assert.doesNotMatch(customerHtml, /sf-iso3d-floor-switch/);
    assert.doesNotMatch(customerHtml, /階層展開/);
    assert.match(customerHtml, /家のようす/);
    const customerTabs = customerHtml.slice(
      customerHtml.indexOf('role="tablist"'),
      customerHtml.indexOf("</nav>")
    );
    assert.ok(customerTabs.indexOf("お知らせ") < customerTabs.indexOf("家のようす"));
    assert.ok(customerTabs.indexOf("家のようす") < customerTabs.indexOf(">履歴<"));
    assert.match(customerTabs, /data-pane="alert"[^>]*aria-selected="true"/);
    assert.match(customerHtml, /data-pane="alert"/);
    assert.doesNotMatch(customerHtml, /縦スワイプ/);
    assert.doesNotMatch(customerHtml, /タブでフロア切替/);
    assert.doesNotMatch(customerHtml, /sf-orbit-hint/);
    assert.match(customerHtml, /sf-log-compact/);
    assert.doesNotMatch(customerHtml, /data-room-id="my-1f-katte"/);
    assert.doesNotMatch(customerHtml, /data-focus="1f"/);
    assert.match(customerHtml, /is-resolving-tenant|sf-tenant-skeleton/);
    assert.match(customerHtml, /安心ステータスを確認中/);
    assert.doesNotMatch(customerHtml, /読み込み中/);
    assert.doesNotMatch(customerHtml, /home-quick-switch/);

    const opHtml = fs.readFileSync(
      path.join(publicDir, "security-v1.html"),
      "utf8"
    );
    assert.match(fbJs, /FALLBACK_DEFAULT_SITE_ID = "SEC-JP-ITABASHI-LIVE"/);
    assert.match(fbJs, /UI_VISIBLE_SITE_IDS|listFallbackCatalogSites/);
    assert.match(opJs, /selectedPropertyId|switchOperatorSite|operator-sites/);
    assert.match(opJs, /板橋自宅|豊島邸/);
    assert.doesNotMatch(opJs, /単一物件のため切替不可表示/);
    assert.match(opHtml, /sf-site-select/);
    assert.match(opHtml, /value="SEC-JP-ITABASHI-LIVE"[^>]*>板橋自宅/);
    assert.match(opHtml, /value="SEC-JP-TOYOSHIMA-001"/);
    assert.match(opHtml, /value="SEC-JP-RYUGASAKI-001"/);
    assert.match(opHtml, /🛡️ 警戒 ON/);
    assert.match(opHtml, /⏸️ 警戒 OFF/);
    assert.doesNotMatch(opHtml, /在宅警備/);
    assert.match(opJs, /renderOperatorGuardModes/);
    assert.match(opJs, /STAFF_DEMO_SITE_IDS/);
    assert.match(opJs, /manualLight\.hidden = !itabashi/);
    assert.doesNotMatch(opHtml, /豊島邸ではセンサー別に/);
    assert.match(opJs, /resolveOperatorSiteIdV1/);
    assert.match(opJs, /await import\("\.\/security-floor-iso3d-v1\.js"\)/);
    assert.doesNotMatch(opJs, /import \{ updateSecurityIso3d \} from/);
    assert.match(fbJs, /ITABASHI_SITE_ALIASES_V1|mapItabashiSiteAliasV1/);
    assert.match(opJs, /applyOptionalModuleVisibility/);
    assert.match(opHtml, /ts-dashboard-root/);
    assert.match(opHtml, /sf-pro-tools/);
    assert.match(opHtml, /security-floor-pro-tools-v1\.js/);
    assert.match(opHtml, /id="sf-shelly-link"/);
    assert.equal(opHtml.match(/id="sf-shelly-link"/g)?.length, 1);
    assert.ok(
      opHtml.indexOf('id="sf-shelly-link"') <
        opHtml.indexOf('class="sf-soc-shell"')
    );
    assert.doesNotMatch(opHtml, /電源フェイルセーフ設定/);
    assert.doesNotMatch(opHtml, /sf-pro-shelly-auto/);
    assert.doesNotMatch(opHtml, /今すぐ電源を5秒切って再投入/);
    assert.match(opHtml, /ShellyでPoE電源を5秒再起動/);
    assert.doesNotMatch(opHtml, /Shelly自律監視スクリプト/);
    assert.match(opHtml, /ハートビート死活監視/);
    assert.match(opHtml, /sf-pro-hb-watch/);
    assert.match(opHtml, /監視中（有効）/);
    assert.match(opHtml, /TiSLY OTAファームウェア一元管理/);
    assert.match(opHtml, /最新ファームウェアを現場実機へ遠隔配信/);
    assert.match(opHtml, /sf-ota-deploy/);
    assert.match(opHtml, /sf-ota-refresh/);
    assert.match(opHtml, /id="sf-ota-heartbeat"/);
    assert.match(opHtml, /id="sf-ota-host"/);
    const otaHostAt = opHtml.indexOf('id="sf-ota-host"');
    const shellAt = opHtml.indexOf('class="sf-soc-shell"');
    assert.ok(otaHostAt > 0 && otaHostAt < shellAt);
    assert.equal(opHtml.match(/id="sf-pro-ota-panel"/g)?.length, 1);
    assert.doesNotMatch(customerHtml, /id="sf-ota-host"/);
    assert.doesNotMatch(customerHtml, /id="sf-pro-ota-panel"/);
    assert.doesNotMatch(customerHtml, /id="sf-site-select"/);
    assert.match(opJs, /refreshSecurityProToolsSiteV1/);
    assert.doesNotMatch(opHtml, /全現場一括配信/);
    assert.doesNotMatch(opHtml, /id="sf-ota-all-sites"/);
    assert.match(opHtml, /選択中の1物件のみへ配信します/);
    assert.match(opHtml, /板橋自宅（ステージング）で動作確認/);
    assert.match(opHtml, /ステージング \/ 本番/);
    assert.match(opHtml, /id="sf-ota-staging" checked/);
    assert.match(opHtml, /id="sf-ota-guard"/);
    assert.match(opHtml, /id="sf-ota-deploy"/);
    const proToolsJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-pro-tools-v1.js"
      ),
      "utf8"
    );
    assert.doesNotMatch(proToolsJs, /sf-ota-all-sites/);
    assert.doesNotMatch(proToolsJs, /全現場一括配信/);
    assert.match(proToolsJs, /buildOtaDeployRequestV1/);
    assert.match(opHtml, /出荷前キッティング・ステータス連携/);
    assert.match(opHtml, /sf-pro-kitting-panel/);
    assert.match(opHtml, /出荷準備完了（正常）|shippable/);
    assert.doesNotMatch(customerHtml, /sf-pro-kitting-panel/);
    assert.doesNotMatch(opHtml, /板橋自宅 \(HOME-JP-ITABASHI-LIVE\)/);
    assert.doesNotMatch(opHtml, /sf-push-reregister/);
    assert.doesNotMatch(opHtml, /Push通知を再登録・購読/);
    assert.match(opHtml, /security-floor-push-v1\.js/);
    assert.doesNotMatch(opHtml, /permission: — \/ standalone: — \/ appleAPNs: —/);

    const toyoshimaJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/toyoshima-security-dashboard-v1.js"
      ),
      "utf8"
    );
    assert.match(toyoshimaJs, /renderCustomerDailySettings/);
    assert.match(toyoshimaJs, /日常詳細設定|防犯・照明・通知の詳細設定/);
    assert.match(toyoshimaJs, /パトライト威嚇/);
    assert.match(toyoshimaJs, /🔔 緊急|🔔 通知ON|通知を受け取る/);
    assert.match(toyoshimaJs, /防犯ライト手動動作/);
    assert.match(toyoshimaJs, /設定変更を確定する（保存）/);
    assert.doesNotMatch(toyoshimaJs, /manual_lights_3min/);
    assert.doesNotMatch(toyoshimaJs, /照明を点灯（3分間）/);
    assert.match(toyoshimaJs, /data-ts-light-kick/);
    assert.match(toyoshimaJs, /getTislySessionHeadersV1/);
    assert.match(toyoshimaJs, /data-ts-light-kick="do1_on"/);
    assert.match(toyoshimaJs, /data-ts-light-kick="do2_on"/);
    assert.match(toyoshimaJs, /data-ts-light-kick="bulk_lights_on"/);
    assert.match(toyoshimaJs, /ライト1を点灯しました/);
    assert.match(toyoshimaJs, /queued === false/);
    assert.match(toyoshimaJs, /bindToyoshimaLightKickButtons/);
    assert.match(toyoshimaJs, /patliteThreatEnabled/);
    assert.match(toyoshimaJs, /data-ts-security-mode/);
    assert.match(toyoshimaJs, /flashEnabled/);
    assert.match(toyoshimaJs, /遠近2段階/);
    assert.match(toyoshimaJs, /two_stage_blink/);
    assert.match(toyoshimaJs, /遠近2段階（威嚇点滅）/);
    assert.match(
      toyoshimaJs,
      /遠はライト1だけ点滅、近はライト1・2が指定秒だけ点滅。フラッシュは別の秒数/
    );
    assert.match(toyoshimaJs, /patchSharedSecurityControls/);
    assert.match(toyoshimaJs, /settingsDirty/);
    assert.match(toyoshimaJs, /requestToyoshimaApi/);
    assert.match(toyoshimaJs, /reviewSandbox/);
    assert.match(toyoshimaJs, /テストモードです。実機には送信していません/);
    assert.match(toyoshimaJs, /🔔 通知ON/);
    const authJs = fs.readFileSync(
      path.join(publicDir, "js/customer-auth.js"),
      "utf8"
    );
    assert.match(authJs, /isCustomerPortalPath/);
    assert.match(authJs, /session\) return session/);
    assert.match(toyoshimaJs, /ts-mode-segment/);
    assert.match(toyoshimaJs, /ts-safety-card/);
    assert.match(toyoshimaJs, /ts-assure-health-card|システム安心ステータス/);
    assert.match(toyoshimaJs, /buildCommHealthView/);
    assert.match(toyoshimaJs, /isHardwareOnline|applyToyoshimaHardwareStatus/);
    assert.match(toyoshimaJs, /盤内温度（主装置・チップ実測）|盤内温度（主装置）/);
    assert.match(toyoshimaJs, /ts-assure-fw|システムバージョン/);
    assert.match(toyoshimaJs, /ts-fw-badge|🟢 最新/);
    assert.match(toyoshimaJs, /hasTemp|boardTempC/);
    assert.match(toyoshimaJs, /board_temp:\s*SIM_BOARD_TEMP_C|board_temp:\s*36\.2/);
    assert.match(toyoshimaJs, /正常稼働中（オンライン）/);
    assert.match(toyoshimaJs, /data-ssot=\"toyoshima-commHealth\"/);
    assert.doesNotMatch(toyoshimaJs, /カメラを見る|renderCustomerCameraCard|ts-camera-cta-only|ライブ映像は専用アプリ/);
    assert.match(toyoshimaJs, /showViewportToast/);
    assert.match(toyoshimaJs, /customerAreaNotifySensors/);
    assert.match(toyoshimaJs, /main_beam_far", "main_beam_near/);
    assert.match(toyoshimaJs, /🔕 通知オフ/);
    assert.match(toyoshimaJs, /外側・遠センサー検知/);
    assert.match(toyoshimaJs, /建物側・近センサー検知/);
    assert.match(toyoshimaJs, /data-ts-action="customer_alarm_ack"/);
    assert.match(toyoshimaJs, /確認した/);
    assert.match(toyoshimaJs, /activeCustomerPane = "alert"/);
    /* 顧客は映像・スナップを出さない */
    assert.doesNotMatch(toyoshimaJs, /ts-alarm-snaps/);
    assert.match(toyoshimaJs, /ts-alarm-compact/);
    assert.match(toyoshimaJs, /ts-alarm-sensor/);
    assert.match(toyoshimaJs, /renderMsSliderField/);
    assert.match(toyoshimaJs, /ts-debounce-di1/);
    /* 一括ON/OFF はキック行の1組だけ */
    assert.equal((toyoshimaJs.match(/💡 照明を一括ON/g) || []).length, 1);
    assert.equal((toyoshimaJs.match(/💡 照明を一括OFF/g) || []).length, 1);
    assert.match(toyoshimaJs, /heartbeatWatchEnabled/);
    assert.match(opJs, /豊島邸では旧 KPI|ts-health-card|isToyoshimaSecuritySite\(state\.siteId\)/);
    assert.match(opJs, /kpi\.hidden = true|sf-kpi/);
    assert.match(opJs, /🛰️ 通信ステータス/);
    assert.match(opJs, /疑似ハートビート送信/);
    assert.match(opJs, /use-itabashi-status|fetchItabashiStatus/);
    assert.match(opJs, /ib-health-card|itabashi-commHealth/);
    assert.match(opJs, /盤内温度（主装置・チップ実測）/);
    assert.match(opJs, /最新の接続状態を取得しました/);
    /* フロア切替アイコン・昼夜タイル・秒数スライダー */
    const floorMapJs = fs.readFileSync(
      path.join(publicDir, "js/features/security/security-floor-map-v1.js"),
      "utf8"
    );
    assert.match(floorMapJs, /socFloorIconSvg/);
    assert.match(floorMapJs, /sf-tab sf-tab--iconed/);
    assert.match(floorMapJs, /sf-tab-ico/);
    assert.match(floorMapJs, /socFloorCaption/);
    assert.match(floorMapJs, /sf-tab-sub/);
    assert.match(toyoshimaJs, /renderDayNightRuleCard/);
    assert.match(toyoshimaJs, /renderAreaSwitchCard/);
    assert.match(toyoshimaJs, /警戒 ON/);
    assert.match(toyoshimaJs, /警戒 OFF/);
    assert.match(toyoshimaJs, /ts-mode-segment-2/);
    assert.match(toyoshimaJs, /ts-mode-seg-off/);
    assert.match(toyoshimaJs, /顧客画面からは見るエリアを出さない/);
    assert.doesNotMatch(
      toyoshimaJs,
      /function renderCustomerModeCards[\s\S]{0,400}在宅見守り/
    );
    assert.match(toyoshimaJs, /☀️/);
    assert.match(toyoshimaJs, /🌙/);
    assert.match(toyoshimaJs, /日中（通知のみ）/);
    assert.match(toyoshimaJs, /夜間（ライト点灯＋通知）/);
    assert.match(toyoshimaJs, /ts-dn-tile ts-dn-day/);
    assert.match(toyoshimaJs, /ts-dn-tile ts-dn-night/);
    assert.match(toyoshimaJs, /isWithinLightScheduleV1/);
    assert.match(toyoshimaJs, /renderSecondsSliderField/);
    assert.match(toyoshimaJs, /ts-slider-rich/);
    assert.match(toyoshimaJs, /ts-slider-scale/);
    assert.match(toyoshimaJs, /⏱️/);
    assert.match(toyoshimaJs, /\/toyoshima\/config/);
    assert.match(toyoshimaJs, /data-ts-daily-mounted/);
    assert.match(toyoshimaJs, /ensureCustomerDailySettingsMounted|syncFirmwareConfigAfterSave/);
    assert.match(toyoshimaJs, /\/toyoshima\/sync-config/);
    assert.match(toyoshimaJs, /ts-hb-watch/);
    assert.match(toyoshimaJs, /sim_heartbeat|擬似ハートビート送信/);
    assert.match(toyoshimaJs, /refresh_status|最新状態に更新/);
    assert.match(toyoshimaJs, /id="ts-customer-health-card"/);
    assert.match(
      toyoshimaJs,
      /ts-customer-status-stack[\s\S]{0,80}renderCustomerAssureHealthCard[\s\S]{0,350}ts-status-banner/
    );
    assert.match(toyoshimaJs, /🔄 最新状態に更新/);
    assert.match(toyoshimaJs, /use-toyoshima-status-v1|fetchToyoshimaStatus/);
    assert.match(toyoshimaJs, /forceHealthSync|_fresh|forceSync/);
    assert.match(toyoshimaJs, /HB_FRESH_MS|isHeartbeatOnlineNow/);
    assert.match(toyoshimaJs, /最新の接続状態を取得しました/);
    assert.match(toyoshimaJs, /activeCustomerPane|restoreActiveCustomerPane/);
    assert.match(toyoshimaJs, /setToyoshimaCustomerPane/);
    assert.match(toyoshimaJs, /sf-mobile-tabs button/);
    assert.match(toyoshimaJs, /bindToyoshimaCustomerTabs|__TISLY_TS_TABS_BOUND/);
    assert.match(toyoshimaJs, /通知を最新に更新/);
    assert.match(toyoshimaJs, /ts-customer-notify-list|renderCustomerNotifySection/);
    assert.match(toyoshimaJs, /駐車場（DI1）|ガレージ（DI2）/);
    assert.match(toyoshimaJs, /外側防犯ライト（DO2）/);
    assert.match(toyoshimaJs, /警戒モード変更|mode_change/);
    assert.match(toyoshimaJs, /visibilitychange/);
    assert.doesNotMatch(
      toyoshimaJs,
      /ts-customer-dash[\s\S]{0,1200}ts-hb-watch/
    );
    assert.doesNotMatch(
      toyoshimaJs,
      /isCustomerPortal\(\)[\s\S]{0,200}擬似発報/
    );
    assert.match(toyoshimaJs, /ota_deploy|最新ファームウェアを現場実機へ配信/);
    assert.match(toyoshimaJs, /ts-ota-card|TiSLY OTAファームウェア一元管理/);
    const toyoshimaDeploy = toyoshimaJs.slice(
      toyoshimaJs.indexOf('action === "ota_deploy"'),
      toyoshimaJs.indexOf('action === "sim_heartbeat"')
    );
    assert.match(toyoshimaDeploy, /buildOtaDeployRequestV1/);
    assert.doesNotMatch(toyoshimaDeploy, /force:\s*true/);
    assert.match(toyoshimaDeploy, /plan\.slug !== "toyoshima"/);
    assert.match(toyoshimaJs, /ts-di-card|DI現場保守/);
    assert.match(toyoshimaJs, /data-ts-di-trigger/);
    assert.match(toyoshimaJs, /ts-do-card|接点強制テスト/);
    assert.match(toyoshimaJs, /data-ts-do-pulse/);
    assert.match(toyoshimaJs, /1秒テストON/);
    assert.match(toyoshimaJs, /hardware\/test-di-trigger/);
    assert.match(toyoshimaJs, /hardware\/test-pulse/);
    assert.match(toyoshimaJs, /ts-kitting-card|出荷前キッティング/);
    assert.doesNotMatch(
      toyoshimaJs,
      /ts-customer-dash[\s\S]{0,1600}ts-ota-card/
    );
    assert.doesNotMatch(
      toyoshimaJs,
      /ts-customer-dash[\s\S]{0,2000}ts-kitting-card/
    );
    assert.doesNotMatch(
      toyoshimaJs,
      /ts-customer-dash[\s\S]{0,2000}ts-di-card/
    );
    assert.doesNotMatch(
      toyoshimaJs,
      /ts-customer-dash[\s\S]{0,2000}ts-do-card/
    );

    assert.match(lightJs, /二重バインド|sf-soc/);

    const floorCss = fs.readFileSync(
      path.join(
        publicDir,
        "css/features/security/security-floor-v1.css"
      ),
      "utf8"
    );
    assert.match(floorCss, /is-toyoshima #sf-ota-host/);
    assert.match(floorCss, /sf-customer #sf-ota-host/);
    const toyoshimaCss = fs.readFileSync(
      path.join(
        publicDir,
        "css/features/security/toyoshima-security-v1.css"
      ),
      "utf8"
    );
    assert.match(floorCss, /sf-kpi-row\.is-comm-unified/);
    assert.match(toyoshimaCss, /sf-body\.is-toyoshima \.sf-mobile-tabs button\.is-on/);
    assert.match(toyoshimaCss, /background:\s*#1e3a8a/);
    assert.match(toyoshimaCss, /ts-notify-badge\.is-alert/);
    assert.match(toyoshimaCss, /ts-hist-card/);
    assert.match(toyoshimaCss, /is-toyoshima #sf-intercom-link/);
    assert.doesNotMatch(toyoshimaCss, /#sf-shelly-link/);
    assert.doesNotMatch(toyoshimaCss, /#sf-pro-shelly-failsafe/);
    assert.match(toyoshimaCss, /ts-di-row/);
    assert.match(toyoshimaCss, /ts-do-pulse-btn/);

    /* 昼夜カード・秒数スライダーの装飾 */
    assert.match(toyoshimaCss, /\.ts-dn-day\.is-now/);
    assert.match(toyoshimaCss, /\.ts-dn-night\.is-now/);
    assert.match(toyoshimaCss, /\.ts-slider-rich \.ts-slider-val/);
    assert.match(toyoshimaCss, /\.ts-slider-sec/);
    assert.match(toyoshimaCss, /\.ts-slider-ms/);
    assert.match(toyoshimaCss, /\.ts-slider-scale/);
    assert.match(toyoshimaCss, /\.ts-mode-segment-2/);
    assert.match(toyoshimaCss, /\.ts-mode-seg-off\.is-on/);
    assert.match(floorCss, /\.sf-tab--iconed/);
    assert.match(floorCss, /\.sf-tab-ico svg/);
    assert.match(floorCss, /\.sf-area-switch/);
    assert.match(floorCss, /\.sf-body\.sf-customer \.sf-area-switch/);
    assert.match(floorCss, /\.sf-slider-rich/);
    assert.match(floorCss, /\.sf-slider-sec/);
    assert.match(floorCss, /\.sf-slider-ms/);
    assert.match(html, /sf-slider-rich/);
    assert.match(html, /sf-slider-sec/);
    assert.match(html, /sf-slider-ms/);
    assert.match(html, /sf-op-daynight/);
    assert.match(html, /日中（通知のみ）/);

    const customerJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-customer-v1.js"
      ),
      "utf8"
    );
    assert.match(customerJs, /requestToyoshimaApi/);
    assert.match(customerJs, /HOME-JP-TOYOSHIMA/);
    assert.match(customerJs, /setToyoshimaCustomerPane\(state\.pane/);
    assert.match(customerJs, /__TISLY_SF_TABS_BOUND|bindCustomerPaneTabs/);
    assert.match(customerJs, /__TISLY_SF_SITE_ID/);
    assert.match(customerJs, /sf-status-refresh|refreshCustomerStatus/);
    assert.match(customerJs, /setTenantResolving|revealTenantUi|is-resolving-tenant/);
    assert.match(customerJs, /forceHealthSync/);
    assert.match(opJs, /__TISLY_SF_SITE_ID/);
    assert.match(opJs, /sf-status-refresh|refreshOperatorStatus/);
    assert.doesNotMatch(customerJs, /heartbeatWatchEnabled|sf-pro-hb-watch/);
    assert.match(customerJs, /forceRefreshOnDeployedCommit|ensureSecurityServiceWorker/);
    assert.match(customerJs, /SKIP_WAITING|tisly-security-customer-commit/);
    assert.match(customerJs, /sf-tenant-fixed|lockSiteSelectorUi/);
    assert.match(customerJs, /dropCustomerSiteSelect|sel\.hidden = true/);
    assert.match(
      floorCss,
      /body\.sf-soc:not\(\.sf-customer\) \.sf-soc-meta \.sf-select\.sf-select-inline/
    );
    assert.match(floorCss, /body\.sf-customer #sf-site-select/);
    assert.doesNotMatch(customerHtml, /<select[^>]*id="sf-site-select"/);
    assert.match(customerHtml, /if \(picked\) picked\.remove\(\)/);
    assert.match(customerJs, /locked:\s*true|tenant_single|applyTenantSingleSite/);
    assert.doesNotMatch(customerJs, /switchCustomerSite/);
    assert.match(customerJs, /fetchToyoshimaStatus/);
    assert.match(customerJs, /fetchItabashiStatus|useItabashiStatus/);
    assert.match(customerJs, /sf-customer-assure-card|startCustomerAssureStatusV1|paintItabashiAssureCard/);
    assert.match(customerJs, /startItabashiAssurePolling/);
    assert.match(customerJs, /bindSecurityHistoryModalV1|setSecurityHistorySiteIdV1/);

    const statusHookJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/use-toyoshima-status-v1.js"
      ),
      "utf8"
    );
    assert.match(statusHookJs, /useToyoshimaStatus/);
    assert.match(statusHookJs, /cache:\s*[\"']no-store[\"']/);
    assert.match(statusHookJs, /qs\.set\([\"']t[\"']/);
    assert.match(statusHookJs, /\/api\/home\/v1\/toyoshima\/status/);
    assert.match(statusHookJs, /isHardwareOnline/);
    assert.match(statusHookJs, /applyToyoshimaHardwareStatus/);
    assert.match(statusHookJs, /BroadcastChannel|tisly-toyoshima-hw-status-v1/);
    assert.match(statusHookJs, /firmwareVersion|firmwareLabel/);
    assert.match(statusHookJs, /ts-assure-fw|paintFirmwareEls/);

    const itabashiHookJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/use-itabashi-status-v1.js"
      ),
      "utf8"
    );
    assert.match(itabashiHookJs, /useItabashiStatus/);
    assert.match(itabashiHookJs, /\/api\/home\/v1\/itabashi\/status/);
    assert.match(itabashiHookJs, /applyItabashiHardwareStatus/);
    assert.match(itabashiHookJs, /paintStaffOnlinePill/);
    const pillJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/staff-online-pill-v1.js"
      ),
      "utf8"
    );
    const labelJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/heartbeat-ui-online-v1.js"
      ),
      "utf8"
    );
    assert.match(labelJs, /🟢 オンライン（正常）/);
    assert.match(labelJs, /🔴 オフライン（異常）/);
    assert.match(pillJs, /HEARTBEAT_UI_OK_LABEL/);
    assert.match(pillJs, /HEARTBEAT_UI_LOST_LABEL/);
    assert.match(pillJs, /🟡 未確認/);
    assert.match(itabashiHookJs, /forceSync/);
    assert.match(itabashiHookJs, /cv-board-temp-val/);
    assert.match(itabashiHookJs, /―（取得中）/);

    const customerHomeJs = fs.readFileSync(
      path.join(publicDir, "js/customer-v1.js"),
      "utf8"
    );
    assert.match(customerHomeJs, /useToyoshimaStatus|fetchToyoshimaStatus/);
    assert.match(customerHomeJs, /useItabashiStatus|fetchItabashiStatus/);
    assert.match(customerHomeJs, /cv-status-refresh|bindLiveStatusRefresh/);
    const customerSharedJs = fs.readFileSync(
      path.join(publicDir, "js/customer-shared-v1.js"),
      "utf8"
    );
    assert.match(customerSharedJs, /cv-firmware-val|最新状態です/);
    assert.match(customerSharedJs, /cv-board-temp-val|盤内温度（実測℃）/);

    const proJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-pro-tools-v1.js"
      ),
      "utf8"
    );
    assert.match(proJs, /applyToyoshimaOptionalModuleVisibility/);
    assert.match(proJs, /loadHeartbeatWatch|saveHeartbeatWatch/);
    assert.match(proJs, /\/toyoshima\/config/);
    assert.match(proJs, /readCurrentSiteId/);
    assert.match(proJs, /onPropertyScopeChange/);
    assert.match(proJs, /currentSiteId/);
    assert.match(proJs, /resolveOtaSiteSlugV1/);
    assert.match(proJs, /buildOtaVersionRequestV1/);
    assert.match(proJs, /buildOtaDeployRequestV1/);
    assert.match(proJs, /showStaffOtaCard/);
    assert.doesNotMatch(proJs, /tisly:property-scope-changed/);

    assert.doesNotMatch(customerHtml, /ハートビート死活監視/);
    assert.doesNotMatch(customerHtml, /sf-pro-hb-watch/);

    const pushJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-push-v1.js"
      ),
      "utf8"
    );
    assert.match(pushJs, /forceResubscribe/);
    assert.match(pushJs, /\/api\/notifications\/subscribe/);
    assert.match(pushJs, /appleAPNs/);
    assert.match(pushJs, /siteId/);
    assert.match(pushJs, /propertyId/);
    assert.match(pushJs, /customerCode/);
    assert.match(pushJs, /readSecurityPushContextV1/);
    assert.doesNotMatch(toyoshimaJs, /ts-push-reregister/);
    assert.doesNotMatch(toyoshimaJs, /Push通知を再登録・購読/);
    assert.match(toyoshimaJs, /function renderCustomerNotifySection/);
    const portalJs = fs.readFileSync(
      path.join(publicDir, "js/customer-push-subscribe-v1.js"),
      "utf8"
    );
    assert.match(portalJs, /Push通知を登録・購読する/);
    assert.match(portalJs, /cv-push-register/);

    const remoteJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-floor-remote-config-v1.js"
      ),
      "utf8"
    );
    assert.match(remoteJs, /SEC-JP-ITABASHI-LIVE/);
    assert.match(remoteJs, /HOME-JP-ITABASHI-LIVE/);
    assert.match(remoteJs, /resolveOtaSiteSlugV1/);
    assert.match(remoteJs, /TOYOSHIMA001/);
    assert.match(remoteJs, /applyGuardModeImmediate/);
    assert.match(remoteJs, /applyScheduleTimesImmediate/);
    assert.match(remoteJs, /scheduleStart/);
    assert.match(remoteJs, /scheduleEnd/);
    assert.match(remoteJs, /securityPausedUntil/);
    assert.match(remoteJs, /ライト点灯時間帯/);
    assert.match(remoteJs, /sf-light-schedule-panel/);
    assert.doesNotMatch(remoteJs, /時間指定警戒/);
    assert.doesNotMatch(remoteJs, /夜間のみ/);
    assert.match(remoteJs, /NOTIFY_PROFILES_V1/);
    assert.match(remoteJs, /scheduleNotifySync/);
    assert.match(remoteJs, /applyDebounceLabelsV1/);
    assert.match(remoteJs, /notifyMainFarMode/);
    assert.match(remoteJs, /DEBOUNCE_LABELS_V1/);

    const itabashi = buildSecurityFloorOperatorSiteV1("SEC-JP-ITABASHI-LIVE");
    assert.ok(itabashi.soc);
    assert.equal(typeof itabashi.soc.deviceOnline, "boolean");
    assert.ok(
      itabashi.soc.lastHeartbeatAt === null ||
        typeof itabashi.soc.lastHeartbeatAt === "string"
    );

    const dash = buildSecurityFloorCustomerDashboardV1(
      "SEC-JP-TSUKUBA-001"
    );
    assert.equal(
      dash.floors.some((f) => f.id === "roof"),
      false
    );
    assert.ok(dash.floors.some((f) => f.id === "outdoor"));
    assert.ok(dash.floors.some((f) => f.id === "1f"));
    assert.ok(dash.floors.some((f) => f.id === "2f"));

    const moriyaDash = buildSecurityFloorCustomerDashboardV1(
      "SEC-JP-MORIYA-001"
    );
    assert.equal(
      moriyaDash.rooms.some((r) => r.id === "my-out-approach"),
      false
    );
    assert.equal(
      moriyaDash.rooms.some((r) => r.id === "my-out-house"),
      false
    );
    assert.equal(
      moriyaDash.sensors.some((s) => s.id === "my-di1-park"),
      false
    );
    assert.equal(
      moriyaDash.sensors.some((s) => s.id === "my-do2-light"),
      false
    );

    const itabashiDash = buildSecurityFloorCustomerDashboardV1(
      "SEC-JP-ITABASHI-LIVE"
    );
    assert.ok(
      itabashiDash.rooms.some((r) => r.id === "my-out-approach")
    );
    assert.ok(
      itabashiDash.rooms.some((r) => r.id === "my-out-house")
    );
    assert.ok(
      itabashiDash.sensors.some((s) => s.id === "my-di1-park")
    );
    assert.ok(
      itabashiDash.sensors.some((s) => s.id === "my-di2-garage")
    );
    assert.ok(
      itabashiDash.sensors.some((s) => s.id === "my-do2-light")
    );
    assert.equal(
      itabashiDash.propertyId,
      "HOME-JP-ITABASHI-LIVE"
    );

    const notifyMoriya = await request(app)
      .post("/api/security-floor/v1/test-notify")
      .send({ siteId: "SEC-JP-MORIYA-001" });
    assert.equal(notifyMoriya.status, 200);
    const door = notifyMoriya.body.operatorSite.sensors.find(
      (s: { id: string }) => s.id === "my-door-katte"
    );
    assert.equal(door.alertVisible, true);
    assert.equal(door.state, "alert");
    const katteRoom = notifyMoriya.body.operatorSite.rooms.find(
      (r: { id: string }) => r.id === "my-1f-katte"
    );
    assert.equal(katteRoom.alertVisible, true);
  });

  it("mirrors HOME DI1/DI2 events into Security Floor open alarms", async () => {
    const { resetHomeSecurityNotifyStateV1 } = await import(
      "../src/home/home-security-notify-v1.js"
    );
    resetHomeSecurityNotifyStateV1("HOME-JP-ITABASHI-LIVE");
    ackSecurityAlarmsV1("SEC-JP-ITABASHI-LIVE");

    const di2 = recordHomeDiSecurityAlarmV1({
      homeSiteId: "HOME-JP-ITABASHI-LIVE",
      di: 2,
      pattern: "pattern_c",
    });
    assert.match(di2.kindLabel, /ガレージセンサー検知/);
    assert.equal(di2.status, "open");

    const site = buildSecurityFloorOperatorSiteV1("SEC-JP-ITABASHI-LIVE");
    assert.equal(site.hasAlert, true);
    const open = (site.soc.alarmLogs || []).filter(
      (l: { status: string }) => l.status !== "done"
    );
    assert.ok(open.length >= 1);
    assert.match(open[0].kindLabel, /ガレージセンサー検知/);

    const event = await request(app)
      .post("/api/home/v1/security/event")
      .send({ siteId: "HOME-JP-ITABASHI-LIVE", di: 1 });
    assert.equal(event.status, 200);

    const afterDi1 = buildSecurityFloorOperatorSiteV1("SEC-JP-ITABASHI-LIVE");
    const openAfter = (afterDi1.soc.alarmLogs || []).filter(
      (l: { status: string }) => l.status !== "done"
    );
    assert.ok(
      openAfter.some((l: { kindLabel: string }) =>
        /駐車場センサー検知/.test(l.kindLabel)
      )
    );

    const ack = await request(app)
      .post("/api/security-floor/v1/alarm-ack")
      .send({ siteId: "SEC-JP-ITABASHI-LIVE" });
    assert.equal(ack.status, 200);
    assert.equal(ack.body.operatorSite.hasAlert, false);
    const cleared = (ack.body.operatorSite.soc.alarmLogs || []).filter(
      (l: { status: string }) => l.status !== "done"
    );
    assert.equal(cleared.length, 0);
  });

  it("lists last 50 Itabashi/TESTER sensor history cards without deleting live data", async () => {
    const { listSecurityHistoryV1 } = await import(
      "../src/security-floor/security-history-v1.js"
    );
    recordHomeDiSecurityAlarmV1({
      homeSiteId: "HOME-JP-ITABASHI-LIVE",
      di: 1,
      pattern: "pattern_a",
    });
    const history = listSecurityHistoryV1({
      siteId: "SEC-JP-ITABASHI-LIVE",
      includeMock: true,
      limit: 50,
    });
    assert.equal(history.ok, true);
    assert.equal(history.items.length, 50);
    assert.match(history.title, /センサー検知・セキュリティ履歴（直近50件）/);
    assert.ok(
      history.items.some((row) => /駐車場センサー DI1/.test(row.sensorLabel))
    );
    assert.ok(
      history.items.some((row) => /ガレージセンサー DI2/.test(row.sensorLabel))
    );
    assert.ok(
      history.items.every((row) =>
        /防犯ライト点灯・通知送信済み|通知送信済み/.test(row.resultLabel)
      )
    );
    assert.match(history.items[0].atLabel, /\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}/);

    const api = await request(app)
      .get("/api/security-floor/v1/history")
      .query({
        siteId: "HOME-JP-ITABASHI-LIVE",
        customerCode: "TESTER001",
        limit: 50,
      });
    assert.equal(api.status, 200);
    assert.equal(api.body.items.length, 50);
    assert.equal(api.body.homeSiteId, "HOME-JP-ITABASHI-LIVE");

    const modalJs = fs.readFileSync(
      path.join(
        publicDir,
        "js/features/security/security-history-modal-v1.js"
      ),
      "utf8"
    );
    assert.match(modalJs, /openSecurityHistoryModalV1/);
    assert.match(modalJs, /data-sf-history-close/);
    assert.match(modalJs, /sf-log-open-detail|data-ts-action=['\"]open_log['\"]/);
    assert.match(modalJs, /showModal/);
  });
});
