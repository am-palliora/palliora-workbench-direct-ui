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
await new Promise((r) => setTimeout(r, 1000));

console.log(">>> Connecting wallet");
await page.waitForSelector(".palliora-connect-wallet-btn");
await page.click(".palliora-connect-wallet-btn");
await page.waitForFunction(
  () => document.querySelector(".palliora-connect-wallet-btn")?.getAttribute("disabled") !== null,
  { timeout: 30000 },
);
console.log(">>> Wallet connected:", await page.evaluate(() => document.querySelector(".palliora-connect-wallet-btn")?.innerText));

console.log(">>> Selecting qwen3:0.6b (Palliora)");
const modelActionHandle = await page.evaluateHandle(() => {
  const candidates = Array.from(document.querySelectorAll('[class*="chat-input-action"]'));
  return candidates.find((el) => /^(gpt|claude|gemini|qwen|deepseek|llama|palliora)/i.test((el.textContent || "").trim())) ?? null;
});
await modelActionHandle.asElement().click();
await page.waitForSelector('[class*="list-item"]');
const itemHandle = await page.evaluateHandle(() => {
  const items = Array.from(document.querySelectorAll('[class*="list-item"]'));
  return items.find((el) => el.textContent?.includes("qwen3:0.6b (Palliora)")) ?? null;
});
await itemHandle.asElement().click();
await new Promise((r) => setTimeout(r, 500));

console.log(">>> Typing message and sending");
await page.waitForSelector("textarea");
await page.type("textarea", "Reply with exactly: PALLIORA_UI_OK");
await page.keyboard.press("Enter");

console.log(">>> Waiting for a real on-chain response (this talks to live staging chain, can take a while)");
// Poll the LAST message bubble specifically -- the user's own echoed
// message also contains "PALLIORA_UI_OK" literally, so checking
// document.body text as a whole gives a false positive the instant the
// message is sent, before any real chain round-trip has happened.
const deadline = Date.now() + 360000;
let lastSeen = "";
while (Date.now() < deadline) {
  const last = await page.evaluate(() => {
    const bubbles = Array.from(document.querySelectorAll('[class*="markdown-body"]'));
    return bubbles.length ? bubbles[bubbles.length - 1].textContent : "";
  });
  if (last !== lastSeen) {
    console.log(">>> progress:", JSON.stringify(last));
    lastSeen = last;
  }
  if (last && (last.includes("PALLIORA_UI_OK") || /fail/i.test(last) || /error/i.test(last))) break;
  await new Promise((r) => setTimeout(r, 3000));
}

const finalText = await page.evaluate(() => document.body.innerText);
console.log("=== FINAL PAGE TEXT (first 2000 chars) ===");
console.log(finalText.slice(0, 2000));

const lastBubbleText = await page.evaluate(() => {
  const bubbles = Array.from(document.querySelectorAll('[class*="markdown-body"]'));
  return bubbles.length ? bubbles[bubbles.length - 1].textContent : null;
});
console.log(">>> Last assistant bubble:", JSON.stringify(lastBubbleText));

if (lastBubbleText && lastBubbleText.includes("PALLIORA_UI_OK")) {
  console.log("UI CHAT CHECKS PASSED");
} else {
  console.log("UI CHAT CHECKS FAILED");
}

await browser.close();
