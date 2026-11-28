/**
 * 設定 JSON の安全な保存。
 * 一時ファイルへ書いてから
 * fs.rename で差し替える。
 * 書き込み途中の破損を避ける。
 */

import fs from "fs";
import path from "path";

/** 文字列を一時ファイル経由で原子的に書く */
export function writeTextAtomicV1(
  filePath: string,
  text: string
): void {
  const dest = path.resolve(filePath);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, text, "utf8");
  fs.renameSync(tmp, dest);
}

/**
 * JSON を一時ファイルへ書いて
 * rename で本ファイルへ替える。
 */
export function writeJsonAtomicV1(
  filePath: string,
  data: unknown,
  trailingNewline = true
): void {
  const body = JSON.stringify(data, null, 2);
  writeTextAtomicV1(
    filePath,
    trailingNewline ? `${body}\n` : body
  );
}
