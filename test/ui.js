import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { once } from "node:events";
import assert from "node:assert/strict";
import { unpack } from "../src/archive.js";

const dir = await mkdtemp(".ui-");
const app = spawn(process.execPath, ["src/server.js"], {
  env: {
    ...process.env,
    HOST: "127.0.0.1",
    ATLAS_TOKEN: "",
    ATLAS_DATA: dir,
    PORT: "0",
  },
});
let browser;
try {
  const [line] = await once(app.stdout, "data");
  const base = String(line).trim().split(" ")[1];
  browser = await chromium.launch({
    executablePath: process.env.CHROME || "/usr/bin/chromium",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) =>
    d.accept(d.type() === "prompt" ? "Roundtrip" : undefined),
  );
  await page.goto(base);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const wait = (text) =>
    page.getByText(text, { exact: true }).first().waitFor();
  await wait("开始调试 Atlas-Agent");
  await click("工作流");
  await click("新建工作流");
  await page.locator(".modal input").first().fill("flow2");
  await page.locator(".steps select").first().selectOption("branch");
  await click("添加节点");
  await wait("条件成立");
  await page.locator(".modal footer .primary").click();
  await wait("flow2");
  await click("工具");
  await click("新建工具");
  await page.locator(".modal input").first().fill("tool2");
  await page.locator(".modal select").first().selectOption("workflow");
  await page.locator(".modal select").last().selectOption("flow2");
  await page.locator(".modal footer .primary").click();
  await wait("tool2");
  await click("智能体设计");
  await page.locator(".abilities button").first().click();
  await page.getByLabel("tool2").check();
  await click("确定");
  await click("保存");
  await page.locator(".saved").getByText("已保存").waitFor();
  const dl = page.waitForEvent("download");
  await click("导出");
  const path = await (await dl).path();
  const data = await readFile(path);
  assert.ok(unpack(data).agents[0].useTools.includes("tool2"));
  await click("资产包管理");
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "project.zip",
      mimeType: "application/zip",
      buffer: data,
    });
  await wait("导入成功");
  await click("知识库");
  await click("检索");
  await page.locator(".modal input").fill("如何申请退货？");
  await page.locator(".modal footer .primary").click();
  await page.getByText(/签收后 7 天内/).waitFor();
  await click("取消");
  await click("智能体设计");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await click("如何申请退货？");
  await click("创建并运行");
  await page
    .locator(".result")
    .getByText(/签收后 7 天内/)
    .waitFor({ timeout: 135000 });
  assert.deepEqual(errors, []);
  console.log(
    "UI passed: workflow, tool, assignment, ZIP roundtrip, Q&A search, mobile sandbox run",
  );
} finally {
  await browser?.close();
  app.kill();
  await rm(dir, { recursive: true, force: true });
}
