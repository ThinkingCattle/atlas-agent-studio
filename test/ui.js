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
  const editors = page.locator(".fields textarea");
  assert.equal(await editors.count(), 2);
  const rules = "核对业务范围。\n禁止更改订单。";
  const persona = "你是客服助手。";
  const coreField = page.getByLabel("核心能力与规则配置");
  const systemField = page.getByLabel("系统提示词");
  await coreField.fill(rules);
  await systemField.fill(persona);
  assert.equal(await editors.nth(0).inputValue(), rules);
  assert.equal(await editors.nth(1).inputValue(), persona);
  await page.locator(".prompt-preview summary").click();
  assert.equal(
    await page.locator(".prompt-preview pre").textContent(),
    rules + "\n\n" + persona,
  );
  await click("保存");
  await page.locator(".saved").getByText("已保存").waitFor();
  await page.reload();
  await wait("开始调试 Atlas-Agent");
  assert.equal(await coreField.inputValue(), rules);
  assert.equal(await systemField.inputValue(), persona);

  await click("工作流");
  const node = (type) => page.locator('[data-kind="' + type + '"]');
  await node("script").waitFor();
  const move = async (source, target) => {
    await page.mouse.move(
      source.x + source.width / 2,
      source.y + source.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      target.x + target.width / 2,
      target.y + target.height / 2,
      { steps: 12 },
    );
    await page.mouse.up();
  };
  // Wait for the initial viewport animation to finish before pointer gestures.
  await page.waitForFunction(() =>
    document
      .querySelector(".react-flow__viewport")
      ?.style.transform.includes("scale"),
  );
  await page.waitForTimeout(320);
  const box = await node("script").boundingBox();
  await move(box, { ...box, y: box.y - 115 });
  assert.ok((await node("script").boundingBox()).y < box.y - 75);
  await move(
    await node("start").locator(".source").boundingBox(),
    await node("tool").locator(".target").boundingBox(),
  );
  await page.locator(".wf-inspector").waitFor();
  assert.equal(
    await page.locator(".wf-node").nth(1).getAttribute("data-kind"),
    "tool",
  );
  await click("撤销");
  await click("保存");
  await page.locator(".saved").getByText("已保存").waitFor();
  await page.reload();
  await node("script").waitFor();
  await page.waitForTimeout(350);
  assert.ok(
    (await node("script").boundingBox()).y <
      (await node("start").boundingBox()).y - 70,
  );
  await click("新建工作流");
  await page.locator(".modal input").first().fill("flow2");
  await click("创建并打开画布");
  await page.waitForFunction(
    () => document.querySelector(".wf-switch select").value === "flow2",
  );
  await page.locator(".wf-edge-label button").last().click();
  await page.locator(".wf-picker").getByText("条件分支").click();
  await click("在「条件成立」中添加");
  await page.locator(".wf-picker").getByText("循环").click();
  await click("在「循环体」中添加");
  await page.locator(".wf-picker").getByText("JS 脚本").click();
  await page.getByLabel("节点标识").fill("line");
  await page.getByLabel("输入路径").fill("$start.query");
  await page
    .locator(".wf-inspector textarea.code")
    .fill("return input + index;");
  await click("完成");
  await click("保存");
  await page.locator(".saved").getByText("已保存").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok((await page.locator(".wf-stage").boundingBox()).height > 300);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page
    .locator("nav")
    .getByRole("button", { name: "工具", exact: true })
    .click();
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
  const agent = unpack(data).agents[0];
  assert.equal(agent.coreRules, rules);
  assert.equal(agent.systemPrompt, persona);
  assert.ok(agent.useTools.includes("tool2"));
  assert.ok(agent.workflows[0].layout["steps.0"].y < -70);
  assert.equal(
    agent.workflows[1].steps[1].then[0].body[0].code,
    "return input + index;",
  );
  await click("资产包管理");
  await page.locator("input[type=file]").setInputFiles({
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
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByLabel("当前工程").selectOption("Atlas43Lab");
  await click("能力与策略");
  await wait("单轮预算");
  await page.getByLabel("显示名称").fill("对账验证");
  await click("保存");
  await page.locator(".saved").getByText("已保存").waitFor();
  await click("运行中心");
  await page.getByPlaceholder("版本说明").fill("能力调整前");
  await click("创建快照");
  await wait("当前内容");
  await click("能力与策略");
  await page.getByLabel("显示名称").fill("另一个名称");
  await click("保存");
  await page.locator(".saved").getByText("已保存").waitFor();
  await click("运行中心");
  await click("恢复");
  await wait("开始调试 EnterpriseCare43");
  await click("单期直达");
  await click("创建并运行");
  await page.locator(".trace-meta").waitFor({ timeout: 135000 });
  assert.match(await page.locator(".result").innerText(), /215\.77/);
  const trace = (await page.locator(".trace-meta").innerText()).match(
    /Trace ID\s+([\w-]+)/,
  )[1];
  await click("运行中心");
  await page.getByPlaceholder("输入批跑报告中的 Trace ID").fill(trace);
  await click("查看轨迹");
  await page.locator(".trace-meta").waitFor();
  await click("能力与策略");
  assert.equal(await page.getByLabel("显示名称").inputValue(), "对账验证");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  assert.deepEqual(errors, []);
  console.log(
    "UI passed: workflow, tool, assignment, ZIP roundtrip, Q&A, mobile run, policy edit, restore, receipt and trace search",
  );
} finally {
  await browser?.close();
  app.kill();
  await rm(dir, { recursive: true, force: true });
}
