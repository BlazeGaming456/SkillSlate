import { readdir, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import pdf from "pdf-parse";
import { generateText } from "ai";
import { google } from "@ai-sdk/google";

const args = new Set(process.argv.slice(2));
const liveModes = ["--compile", "--gemini", "--all"].some((arg) => args.has(arg));

if (liveModes && !args.has("--confirm-live")) {
  throw new Error("Live tests require --confirm-live; only synthetic resume data is sent.");
}

const results = {
  setup: {
    measuredAt: new Date().toISOString(),
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    cpu: os.cpus()[0]?.model ?? "unknown",
    node: process.version,
  },
};

function percentile(values, fraction) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(fraction * sorted.length) - 1];
}

function latencySummary(values) {
  return {
    successfulRuns: values.length,
    p50Ms: percentile(values, 0.5),
    p95Ms: percentile(values, 0.95),
    minMs: values.length ? Math.min(...values) : null,
    maxMs: values.length ? Math.max(...values) : null,
  };
}

async function measurePdfs() {
  const directory = path.resolve("test/data");
  const entries = await readdir(directory, { withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".pdf"));
  const samples = [];

  for (const entry of files) {
    const filePath = path.join(directory, entry.name);
    const { size } = await stat(filePath);
    try {
      const parsed = await pdf(await readFile(filePath));
      samples.push({ file: path.relative(process.cwd(), filePath), bytes: size, success: true, pages: parsed.numpages, extractedCharacters: parsed.text.length });
    } catch (error) {
      samples.push({ file: path.relative(process.cwd(), filePath), bytes: size, success: false, error: error.name ?? "Error" });
    }
  }

  results.pdfParsing = { filesFound: files.length, successCount: samples.filter((sample) => sample.success).length, samples };
}

const resume = `Alex Morgan\nBackend Software Engineer\nSkills: Java, Python, SQL, REST APIs, PostgreSQL, Docker\nExperience: Built a transaction reconciliation service in Java and PostgreSQL; reduced manual review by automating duplicate detection.\nProjects: Implemented a queue-backed notification API with retries and idempotency.`;
const jobDescription = `Backend Engineering Intern. Required: Java or Python, data structures and algorithms, REST APIs, SQL, PostgreSQL, distributed systems fundamentals, and testing. Build reliable payment services and work with product teams.`;

async function modelText(prompt) {
  const response = await generateText({ model: google("gemini-2.5-flash"), prompt });
  return response.text.trim();
}

async function measureGemini() {
  const scoreRuns = [];
  for (let run = 0; run < 10; run += 1) {
    const started = performance.now();
    const [ats, match] = await Promise.allSettled([
      modelText(`Read the following resume text and give only a single number out of 100 as the ATS score. No explanation, just the number.\nResume: ${resume}`),
      modelText(`Given the following resume and job description(s), rate how well the resume matches the job on a scale of 0-100. Give only the number.\nResume: ${resume}\nJob Description(s): ${jobDescription}`),
    ]);
    scoreRuns.push({
      run: run + 1,
      elapsedMs: Math.round(performance.now() - started),
      ats: ats.status === "fulfilled" ? ats.value : null,
      jobMatch: match.status === "fulfilled" ? match.value : null,
      failures: [ats, match].filter((result) => result.status === "rejected").map((result) => result.reason?.name ?? "Error"),
    });
  }

  const enhancementRuns = [];
  for (let run = 0; run < 10; run += 1) {
    const started = performance.now();
    try {
      const points = ["Built an internal REST API using Java and PostgreSQL."];
      const text = await modelText(`You're an AI resume improver. The given points may belong to Projects. Improve them to be more impactful, clear and achievement-driven. Improve each of the lines and then return as many lines as was given.\nIMPORTANT - Format output as a list, with each point on a new line.\nIMPORTANT - Don't have any other message before or after the text. Only return the answer.\nIMPORTANT - Remove these stars from before and after each line - *   **.\nIMPORTANT - There should be no spaces or stars before or after the text on each line.\nHere are the points:\n${points.map((point, index) => `${index + 1}. ${point}`).join("\n")}`);
      enhancementRuns.push({ run: run + 1, elapsedMs: Math.round(performance.now() - started), success: Boolean(text) });
    } catch (error) {
      enhancementRuns.push({ run: run + 1, elapsedMs: Math.round(performance.now() - started), success: false, error: error.name ?? "Error" });
    }
  }

  const scoreValues = (key) => scoreRuns.map((run) => Number(run[key])).filter(Number.isFinite);
  results.gemini = {
    model: "gemini-2.5-flash",
    scorePromptRuns: scoreRuns,
    atsNumericResults: scoreValues("ats"),
    jobMatchNumericResults: scoreValues("jobMatch"),
    atsDistinctRawOutputs: [...new Set(scoreRuns.map((run) => run.ats).filter(Boolean))],
    jobMatchDistinctRawOutputs: [...new Set(scoreRuns.map((run) => run.jobMatch).filter(Boolean))],
    enhancement: {
      runs: enhancementRuns,
      latency: latencySummary(enhancementRuns.filter((run) => run.success).map((run) => run.elapsedMs)),
      failures: enhancementRuns.filter((run) => !run.success).length,
    },
  };
}

