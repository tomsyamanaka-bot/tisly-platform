/**
 * 社内だけの現調略語辞書。
 * GET/POST /api/master/abbreviations
 * PATCH/DELETE /api/master/abbreviations/:id
 * POST /api/master/abbreviations/convert
 * お客様画面と帳票はこのJSONを返さない。
 */
import { Router } from "express";
import { requireAuth, type AuthedRequest } from "../../auth/auth-middleware.js";
import {
  canUseSurveyAbbreviationV1,
  convertSurveyAbbreviationsV1,
  createSurveyAbbreviationRuleV1,
  deleteSurveyAbbreviationRuleV1,
  loadSurveyAbbreviationRulesV1,
  updateSurveyAbbreviationRuleV1,
} from "../../survey/survey-abbreviation-v1.js";

export const surveyAbbreviationV1Router = Router();

const auth = [requireAuth("surveyor")] as const;

function denyCustomer(req: AuthedRequest, res: { status: (code: number) => { json: (body: unknown) => void } }): boolean {
  if (
    req.admin?.scope === "customer" ||
    !canUseSurveyAbbreviationV1(req.admin?.role)
  ) {
    res.status(403).json({ ok: false, error: "社内専用です" });
    return true;
  }
  return false;
}

surveyAbbreviationV1Router.get("/", ...auth, (req: AuthedRequest, res) => {
  if (denyCustomer(req, res)) return;
  res.json({
    ok: true,
    staffOnly: true,
    rules: loadSurveyAbbreviationRulesV1(),
  });
});

surveyAbbreviationV1Router.post("/convert", ...auth, (req: AuthedRequest, res) => {
  if (denyCustomer(req, res)) return;
  const text = String((req.body as { text?: unknown } | undefined)?.text ?? "");
  if (text.length > 20000) {
    res.status(400).json({ ok: false, error: "メモが長すぎます" });
    return;
  }
  const rules = loadSurveyAbbreviationRulesV1();
  const converted = convertSurveyAbbreviationsV1(text, rules);
  res.json({ ok: true, staffOnly: true, ...converted });
});

surveyAbbreviationV1Router.post("/", ...auth, (req: AuthedRequest, res) => {
  if (denyCustomer(req, res)) return;
  try {
    const rule = createSurveyAbbreviationRuleV1(req.body ?? {});
    res.status(201).json({ ok: true, rule });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    res.status(400).json({ ok: false, error: message });
  }
});

surveyAbbreviationV1Router.patch("/:id", ...auth, (req: AuthedRequest, res) => {
  if (denyCustomer(req, res)) return;
  try {
    const rule = updateSurveyAbbreviationRuleV1(
      String(req.params.id ?? ""),
      req.body ?? {}
    );
    res.json({ ok: true, rule });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = message === "rule not found" ? 404 : 400;
    res.status(status).json({ ok: false, error: message });
  }
});

surveyAbbreviationV1Router.delete("/:id", ...auth, (req: AuthedRequest, res) => {
  if (denyCustomer(req, res)) return;
  try {
    deleteSurveyAbbreviationRuleV1(String(req.params.id ?? ""));
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const status = message === "rule not found" ? 404 : 400;
    res.status(status).json({ ok: false, error: message });
  }
});
