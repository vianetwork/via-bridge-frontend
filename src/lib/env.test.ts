import { describe, expect, it } from "vitest";
import { envSchema } from "./env";

const real = {
  NEXT_PUBLIC_NETWORK: "testnet4",
  NEXT_PUBLIC_API_URL: "https://api.testnet.vianetwork.xyz",
  NEXT_PUBLIC_WALLETCONNECT_ID: "0123456789abcdef0123456789abcdef",
};
const fixtures = {
  ...real,
  NEXT_PUBLIC_API_URL: "https://api.example.invalid",
  NEXT_PUBLIC_WALLETCONNECT_ID: "placeholder",
};
const LOCAL_URLS = [
  "http://localhost:5050",
  "http://127.0.0.1:5050",
  "http://[::1]:5050",
  "http://api.localhost:5050",
  "http://[::ffff:127.0.0.1]:5050",
];
const issues = (values: object, script?: string) =>
  envSchema(script)
    .safeParse(values)
    .error?.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) ?? [];
const apiUrl = (NEXT_PUBLIC_API_URL: unknown, NEXT_PUBLIC_NETWORK = "testnet4") =>
  issues({ ...real, NEXT_PUBLIC_NETWORK, NEXT_PUBLIC_API_URL });

describe("envSchema", () => {
  it("accepts a real configuration and reads the faucet flag", () => {
    expect(envSchema().parse({ ...real, NEXT_PUBLIC_ENABLE_FAUCET: "true" })).toMatchObject({
      NEXT_PUBLIC_NETWORK: "testnet4",
      NEXT_PUBLIC_ENABLE_FAUCET: true,
    });
  });

  it("refuses mainnet and says why", () => {
    expect(issues({ ...real, NEXT_PUBLIC_NETWORK: "mainnet" })).toEqual([
      expect.stringContaining("Via mainnet"),
    ]);
  });

  it("refuses the smoke fixtures in a regular build", () => {
    expect(issues(fixtures)).toEqual([
      expect.stringContaining("NEXT_PUBLIC_API_URL is a local or placeholder host"),
      expect.stringContaining("NEXT_PUBLIC_WALLETCONNECT_ID is a placeholder"),
    ]);
  });

  it("accepts the smoke fixtures in a smoke build, but still not mainnet", () => {
    expect(issues(fixtures, "build:smoke")).toEqual([]);
    expect(issues({ ...fixtures, NEXT_PUBLIC_NETWORK: "mainnet" }, "build:smoke")).toHaveLength(1);
  });

  it.each(LOCAL_URLS)(
    "accepts the local API URL %s on regtest and refuses it on testnet4",
    (url) => {
      expect(apiUrl(url, "regtest")).toEqual([]);
      expect(apiUrl(url)).toEqual([expect.stringContaining("local or placeholder host")]);
    },
  );

  it.each([
    "https://example.com",
    "https://api.example.org/v1",
    "https://bridge.test",
    "http://0.0.0.0:3050",
  ])("refuses the reserved host %s on testnet4", (url) =>
    expect(apiUrl(url)).toEqual([expect.stringContaining("local or placeholder host")]),
  );

  it.each(["not-a-url", "ftp://api.testnet.vianetwork.xyz", undefined])(
    "reports %s as an invalid API URL without echoing it",
    (url) => {
      const [issue, ...rest] = apiUrl(url);
      expect(rest).toEqual([]);
      expect(issue).toMatch(/^NEXT_PUBLIC_API_URL: /);
      expect(issue).not.toContain(String(url));
    },
  );

  it.each(["", "   "])("refuses the blank WalletConnect id %j", (id) => {
    expect(issues({ ...real, NEXT_PUBLIC_WALLETCONNECT_ID: id })).toEqual([
      expect.stringContaining("Missing WalletConnect Project ID"),
    ]);
  });

  it.each(["YOUR_PROJECT_ID", "{YOUR_PROJECT_ID}", "<project-id>", "...", "abc def"])(
    "refuses the template WalletConnect id %s, also in a smoke build",
    (id) => {
      for (const script of [undefined, "build:smoke"]) {
        expect(issues({ ...real, NEXT_PUBLIC_WALLETCONNECT_ID: id }, script)).toEqual([
          expect.stringContaining("must be letters and digits"),
        ]);
      }
    },
  );

  it("refuses the placeholder WalletConnect id in any letter case outside a smoke build", () => {
    expect(issues({ ...real, NEXT_PUBLIC_WALLETCONNECT_ID: "PLACEHOLDER" })).toEqual([
      expect.stringContaining("is a placeholder"),
    ]);
  });

  it("trims the WalletConnect id", () => {
    expect(
      envSchema().parse({ ...real, NEXT_PUBLIC_WALLETCONNECT_ID: " abc123 \n" })
        .NEXT_PUBLIC_WALLETCONNECT_ID,
    ).toBe("abc123");
  });

  it("checks the fee URL like the API URL, and leaves it unset when absent", () => {
    const feeUrl = (
      NEXT_PUBLIC_FEE_ESTIMATION_URL: string,
      NEXT_PUBLIC_NETWORK = "testnet4",
      script?: string,
    ) => issues({ ...real, NEXT_PUBLIC_NETWORK, NEXT_PUBLIC_FEE_ESTIMATION_URL }, script);
    expect(feeUrl(LOCAL_URLS[0])).toEqual([
      expect.stringMatching(/^NEXT_PUBLIC_FEE_ESTIMATION_URL: .*local or placeholder host/),
    ]);
    expect(feeUrl("not-a-url")).toEqual([
      expect.stringContaining("NEXT_PUBLIC_FEE_ESTIMATION_URL must be an http or https URL"),
    ]);
    expect(feeUrl(LOCAL_URLS[0], "regtest")).toEqual([]);
    expect(feeUrl("https://fees.example.invalid", "testnet4", "build:smoke")).toEqual([]);
    expect(feeUrl("https://fees.testnet.vianetwork.xyz")).toEqual([]);
    expect(envSchema().parse(real)).not.toHaveProperty("NEXT_PUBLIC_FEE_ESTIMATION_URL");
  });

  it("refuses a regtest build on the deploy path and accepts testnet4 there", () => {
    const regtest = { ...real, NEXT_PUBLIC_NETWORK: "regtest", NEXT_PUBLIC_API_URL: LOCAL_URLS[0] };
    expect(issues(regtest, "build:deploy")).toEqual([
      expect.stringContaining("must be testnet4 to deploy"),
    ]);
    expect(issues(real, "build:deploy")).toEqual([]);
    expect(issues(fixtures, "build:deploy")).toHaveLength(2);
  });
});
