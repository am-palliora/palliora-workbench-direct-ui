import puppeteer from "puppeteer";

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
page.setDefaultTimeout(0);
page.on("console", (msg) => console.log(`[console] ${msg.text()}`));
page.on("pageerror", (err) => console.log(`[pageerror] ${err}`));

await page.goto("http://127.0.0.1:4500/palliora-spike", { waitUntil: "networkidle0" });
await page.waitForFunction(
  () => document.body.innerText.includes("ALL CHECKS PASSED") || document.body.innerText.includes("FAILED"),
  { timeout: 60000 },
);
console.log(">>> Stage 1 done, clicking Run Native Chat");
await page.click("#run-native-chat-btn");
await page.waitForFunction(
  () => document.body.innerText.includes("CHAT CHECKS PASSED") || document.body.innerText.includes("FAILED: "),
  { timeout: 15 * 60 * 1000 },
);

console.log("=== RESULT ===");
console.log(await page.evaluate(() => document.body.innerText));
await browser.close();
