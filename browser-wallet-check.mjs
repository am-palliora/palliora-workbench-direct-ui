import puppeteer from "puppeteer";

const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
page.setDefaultTimeout(0);
page.on("console", (msg) => console.log(`[console] ${msg.text()}`));
page.on("pageerror", (err) => console.log(`[pageerror] ${err}`));

// Fake MetaMask: fixed fake address + fixed fake signature regardless of
// message. createAccount(DERIVED) only hashes the signature bytes -- it
// never verifies cryptographic validity against the address -- so this is
// sufficient to exercise the real derivation + a real on-chain balance
// fetch end to end (confirmed first in palliora-gatekeeper-poc-ui).
await page.evaluateOnNewDocument(() => {
  window.ethereum = {
    request: async ({ method }) => {
      if (method === "eth_requestAccounts") return ["0x000000000000000000000000000000000000AA"];
      if (method === "personal_sign") return "0x" + "cd".repeat(65);
      throw new Error("unexpected method " + method);
    },
  };
});

await page.goto("http://127.0.0.1:4500/palliora-spike", { waitUntil: "networkidle0" });
await page.waitForFunction(
  () => document.body.innerText.includes("ALL CHECKS PASSED") || document.body.innerText.includes("FAILED"),
  { timeout: 60000 },
);
console.log(">>> Stage 1 done, clicking Connect Wallet");
await page.click("#connect-wallet-btn");
await page.waitForFunction(
  () => document.body.innerText.includes("WALLET CHECKS PASSED") || document.body.innerText.includes("FAILED: "),
  { timeout: 60000 },
);

console.log("=== RESULT ===");
console.log(await page.evaluate(() => document.body.innerText));
await browser.close();
