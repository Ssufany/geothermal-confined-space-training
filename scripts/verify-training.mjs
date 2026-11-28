import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, mkdirSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const DIST = join(ROOT, "dist");
const SHOTS = join(ROOT, "verification-shots");
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(join(DIST, "index.html"))) throw new Error("请先运行 npm run build");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".json": "application/json" };
const server = createServer(async (req, res) => {
  try {
    const raw = req.url === "/" ? "/index.html" : decodeURIComponent(req.url.split("?")[0]);
    const file = resolve(DIST, "." + raw);
    if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(file); res.writeHead(200, { "content-type": MIME[extname(file)] || "application/octet-stream" }); res.end(data);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ headless: true });
const errors = [];
const attachErrors = page => {
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", e => errors.push(String(e)));
  page.on("response", r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
};
const snapshot = page => page.evaluate(() => window.__trainingProbe());
const waitStage = (page, stage) => page.waitForFunction(s => window.__trainingProbe()?.stage === s, stage, { timeout: 15000 });
const click = (page, text) => page.getByRole("button", { name: text, exact: false }).first().click();

async function moveTo(page, x, z, tolerance = 0.65) {
  for (let i = 0; i < 140; i++) {
    const p = await page.evaluate(() => window.__gameProbe());
    const dx = x - p.x, dz = z - p.z;
    if (Math.hypot(dx, dz) <= tolerance) return;
    const keys = [];
    if (Math.abs(dx) > 0.35) keys.push(dx > 0 ? "KeyD" : "KeyA");
    if (Math.abs(dz) > 0.35) keys.push(dz > 0 ? "KeyS" : "KeyW");
    for (const key of keys) await page.keyboard.down(key);
    await page.waitForTimeout(110);
    for (const key of keys) await page.keyboard.up(key);
  }
  throw new Error(`移动失败，目标 ${x},${z}，当前 ${JSON.stringify(await page.evaluate(() => window.__gameProbe()))}`);
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  attachErrors(page);
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__GAME_READY__ === true);
  await click(page, "开始培训");
  await click(page, "明白，开始操作");
  await page.getByRole("button", { name: "静音", exact: true }).click();
  await page.getByRole("button", { name: "开启声音", exact: true }).click();
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await waitStage(page, "ventilate");
  if ((await snapshot(page)).status !== "paused") throw new Error("暂停未生效");
  await click(page, "继续培训");

  await moveTo(page, -5, 3);
  await page.keyboard.press("KeyE");
  await waitStage(page, "ventilating");
  await page.waitForTimeout(6500);
  await waitStage(page, "detect");
  await moveTo(page, 0, 3.6);
  await page.keyboard.press("KeyE");
  await page.waitForSelector(".detector-panel");
  await click(page, "采集上层"); await click(page, "采集中层"); await click(page, "采集下层");
  await waitStage(page, "pass");
  await page.screenshot({ path: join(SHOTS, "04-detector.png") });
  await click(page, "确认合格并记录作业票");
  await click(page, "进入第 7 关");
  await click(page, "明白，开始操作");

  await moveTo(page, 3.4, 5.2);
  await page.keyboard.press("KeyE"); await waitStage(page, "alarm");
  await moveTo(page, 6, 5.6);
  await page.keyboard.press("KeyE"); await waitStage(page, "winch");
  await page.screenshot({ path: join(SHOTS, "05-rescue.png") });
  await moveTo(page, -2.8, 3.2);
  await page.keyboard.press("KeyE"); await waitStage(page, "assess");
  await moveTo(page, 0, 5.2); await moveTo(page, 4.6, 4.5); await moveTo(page, 4.6, 0.8);
  await page.keyboard.press("KeyE"); await waitStage(page, "cpr");
  await page.screenshot({ path: join(SHOTS, "06-cpr.png") });
  for (let i = 0; i < 30; i++) { await page.locator(".cpr-button").click(); await page.waitForTimeout(510); }
  await waitStage(page, "breath");
  await click(page, "完成 2 次人工呼吸");
  await page.waitForFunction(() => window.__trainingProbe()?.status === "victory");
  await page.screenshot({ path: join(SHOTS, "07-report.png") });
  const report = (await snapshot(page)).report;
  if (!report || report.total < 95 || report.total > 100) throw new Error(`成绩异常 ${JSON.stringify(report)}`);
  if (JSON.stringify(report.completedLevels) !== JSON.stringify([5, 7])) throw new Error(`完整培训关卡记录异常 ${JSON.stringify(report.completedLevels)}`);
  const downloadPromise = page.waitForEvent("download");
  await click(page, "导出 CSV");
  const download = await downloadPromise;
  if (!download.suggestedFilename().endsWith(".csv")) throw new Error("CSV 导出失败");
  const saved = await page.evaluate(() => localStorage.getItem("game.trainingReport"));
  if (!saved) throw new Error("成绩未写入 localStorage");
  const metrics = await page.evaluate(() => window.__gameMetrics());

  await click(page, "返回首页");
  await click(page, "开始培训"); await click(page, "明白，开始操作");
  await moveTo(page, 0, 3.6);
  await page.keyboard.press("KeyE");
  await click(page, "错误演示：闻一下没味道就下井");
  await page.waitForFunction(() => window.__trainingProbe()?.status === "gameover", null, { timeout: 12000 });
  await page.screenshot({ path: join(SHOTS, "08-gameover.png") });
  await click(page, "重试本关");
  if (!(await snapshot(page)).introVisible) throw new Error("失败后重试未重置本关");
  await page.close();

  const solo = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  attachErrors(solo);
  await solo.goto(url, { waitUntil: "networkidle" });
  await solo.waitForFunction(() => window.__GAME_READY__ === true);
  await click(solo, "单独演练应急救援"); await click(solo, "明白，开始操作");
  await moveTo(solo, 3.4, 5.2);
  await solo.keyboard.press("KeyE"); await waitStage(solo, "alarm");
  await moveTo(solo, 6, 5.6);
  await solo.keyboard.press("KeyE"); await waitStage(solo, "winch");
  await moveTo(solo, -2.8, 3.2);
  await solo.keyboard.press("KeyE"); await waitStage(solo, "assess");
  await moveTo(solo, 0, 5.2); await moveTo(solo, 4.6, 4.5); await moveTo(solo, 4.6, 0.8);
  await solo.keyboard.press("KeyE"); await waitStage(solo, "cpr");
  for (let i = 0; i < 30; i++) { await solo.locator(".cpr-button").click(); await solo.waitForTimeout(510); }
  await waitStage(solo, "breath"); await click(solo, "完成 2 次人工呼吸");
  await solo.waitForFunction(() => window.__trainingProbe()?.status === "victory");
  const soloReport = (await snapshot(solo)).report;
  if (JSON.stringify(soloReport?.completedLevels) !== JSON.stringify([7])) throw new Error(`单独救援关卡记录异常 ${JSON.stringify(soloReport)}`);
  if (!(await solo.locator(".level-scores").innerText()).includes("未培训")) throw new Error("单独救援未将第 5 关标为未培训");
  const soloDownloadPromise = solo.waitForEvent("download");
  await click(solo, "导出 CSV");
  const soloDownload = await soloDownloadPromise;
  const soloCsv = await readFile(await soloDownload.path(), "utf8");
  if (!soloCsv.includes('"第 5 关得分","未培训"')) throw new Error("单独救援 CSV 未标记第 5 关未培训");
  await solo.screenshot({ path: join(SHOTS, "10-solo-report.png") });
  await solo.close();

  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  attachErrors(mobile);
  await mobile.goto(url, { waitUntil: "networkidle" });
  await mobile.waitForFunction(() => window.__GAME_READY__ === true);
  await click(mobile, "开始培训"); await click(mobile, "明白，开始操作");
  const before = await mobile.evaluate(() => window.__gameProbe());
  const joy = await mobile.locator(".joystick").boundingBox();
  if (!joy) throw new Error("手机摇杆未显示");
  await mobile.mouse.move(joy.x + joy.width / 2, joy.y + joy.height / 2);
  await mobile.mouse.down();
  await mobile.mouse.move(joy.x + joy.width / 2 + 45, joy.y + joy.height / 2, { steps: 5 });
  await mobile.waitForTimeout(650);
  await mobile.mouse.up();
  const after = await mobile.evaluate(() => window.__gameProbe());
  if (after.x - before.x < 0.5) throw new Error(`手机摇杆移动无效 ${before.x} -> ${after.x}`);
  await mobile.screenshot({ path: join(SHOTS, "09-mobile.png") });
  await mobile.close();
  if (errors.length) throw new Error(`浏览器错误：${errors.join("\n")}`);
  console.log(JSON.stringify({ status: "PASS", fullRun: true, failureBranch: true, soloRescueReport: true, mobileJoystick: true, csv: true, score: report.total, metrics, consoleErrors: 0 }, null, 2));
} finally {
  await browser.close(); server.close();
}
