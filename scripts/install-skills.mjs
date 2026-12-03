// Installs repo-scoped agent skills at latest upstream version. npm runs this after every install.
// Skipped when CI is set (Workers Builds sets CI=true): builds never need agent skills.
// Failed fetch only warns: offline installs succeed.
import { execFileSync } from "node:child_process";

if (process.env.CI) process.exit(0);

const AGENTS = ["claude-code", "codex", "pi", "antigravity-cli", "universal"];
const SKILLS = {
  "GoogleChrome/modern-web-guidance": ["modern-web-guidance"],
  "vercel-labs/konsistent": ["konsistent-config", "konsistent-fix-violations"],
  "kucherenko/jscpd": ["jscpd", "dry-refactoring"],
};

for (const [source, skills] of Object.entries(SKILLS)) {
  try {
    execFileSync("npx", ["-y", "skills@latest", "add", source, "-s", ...skills, "-a", ...AGENTS, "-y", "-q"], {
      stdio: "inherit",
    });
  } catch {
    console.warn(`install-skills: could not fetch ${source}. Agents work without it until the next npm install.`);
  }
}
