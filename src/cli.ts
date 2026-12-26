import { config as loadEnv } from "dotenv";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { formatReviewComment } from "./format-comment.ts";
import { reviewDiff, type ReviewInput, type ReviewRun } from "./review-agent.ts";

export const MISSING_API_KEY_MESSAGE =
  "Missing OPENROUTER_API_KEY. Set the OpenRouter key in the environment or in a .env file (do not commit it). In GitHub Actions the secret is named OPENROUTER_API_KEY. Without a key the review does not run.";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));

export function loadLocalEnv(cwd = process.cwd()): void {
  loadEnv({ path: resolve(cwd, ".env") });
  loadEnv({ path: resolve(packageRoot, ".env") });
}

export function redactSecrets(message: string, secrets: readonly string[]): string {
  let redacted = message;
  for (const secret of secrets) {
    if (secret.length < 8) continue;
    redacted = redacted.split(secret).join("[redacted]");
  }
  return redacted;
}

export interface CliIo {
  env: NodeJS.ProcessEnv;
  argv: string[];
  stdin: string;
  stdout: (chunk: string) => void;
  stderr: (chunk: string) => void;
  review?: (input: ReviewInput, stderr: (line: string) => void) => Promise<ReviewRun>;
}

function flagValue(argv: string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  if (index === -1) return undefined;
  return argv[index + 1];
}

export function resolveDiffText(input: { argv: string[]; stdin: string; env: NodeJS.ProcessEnv }): {
  diff: string;
  source: string;
} {
  const fromFlag = flagValue(input.argv, "--diff");
  const positional = input.argv.filter((arg) => !arg.startsWith("-"));
  const fromEnv = input.env.REVIEW_DIFF_PATH;
  const path = fromFlag ?? fromEnv ?? positional[0];
  if (path !== undefined && path.length > 0) {
    return { diff: readFileSync(path, "utf8"), source: path };
  }
  const stdin = input.stdin.trim();
  if (stdin.length > 0) return { diff: input.stdin, source: "stdin" };
  const sample = resolve(packageRoot, "fixtures/clean-pass.diff");
  return { diff: readFileSync(sample, "utf8"), source: sample };
}

export async function runReviewCli(io: CliIo): Promise<number> {
  const apiKey = io.env.OPENROUTER_API_KEY?.trim() ?? "";
  if (apiKey.length === 0) {
    io.stderr(`${MISSING_API_KEY_MESSAGE}\n`);
    return 2;
  }

  let resolved: { diff: string; source: string };
  try {
    resolved = resolveDiffText(io);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`${redactSecrets(message, [apiKey])}\n`);
    return 1;
  }

  if (resolved.diff.trim().length === 0) {
    io.stderr("Empty diff. The model was not called.\n");
    return 1;
  }

  if (resolved.source.endsWith("clean-pass.diff") && !io.env.REVIEW_DIFF_PATH && !flagValue(io.argv, "--diff")) {
    io.stderr(`No diff on stdin. Using the sample diff: ${resolved.source}\n`);
  }

  const review = io.review ?? reviewDiff;
  try {
    const run = await review(
      {
        diff: resolved.diff,
        title: io.env.REVIEW_PR_TITLE,
        body: io.env.REVIEW_PR_BODY,
        model: io.env.REVIEW_MODEL,
        rubricPath: io.env.REVIEW_RUBRIC_PATH,
      },
      io.stderr,
    );
    const comment = formatReviewComment(run);
    io.stdout(`${JSON.stringify(run.review, null, 2)}\n`);
    if (io.env.REVIEW_OUT) {
      writeFileSync(io.env.REVIEW_OUT, `${JSON.stringify({ review: run.review, metrics: run.metrics }, null, 2)}\n`);
    }
    if (io.env.REVIEW_COMMENT_OUT) {
      writeFileSync(io.env.REVIEW_COMMENT_OUT, comment);
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`${redactSecrets(message, [apiKey])}\n`);
    return 1;
  }
}

const isEntry = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntry) {
  loadLocalEnv();
  const code = await runReviewCli({
    env: process.env,
    argv: process.argv.slice(2),
    stdin: await readStdin(),
    stdout: (chunk) => {
      process.stdout.write(chunk);
    },
    stderr: (chunk) => {
      process.stderr.write(chunk);
    },
  });
  process.exitCode = code;
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return "";
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8");
}
