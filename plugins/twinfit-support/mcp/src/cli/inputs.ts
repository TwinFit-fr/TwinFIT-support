import { createInterface } from "node:readline/promises";

/** Nhost subdomains are lower-case letters and digits (`abcd1234efgh`). */
export function checkSubdomain(value: string): string | null {
  return /^[a-z0-9]{8,40}$/.test(value) ? null : "a Nhost subdomain is 8 to 40 lower-case letters and digits";
}

/** Nhost regions look like `eu-central-1`. */
export function checkRegion(value: string): string | null {
  return /^[a-z]{2}-[a-z]+-\d$/.test(value) ? null : "a Nhost region looks like eu-central-1";
}

/** The answer, or `fallback` when the answer is empty. */
export function withFallback(answer: string, fallback: string | undefined): string {
  return answer.trim() || fallback?.trim() || "";
}

/** One visible line from the terminal; fails when the input ends first (Ctrl-D, closed pipe). */
export async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let answered = false;
  const closed = new Promise<never>((_, reject) =>
    rl.once("close", () => {
      if (!answered) reject(new Error("input ended before an answer"));
    }),
  );
  try {
    const answer = await Promise.race([rl.question(question), closed]);
    answered = true;
    return answer;
  } finally {
    rl.close();
  }
}

/** Asks until `check` accepts the answer (an empty answer takes `current`, shown in brackets). */
export async function askChecked(
  label: string,
  current: string | undefined,
  check: (value: string) => string | null,
): Promise<string> {
  for (;;) {
    const value = withFallback(await ask(current ? `${label} [${current}]: ` : `${label}: `), current);
    const problem = check(value);
    if (!problem) return value;
    console.log(`  ${problem}`);
  }
}

/**
 * One line typed without echo (a token). Falls back to a plain line when stdin is not a terminal
 * (piped input), where there is nothing to hide.
 */
export async function askHidden(question: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) return ask(question);
  process.stdout.write(question);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");
  return new Promise((resolve) => {
    let value = "";
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          stdin.off("data", onData);
          stdin.setRawMode(false);
          stdin.pause();
          process.stdout.write("\n");
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          stdin.setRawMode(false);
          process.stdout.write("\n");
          process.exit(130);
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else if (ch >= " ") value += ch;
      }
    };
    stdin.on("data", onData);
  });
}
