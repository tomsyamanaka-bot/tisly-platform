/** PDF 共通定数 — 依存なし（循環 import 防止） */

export const PDF_A4_WIDTH_MM = 210;
export const PDF_A4_HEIGHT_MM = 297;

export const PDF_PHOTO_COLS = 2;
export const PDF_PHOTO_ROWS = 3;
export const PDF_PHOTOS_PER_PAGE = PDF_PHOTO_COLS * PDF_PHOTO_ROWS;

export const PDF_PRACTICAL_PAGE_MARGIN_MM = 2.5;
/**
 * 見積・請求の @page 余白。
 * 固定幅（旧 200mm）+ 余白が A4（210mm）を 1px でも超えると、
 * 印刷時にページ全体が縮小され内容が上部に寄る。
 */
export const PDF_TOMS_V2_PAGE_MARGIN_MM = 10;

/**
 * 見積・請求 v2 Excel帳票風レイアウト。
 * A4=210×297、余白 10mm → 内容領域 190×277。
 * 高さは 276mm とし、改ページ回避と境界の丸めで 2 ページ化・縮小しないようにする。
 */
export const PDF_TOMS_V2_FRAME_WIDTH_MM = 190;
export const PDF_TOMS_V2_FRAME_HEIGHT_MM = 276;
export const PDF_TOMS_V2_FIRST_PAGE_ROWS = 18;
export const PDF_TOMS_V2_CONTINUATION_PAGE_ROWS = 22;
export const PDF_TOMS_V2_GRAY = "#d3d3d3";
export const PDF_TOMS_V2_ROW_BLUE = "#e6f2ff";
/** 摘要2行（名称+メモ）でも行が膨らまない高さ */
export const PDF_TOMS_V2_LINE_ROW_HEIGHT_MM = 5.5;
