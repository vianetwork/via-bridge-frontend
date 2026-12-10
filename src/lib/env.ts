import { z } from "zod";
import { BitcoinNetwork } from "../services/bitcoin/types";

// Hosts no deployed build may call: RFC 2606 and RFC 6761 reserved names, loopback and unspecified addresses.
const RESERVED_HOST = /(^|\.)(invalid|example|test|localhost|example\.(com|net|org))\.?$|^(127\.|0\.0\.0\.0$|\[::1?\]$|\[::ffff:)/;

// abort: refinements below read only string that already parsed as http(s) URL.
const httpUrl = (name: string) => z.url({ protocol: /^https?$/, abort: true, error: `${name} must be an http or https URL` });
const publicUrl = (name: string) => httpUrl(name).refine((url) => !RESERVED_HOST.test(new URL(url).hostname), {
    error: `${name} is a local or placeholder host: only regtest and \`npm run build:smoke\` accept it`,
});

/** `script` is npm script running build: `build:smoke` accepts fixtures, `build:deploy` refuses regtest. */
export const envSchema = (script?: string) => {
    const smoke = script === "build:smoke";
    const deployedUrl = smoke ? httpUrl : publicUrl;
    const shared = {
        NEXT_PUBLIC_ENABLE_FAUCET: z.preprocess(
            (val) => val === "true" || val === true,
            z.boolean(),
        ),
        // Reown documents no ID format: letters and digits only refuses spaces and template text such as YOUR_PROJECT_ID.
        NEXT_PUBLIC_WALLETCONNECT_ID: z.string().trim().min(1, { error: "Missing WalletConnect Project ID", abort: true })
            .regex(/^[0-9a-z]+$/i, { error: "NEXT_PUBLIC_WALLETCONNECT_ID must be letters and digits: copy it from dashboard.reown.com" })
            .refine(
                (id) => smoke || id.toLowerCase() !== "placeholder",
                { error: "NEXT_PUBLIC_WALLETCONNECT_ID is a placeholder: only `npm run build:smoke` accepts it" },
            ),
    };
    return z.discriminatedUnion("NEXT_PUBLIC_NETWORK", [
        z.object({
            NEXT_PUBLIC_NETWORK: z.literal(BitcoinNetwork.TESTNET),
            NEXT_PUBLIC_API_URL: deployedUrl("NEXT_PUBLIC_API_URL"),
            NEXT_PUBLIC_FEE_ESTIMATION_URL: deployedUrl("NEXT_PUBLIC_FEE_ESTIMATION_URL").optional(),
            ...shared,
        }),
        z.object({
            // Regtest is local development: its services run on this machine and are never published.
            NEXT_PUBLIC_NETWORK: z.literal(BitcoinNetwork.REGTEST).refine(() => script !== "build:deploy", {
                error: "NEXT_PUBLIC_NETWORK must be testnet4 to deploy or preview: regtest builds stay local",
            }),
            NEXT_PUBLIC_API_URL: httpUrl("NEXT_PUBLIC_API_URL"),
            NEXT_PUBLIC_FEE_ESTIMATION_URL: httpUrl("NEXT_PUBLIC_FEE_ESTIMATION_URL").optional(),
            ...shared,
        }),
    ], { error: "NEXT_PUBLIC_NETWORK must be testnet4 or regtest: Via mainnet has no deployed chain or bridge address yet" });
};

export const env = () => {
    // next.config.ts inlines BUILD_SCRIPT from npm: no shell or .env value changes build kind.
    const parsed = envSchema(process.env.BUILD_SCRIPT).safeParse({
        NEXT_PUBLIC_NETWORK: process.env.NEXT_PUBLIC_NETWORK,
        NEXT_PUBLIC_ENABLE_FAUCET: process.env.NEXT_PUBLIC_ENABLE_FAUCET,
        NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
        // Empty means unset, as in src/services/endpoints.ts, which then derives it from API URL.
        NEXT_PUBLIC_FEE_ESTIMATION_URL: process.env.NEXT_PUBLIC_FEE_ESTIMATION_URL || undefined,
        NEXT_PUBLIC_WALLETCONNECT_ID: process.env.NEXT_PUBLIC_WALLETCONNECT_ID,
    });

    if (!parsed.success) {
        throw new Error("Invalid client env: " + z.prettifyError(parsed.error));
    }

    return parsed.data;
};
