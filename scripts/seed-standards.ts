/**
 * One-time seed: load lib/california-grade-4.json into public.standards with
 * text-embedding-3-small embeddings, so standards alignment can become a
 * vector lookup (match_standards) instead of shipping the whole catalog in
 * every prompt.
 *
 * Run:   npx tsx scripts/seed-standards.ts            (writes to Supabase)
 *        npx tsx scripts/seed-standards.ts --dry-run  (no network; prints rows)
 *
 * Env (from the shell, .env.local, or .env):
 *   NEXT_PUBLIC_SUPABASE_URL or SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY   service role, never the publishable key:
 *                               global rows (teacher_id IS NULL) are not
 *                               writable through RLS
 *   OPENAI_API_KEY
 *
 * Safe to re-run. Writes go through the upsert_global_standards RPC, which
 * handles the partial unique index (jurisdiction, framework, code) WHERE
 * teacher_id IS NULL atomically and never overwrites an existing embedding
 * with a null one.
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { californiaStandards } from "../lib/teacher-catalog";

const JURISDICTION = "CA";
const GRADE = "4";
const EMBEDDING_MODEL = "text-embedding-3-small";
const EMBEDDING_DIMS = 1536;
const EMBED_BATCH = 100;
const UPSERT_BATCH = 200;
const VERIFY_PHRASE = "adding fractions with unlike denominators";

type Row = {
  jurisdiction: string;
  framework: string;
  subject: string;
  grade: string;
  code: string;
  short_label: string;
  description: string;
  domain: string;
  cluster: string;
  embedding?: string;
};

type UpsertResult = { standard_code: string; action: "inserted" | "updated" };

function loadDotEnv() {
  for (const name of [".env.local", ".env"]) {
    const path = resolve(process.cwd(), name);
    if (!existsSync(path)) continue;
    for (const line of readFileSync(path, "utf8").split("\n")) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match || line.trim().startsWith("#")) continue;
      const value = match[2].replace(/^["']|["']$/g, "");
      if (process.env[match[1]] === undefined) process.env[match[1]] = value;
    }
  }
}

function buildRows(): Row[] {
  const seen = new Set<string>();
  const rows: Row[] = [];
  for (const record of californiaStandards) {
    const code = record.officialCode || record.code;
    if (!code || seen.has(code)) continue;
    seen.add(code);
    rows.push({
      jurisdiction: JURISDICTION,
      framework: record.framework,
      subject: record.subject,
      grade: GRADE,
      code,
      short_label: record.title,
      description: record.wording || record.summary,
      domain: record.domain || "",
      cluster: record.cluster || "",
    });
  }
  return rows;
}

function embeddingText(row: Row) {
  return `${row.code} ${row.short_label} ${row.description} ${row.domain} ${row.cluster}`
    .replace(/\s+/g, " ")
    .trim();
}

function toPgVector(values: number[]) {
  return "[" + values.join(",") + "]";
}

async function embed(inputs: string[], apiKey: string): Promise<number[][]> {
  const out: number[][] = [];
  for (let start = 0; start < inputs.length; start += EMBED_BATCH) {
    const batch = inputs.slice(start, start + EMBED_BATCH);
    const response = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: batch }),
    });
    if (!response.ok)
      throw new Error(
        `Embedding request failed (${response.status}): ${(await response.text()).slice(0, 300)}`,
      );
    const data = (await response.json()) as {
      data: { index: number; embedding: number[] }[];
    };
    const ordered = [...data.data].sort((a, b) => a.index - b.index);
    if (ordered.length !== batch.length)
      throw new Error(
        `Embedding batch returned ${ordered.length} vectors for ${batch.length} inputs`,
      );
    for (const item of ordered) {
      if (item.embedding.length !== EMBEDDING_DIMS)
        throw new Error(
          `Expected ${EMBEDDING_DIMS}-dim embedding, got ${item.embedding.length}`,
        );
      out.push(item.embedding);
    }
  }
  return out;
}

async function main() {
  loadDotEnv();
  const dryRun = process.argv.includes("--dry-run");
  const rows = buildRows();
  const bySubject = rows.reduce<Record<string, number>>((acc, row) => {
    acc[row.subject] = (acc[row.subject] || 0) + 1;
    return acc;
  }, {});
  console.log(
    `Prepared ${rows.length} global rows for ${JURISDICTION} grade ${GRADE}:`,
    bySubject,
  );

  if (dryRun) {
    console.log("Dry run. Sample row:", rows[0]);
    console.log("Sample embedding text:", embeddingText(rows[0]));
    return;
  }

  const supabaseUrl =
    process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  const missing = [
    !supabaseUrl && "NEXT_PUBLIC_SUPABASE_URL",
    !serviceKey && "SUPABASE_SERVICE_ROLE_KEY",
    !openaiKey && "OPENAI_API_KEY",
  ].filter(Boolean);
  if (missing.length) {
    console.error("Missing environment variables:", missing.join(", "));
    process.exit(1);
  }
  const supabase = createClient(supabaseUrl!, serviceKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { "x-app-release": "1" } }, // lib/app-release.ts
  });

  const failures: { code: string; step: string; error: string }[] = [];

  // 1. Embeddings first, 100 inputs per request, so each row is written once
  //    with its vector. If embedding fails, rows still upsert without one.
  let embedded = 0;
  try {
    const vectors = await embed(rows.map(embeddingText), openaiKey!);
    rows.forEach((row, index) => {
      row.embedding = toPgVector(vectors[index]);
    });
    embedded = rows.length;
  } catch (error) {
    failures.push({
      code: "*",
      step: "embedding",
      error: error instanceof Error ? error.message : String(error),
    });
  }

  // 2. Upsert rows and vectors together, ~200 per RPC call.
  const tally = { inserted: 0, updated: 0 };
  for (let start = 0; start < rows.length; start += UPSERT_BATCH) {
    const batch = rows.slice(start, start + UPSERT_BATCH);
    const { data, error } = await supabase.rpc("upsert_global_standards", {
      p_rows: batch,
    });
    if (error) {
      // Retry one row at a time so a single bad row does not sink the batch
      // and the failing code can be reported.
      for (const row of batch) {
        const single = await supabase.rpc("upsert_global_standards", {
          p_rows: [row],
        });
        if (single.error)
          failures.push({ code: row.code, step: "upsert", error: single.error.message });
        else
          for (const result of (single.data || []) as UpsertResult[])
            tally[result.action]++;
      }
      continue;
    }
    for (const result of (data || []) as UpsertResult[]) tally[result.action]++;
  }

  // 3. Report from the database, not from local counters.
  const { count: withEmbeddings } = await supabase
    .from("standards")
    .select("id", { count: "exact", head: true })
    .eq("jurisdiction", JURISDICTION)
    .eq("grade", GRADE)
    .is("teacher_id", null)
    .not("embedding", "is", null);

  console.log("");
  console.log(`Rows inserted:        ${tally.inserted}`);
  console.log(`Rows updated:         ${tally.updated}`);
  console.log(`Embeddings generated: ${embedded}`);
  console.log(
    `Rows with embeddings: ${withEmbeddings ?? "unknown"} (global ${JURISDICTION} grade ${GRADE} rows in the table)`,
  );
  if (failures.length) {
    console.log(`Failures:             ${failures.length}`);
    for (const failure of failures)
      console.log(`  - ${failure.code} [${failure.step}]: ${failure.error}`);
  } else console.log("Failures:             0");

  // 4. Verify with a vector lookup.
  const [probe] = await embed([VERIFY_PHRASE], openaiKey!);
  const { data: matches, error: matchError } = await supabase.rpc(
    "match_standards",
    {
      p_embedding: toPgVector(probe),
      p_jurisdiction: JURISDICTION,
      p_grade: GRADE,
      p_limit: 5,
    },
  );
  if (matchError) throw matchError;
  console.log("");
  console.log(`Top 5 for "${VERIFY_PHRASE}":`);
  for (const match of matches || [])
    console.log(
      `  ${String(match.code).padEnd(10)} ${Number(match.similarity).toFixed(4)}  ${match.short_label}`,
    );
  const top = matches?.[0]?.code as string | undefined;
  console.log(
    top?.startsWith("4.NF")
      ? `PASS: top hit ${top} is a 4.NF standard.`
      : `WARN: top hit is ${top ?? "none"}, expected a 4.NF standard.`,
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
