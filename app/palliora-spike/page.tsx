"use client";

/**
 * Stage 1 spike (mirrors palliora-gatekeeper-poc-ui's own Stage 1): does
 * @palliora.org/chainsdk bundle and run in a real browser under Next.js's
 * webpack, not just Vite's rollup/esbuild? Different bundler, different
 * WASM/node-polyfill handling -- a genuinely new unknown, not assumed safe
 * just because it worked once under Vite. Temporary route, removed once
 * this answers GO/NO-GO.
 */
import { useEffect, useState } from "react";

export default function PallioraSpike() {
  const [log, setLog] = useState<string[]>([]);
  const [walletLog, setWalletLog] = useState<string[]>([]);

  useEffect(() => {
    const lines: string[] = [];
    const push = (s: string) => {
      lines.push(s);
      setLog([...lines]);
    };

    (async () => {
      try {
        push("importing @palliora.org/chainsdk...");
        const sdk = await import("@palliora.org/chainsdk");
        push("import OK: " + Object.keys(sdk).slice(0, 5).join(", ") + "...");

        push("init()...");
        sdk.init({
          pallioraWs: "wss://staging.manas-rpc.palliora.org",
          pallioraRpcUrl: "wss://staging.manas-rpc.palliora.org",
          authServiceUrl: "",
          awsRegion: "",
          awsS3Bucket: "",
        });
        push("init OK");

        push("getApi()...");
        const api = await sdk.getApi();
        const header = await api!.rpc.chain.getHeader();
        push("getApi OK, block #" + header.number.toString());

        push("generateRandomBytes()...");
        const bytes = sdk.generateRandomBytes(32);
        push("WASM crypto OK, " + bytes.length + " random bytes");

        push("ALL CHECKS PASSED");
      } catch (err: any) {
        push("FAILED: " + (err?.stack || err?.message || String(err)));
      }
    })();
  }, []);

  async function onConnectWallet() {
    const lines: string[] = [];
    const push = (s: string) => {
      lines.push(s);
      setWalletLog([...lines]);
    };
    try {
      push("importing wallet module...");
      const { connectMetaMaskAndDerive, fetchBalance } = await import(
        "./../palliora/wallet"
      );
      push("connecting + deriving (2 signature prompts)...");
      const identity = await connectMetaMaskAndDerive();
      push("wallet address: " + identity.walletAddress);
      push("signer address: " + identity.signer.address);
      push("encAccount address: " + identity.encAccount.address);

      push("fetching balance...");
      const balance = await fetchBalance(identity.signer.address);
      push("balance: " + balance.formatted);

      push("WALLET CHECKS PASSED");
    } catch (err: any) {
      push("FAILED: " + (err?.stack || err?.message || String(err)));
    }
  }

  return (
    <div style={{ padding: 20, fontFamily: "monospace" }}>
      <pre style={{ whiteSpace: "pre-wrap" }}>{log.join("\n")}</pre>
      <hr />
      <button id="connect-wallet-btn" onClick={onConnectWallet}>
        Connect Wallet
      </button>
      <pre style={{ whiteSpace: "pre-wrap" }}>{walletLog.join("\n")}</pre>
    </div>
  );
}
