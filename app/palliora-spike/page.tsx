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
  const [chatLog, setChatLog] = useState<string[]>([]);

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

  async function onRunNativeChat() {
    const lines: string[] = [];
    const push = (s: string) => {
      lines.push(s);
      setChatLog([...lines]);
    };
    try {
      push("importing modules...");
      const sdk = await import("@palliora.org/chainsdk");
      const { deriveIdentity } = await import("./../palliora/wallet");
      const { runChat } = await import("./../palliora/runChat");
      const { loadSettings } = await import("./../palliora/settings");

      // signer = chainsdk's dev //Bob keypair (real balance on staging,
      // the same account palliora-workbench-adapter falls back to as its
      // own default funder) -- wallet derivation is already proven
      // separately by the Connect Wallet check above; this test exists to
      // prove the PORTED compute/tool-dispatch logic itself bundles and
      // runs correctly under webpack, which needs a FUNDED signer, not a
      // fresh unfunded wallet-derived one.
      push("getKeyring() for a funded dev signer...");
      const keyring = await sdk.getKeyring();
      const signer = keyring.getPairs()[0];
      push("signer address: " + signer.address);

      // encAccount only needs to be a valid keypair for result decryption,
      // not funded -- deriving it the normal wallet way (against a fixed
      // fake signature, same trick the Connect Wallet check uses) is fine.
      const fakeProvider = {
        request: async ({ method }: { method: string }) => {
          if (method === "personal_sign") return "0x" + "ab".repeat(65);
          throw new Error("unexpected method " + method);
        },
      };
      const identity = await deriveIdentity(
        fakeProvider,
        signer.address,
        "metamask",
      );
      push("encAccount address: " + identity.encAccount.address);

      push("running a real native-model chat turn (qwen3:0.6b)...");
      const result = await runChat({
        signer,
        encAccount: identity.encAccount,
        model: "qwen3:0.6b",
        messages: [
          { role: "user", content: "Reply with exactly: PALLIORA_SPIKE_OK" },
        ],
        settings: loadSettings(),
        onProgress: push,
      });
      push("content: " + result.content);
      push("turnRecords: " + JSON.stringify(result.turnRecords, null, 2));

      push("CHAT CHECKS PASSED");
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
      <hr />
      <button id="run-native-chat-btn" onClick={onRunNativeChat}>
        Run Native Chat
      </button>
      <pre style={{ whiteSpace: "pre-wrap" }}>{chatLog.join("\n")}</pre>
    </div>
  );
}
