import puppeteer from "puppeteer";

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
page.setDefaultTimeout(0);
page.on("console", (msg) => console.log(`[console] ${msg.text()}`));
page.on("pageerror", (err) => console.log(`[pageerror] ${err}`));

await page.evaluateOnNewDocument(() => {
  window.ethereum = {
    request: async ({ method }) => {
      if (method === "eth_requestAccounts") return ["0x000000000000000000000000000000000000AA"];
      if (method === "personal_sign") return "0x" + "cd".repeat(65);
      throw new Error("unexpected method " + method);
    },
  };
});

await page.goto("http://127.0.0.1:4500/", { waitUntil: "networkidle0" });

console.log(">>> Clicking Connect Wallet in sidebar");
await page.waitForSelector(".palliora-connect-wallet-btn");
await page.click(".palliora-connect-wallet-btn");

await page.waitForFunction(
  () => document.querySelector(".palliora-connect-wallet-btn")?.getAttribute("disabled") !== null,
  { timeout: 30000 },
);
const walletButtonLabel = await page.evaluate(
  () => document.querySelector(".palliora-connect-wallet-btn")?.innerText,
);
console.log(">>> Wallet button now reads:", JSON.stringify(walletButtonLabel));
if (!/0x00.*AA/i.test(walletButtonLabel ?? "")) {
  throw new Error("FAILED: wallet button did not update to the derived address after connecting");
}

console.log(">>> Opening model selector");
await page.waitForSelector('[class*="chat-input-action"]');
// Each ChatAction renders its own leaf element whose textContent is exactly
// its label; the wrapping "chat-input-actions" (plural) container also
// matches [class*="chat-input-action"] and its textContent is the
// concatenation of every action label, so match on the START of a trimmed
// string, not a substring-contains, to avoid grabbing that container
// (the model-picker action's label is just the current model name, e.g.
// "gpt-4o-mini").
const modelActionHandle = await page.evaluateHandle(() => {
  const candidates = Array.from(document.querySelectorAll('[class*="chat-input-action"]'));
  return (
    candidates.find((el) => /^(gpt|claude|gemini|qwen|deepseek|llama|palliora)/i.test((el.textContent || "").trim())) ?? null
  );
});
if (!modelActionHandle || (await modelActionHandle.evaluate((el) => el === null))) {
  throw new Error("FAILED: could not locate the model-picker chat action");
}
await modelActionHandle.asElement().click();

// The dropdown is ui-lib.tsx's Selector, whose rows compile to
// "ui-lib_list-item__<hash>" -- not "selector-item" (that class exists in
// source but isn't what actually renders for this list).
await page.waitForSelector('[class*="list-item"]', { timeout: 10000 });
const modelItems = await page.evaluate(() =>
  Array.from(document.querySelectorAll('[class*="list-item"]')).map((el) => el.textContent),
);
console.log(">>> Model picker items (first 40):", modelItems.slice(0, 40));
const pallioraItems = modelItems.filter((t) => t && t.includes("Palliora"));
console.log(">>> Palliora entries found:", pallioraItems);
if (pallioraItems.length === 0) {
  throw new Error("FAILED: no Palliora models found in the model picker");
}

console.log("PROVIDER CHECKS PASSED");
await browser.close();