async function measureCompile() {
  const endpoint = process.env.NEXT_PUBLIC_LATEX_COMPILER_URL;
  if (!endpoint) throw new Error("NEXT_PUBLIC_LATEX_COMPILER_URL is not configured.");
  const latex = String.raw`\documentclass[letterpaper,11pt]{article}
\usepackage[margin=0.7in]{geometry}
\begin{document}
\begin{center}{\Large Alex Morgan}\\Backend Software Engineer\\alex@example.test | github.com/alexmorgan\end{center}
\section*{Education}B.S. Computer Science, 2022--2026
\section*{Skills}Java, Python, SQL, PostgreSQL, REST APIs, Docker
\section*{Experience}Built a transaction reconciliation service in Java and PostgreSQL. Automated duplicate detection and manual review workflows.\
Designed and tested REST APIs with idempotent request handling and structured error responses.
\section*{Projects}Implemented a queue-backed notification API with retries and delivery tracking.
\end{document}`;

  async function oneCompile() {
    const started = performance.now();
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: latex, compiler: "pdflatex" }),
        signal: AbortSignal.timeout(60_000),
      });
      const contentType = response.headers.get("content-type") ?? "";
      const body = await response.arrayBuffer();
      const elapsedMs = Math.round(performance.now() - started);
      return { elapsedMs, success: response.ok && contentType.includes("application/pdf"), status: response.status, contentType, outputBytes: body.byteLength };
    } catch (error) {
      return { elapsedMs: Math.round(performance.now() - started), success: false, error: error.name ?? "Error" };
    }
  }

  const sequential = [];
  for (let run = 0; run < 10; run += 1) sequential.push({ run: run + 1, ...(await oneCompile()) });
  const concurrentStarted = performance.now();
  const concurrent = await Promise.all(Array.from({ length: 3 }, async (_, index) => ({ request: index + 1, ...(await oneCompile()) })));
  results.latexCompile = {
    endpointOrigin: new URL(endpoint).origin,
    sequentialRuns: sequential,
    sequentialLatency: latencySummary(sequential.filter((run) => run.success).map((run) => run.elapsedMs)),
    sequentialFailures: sequential.filter((run) => !run.success).length,
    concurrentRequests: 3,
    concurrentWallTimeMs: Math.round(performance.now() - concurrentStarted),
    concurrent,
  };
}

if (args.has("--all") || args.has("--pdf") || args.size === 0) await measurePdfs();
if (args.has("--all") || args.has("--gemini")) await measureGemini();
if (args.has("--all") || args.has("--compile")) await measureCompile();

console.log(JSON.stringify(results, null, 2));
