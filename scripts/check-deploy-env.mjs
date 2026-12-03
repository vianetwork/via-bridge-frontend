// Blocks npm run deploy for builds that must not reach users. Reads env like next build does.
// 1. Placeholder values from AGENTS.md gates pass src/lib/env.ts validation but break live site.
// 2. Only testnet4 is deployable: regtest resolves testnet4 routes (src/lib/env.ts already rejects mainnet).
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), false);

const DEPLOYABLE_NETWORKS = ["testnet4"];
const problems = [];

const network = process.env.NEXT_PUBLIC_NETWORK;
if (!DEPLOYABLE_NETWORKS.includes(network)) {
  problems.push(`NEXT_PUBLIC_NETWORK=${network}: only ${DEPLOYABLE_NETWORKS.join(", ")} is deployable`);
}

const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";
let apiHost = "";
try {
  apiHost = new URL(apiUrl).hostname;
} catch {
  problems.push("NEXT_PUBLIC_API_URL is not a valid URL");
}
if (/(^|\.)(invalid|example|localhost)$|^example\.|^127\.|^0\.0\.0\.0$/.test(apiHost)) {
  problems.push(`NEXT_PUBLIC_API_URL host ${apiHost} is a placeholder or local address`);
}

if (/^(placeholder|changeme|test)?$/i.test(process.env.NEXT_PUBLIC_WALLETCONNECT_ID ?? "")) {
  problems.push("NEXT_PUBLIC_WALLETCONNECT_ID is empty or a placeholder");
}

if (problems.length > 0) {
  console.error(`check-deploy-env: refusing to deploy\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("check-deploy-env: ok");
