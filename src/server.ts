import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, realpath, stat } from "node:fs/promises";
import {
  delimiter,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { formatAuditReport } from "./audit/report.js";
import { auditRepository } from "./audit/scanner.js";
import { formatAggregateReport } from "./aggregate/report.js";
import { aggregateQualityGates } from "./aggregate/runner.js";
import { aggregateReportSchema } from "./aggregate/schema.js";
import { formatContractValidationReport } from "./contracts/report.js";
import { contractValidationReportSchema } from "./contracts/schema.js";
import { validateProductContract } from "./contracts/validator.js";
import { evaluateInterfaceComparison } from "./comparison/evaluator.js";
import {
  loadComparisonMethodology,
  loadComparisonReview,
} from "./comparison/loader.js";
import { formatComparisonReport } from "./comparison/report.js";
import { comparisonReportSchema } from "./comparison/schema.js";
import { evaluateCorpusBenchmark } from "./corpus/evaluator.js";
import { formatCorpusReport } from "./corpus/report.js";
import { corpusReportSchema } from "./corpus/schema.js";
import { evaluateKnowledgeQuality } from "./knowledge-quality/evaluator.js";
import { formatKnowledgeQualityReport } from "./knowledge-quality/report.js";
import { knowledgeQualityReportSchema } from "./knowledge-quality/schema.js";
import { qualifySourceRemoval } from "./source-removal/evaluator.js";
import { formatSourceRemovalQualificationReport } from "./source-removal/report.js";
import { sourceRemovalQualificationReportSchema } from "./source-removal/schema.js";
import { loadDesignDeliverable } from "./design-intelligence/loader.js";
import { formatDesignDeliverableReport } from "./design-intelligence/report.js";
import { designDeliverableReportSchema } from "./design-intelligence/schema.js";
import { validateDesignDeliverable } from "./design-intelligence/validator.js";
import { compileDesignPlan } from "./design-plan/compiler.js";
import {
  reconcileDesignPlan,
  planReconciliationReportSchema,
  retrieveDecisionRuleReport,
  decisionRuleRetrievalReportSchema,
} from "./design-plan/reconciliation.js";
import { createHandoff, formatHandoff } from "./handoff/compiler.js";
import { handoffSchema } from "./handoff/schema.js";
import { formatDesignPlan } from "./design-plan/report.js";
import { designPlanSchema } from "./design-plan/schema.js";
import { formatQualityGateReport } from "./quality-gate/report.js";
import { runQualityGate } from "./quality-gate/runner.js";
import { qualityGateReportSchema } from "./quality-gate/schema.js";
import { PRODUCT_ID, VERSION } from "./product.js";
import { loadProductDesignBrief } from "./product-brief/loader.js";
import { formatProductBriefReport } from "./product-brief/report.js";
import { productBriefReportSchema } from "./product-brief/schema.js";
import { validateProductDesignBrief } from "./product-brief/validator.js";
import { listPortfolioProjectsForMcp, readPortfolioReportForMcp } from "./portfolio/mcp.js";
import { loadCompiledAuthority } from "./authority/loader.js";
import { formatAuthorityCompilationReport } from "./authority/report.js";
import type { CompiledAuthority } from "./authority/schema.js";
import { formatKnowledgeSearchReport } from "./retrieval/report.js";
import { loadDesignEngineeringModel } from "./model/loader.js";
import { formatModelValidationReport } from "./model/report.js";
import { validateDesignEngineeringModel } from "./model/validator.js";
import {
  knowledgeSearchInputSchema,
  knowledgeSearchReportSchema,
} from "./retrieval/schema.js";
import {
  buildKnowledgeIndex,
  searchKnowledge,
  type KnowledgeIndex,
} from "./retrieval/search.js";
import { evaluateHeuristicReview } from "./heuristics/evaluator.js";
import { loadHeuristicReview } from "./heuristics/loader.js";
import { formatHeuristicReviewReport } from "./heuristics/report.js";
import { heuristicReviewReportSchema } from "./heuristics/schema.js";
import { loadInformationDesignContract } from "./information-design/loader.js";
import { formatInformationDesignReport } from "./information-design/report.js";
import { informationDesignReportSchema } from "./information-design/schema.js";
import { validateInformationDesignContract } from "./information-design/validator.js";
import { loadInterfaceTrustContract } from "./interface-trust/loader.js";
import { formatInterfaceTrustReport } from "./interface-trust/report.js";
import { interfaceTrustReportSchema } from "./interface-trust/schema.js";
import { validateInterfaceTrustContract } from "./interface-trust/validator.js";
import {
  runtimeJourneySchema,
  runtimeExpectedNetworkSchema,
  runtimeReportSchema,
  runtimeViewportSchema,
} from "./runtime/schema.js";
import { formatRuntimeReport } from "./runtime/report.js";
import { validateRuntimeUrl } from "./runtime/policy.js";
import { verifyUiRuntime } from "./runtime/verifier.js";
import { evaluateShadowCutover } from "./shadow/evaluator.js";
import { shadowEvaluationSchema } from "./shadow/schema.js";
import { DecisionLibrary } from "./decision-library/library.js";
import { RuleRetriever, decisionQuerySchema, decisionSearchSchema } from "./decision-library/retrieval.js";
import { DecisionEngine } from "./decision-library/engine.js";
import { DecisionReportSchema } from "./decision-library/schema.js";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MODULE_DIRECTORY = dirname(fileURLToPath(import.meta.url));

type KnowledgeArea = {
  directory: string;
  label: string;
  excludedDirectories?: readonly string[];
};

function findProjectRoot(startDirectory: string): string {
  let currentDirectory = resolve(startDirectory);

  while (true) {
    if (
      existsSync(join(currentDirectory, "package.json")) &&
      existsSync(join(currentDirectory, "knowledge-base"))
    ) {
      return currentDirectory;
    }

    const parentDirectory = dirname(currentDirectory);
    if (parentDirectory === currentDirectory) {
      throw new Error("Could not locate the ZtotheZ Design Engineering project root");
    }

    currentDirectory = parentDirectory;
  }
}

function resolveProjectRoot(): string {
  const configuredRoot = process.env.ZTOTHEZ_DESIGN_ENGINEERING_ROOT?.trim();
  return findProjectRoot(configuredRoot ? resolve(configuredRoot) : MODULE_DIRECTORY);
}

const PROJECT_ROOT = resolveProjectRoot();
const KNOWLEDGE_BASE_ROOT = join(PROJECT_ROOT, "knowledge-base");
const BENCHMARK_ROOT = join(KNOWLEDGE_BASE_ROOT, "benchmarks");
const CORPUS_ROOT = join(BENCHMARK_ROOT, "corpus");
const KNOWLEDGE_QUALITY_ROOT = join(BENCHMARK_ROOT, "knowledge-quality");
const SOURCE_REMOVAL_ROOT = join(BENCHMARK_ROOT, "source-removal");
const DESIGN_INTELLIGENCE_ROOT = join(KNOWLEDGE_BASE_ROOT, "design-intelligence");
const RETRIEVAL_SCOPE_PATH = join(KNOWLEDGE_BASE_ROOT, "retrieval-scope.yaml");
let knowledgeIndexPromise: Promise<KnowledgeIndex> | undefined;
let compiledAuthorityPromise: Promise<CompiledAuthority> | undefined;

function getCompiledAuthority(): Promise<CompiledAuthority> {
  compiledAuthorityPromise ??= loadCompiledAuthority("model/compiled-authority.json", PROJECT_ROOT).catch(
    (error: unknown) => {
      compiledAuthorityPromise = undefined;
      throw error;
    },
  );
  return compiledAuthorityPromise;
}

async function getKnowledgeIndex(): Promise<KnowledgeIndex> {
  knowledgeIndexPromise ??= getCompiledAuthority()
    .then((authority) => buildKnowledgeIndex(PROJECT_ROOT, RETRIEVAL_SCOPE_PATH, authority))
    .catch((error: unknown) => {
      knowledgeIndexPromise = undefined;
      throw error;
    });
  return knowledgeIndexPromise;
}

const knowledgeAreas = {
  architecture: {
    directory: join(KNOWLEDGE_BASE_ROOT, "maintained", "architecture"),
    label: "architecture",
  },
  designIntelligence: {
    directory: DESIGN_INTELLIGENCE_ROOT,
    label: "design intelligence",
  },
  figmaAndSystems: {
    directory: DESIGN_INTELLIGENCE_ROOT,
    label: "Figma and design systems",
  },
  uxPatterns: {
    directory: join(KNOWLEDGE_BASE_ROOT, "maintained", "product-patterns"),
    label: "dashboard and UX patterns",
  },
  usabilityEvaluation: {
    directory: join(KNOWLEDGE_BASE_ROOT, "usability-evaluation"),
    label: "usability evaluation",
    excludedDirectories: ["sources"],
  },
} satisfies Record<string, KnowledgeArea>;

const fileInputSchema = {
  file: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .optional()
    .describe(
      "Repository-relative Markdown filename within this knowledge area. Omit to list available files.",
    ),
};

function isPathContained(baseDirectory: string, candidatePath: string): boolean {
  const relation = relative(baseDirectory, candidatePath);
  return (
    relation === "" ||
    (!relation.startsWith(`..${sep}`) && relation !== ".." && !isAbsolute(relation))
  );
}

function isExcludedKnowledgePath(
  area: KnowledgeArea,
  baseDirectory: string,
  candidatePath: string,
): boolean {
  const firstSegment = relative(baseDirectory, candidatePath).split(sep)[0] ?? "";
  return area.excludedDirectories?.includes(firstSegment) ?? false;
}

async function listMarkdownFiles(
  area: KnowledgeArea,
  currentDirectory = area.directory,
): Promise<string[]> {
  const entries = await readdir(currentDirectory, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const entryPath = join(currentDirectory, entry.name);

    if (entry.isDirectory()) {
      const relativeDirectory = relative(area.directory, entryPath).split(sep);
      if (area.excludedDirectories?.includes(relativeDirectory[0] ?? "")) continue;
      files.push(...(await listMarkdownFiles(area, entryPath)));
      continue;
    }

    if (entry.isFile() && extname(entry.name).toLowerCase() === ".md") {
      files.push(relative(area.directory, entryPath).split(sep).join("/"));
    }
  }

  return files.sort((left, right) => left.localeCompare(right));
}

async function readKnowledgeArea(area: KnowledgeArea, requestedFile?: string): Promise<string> {
  const baseDirectory = await realpath(area.directory);
  const compiledAuthority = await getCompiledAuthority();
  const exactReadPaths = new Set(compiledAuthority.knowledge.exactReadDocuments.map((document) => document.path));
  const exactFilesInArea = compiledAuthority.knowledge.exactReadDocuments
    .map((document) => {
      const absolutePath = resolve(PROJECT_ROOT, document.path);
      if (!isPathContained(baseDirectory, absolutePath)) return undefined;
      if (isExcludedKnowledgePath(area, baseDirectory, absolutePath)) return undefined;
      return relative(baseDirectory, absolutePath).split(sep).join("/");
    })
    .filter((file): file is string => file !== undefined)
    .sort((left, right) => left.localeCompare(right));

  if (requestedFile === undefined) {
    const files = exactFilesInArea;
    const listing = files.length > 0 ? files.map((file) => `- ${file}`).join("\n") : "- No Markdown files found.";

    return `Available files in ${area.label}:\n${listing}`;
  }

  if (requestedFile.includes("\0")) {
    throw new Error("The requested filename contains an invalid null byte");
  }

  if (isAbsolute(requestedFile) || extname(requestedFile).toLowerCase() !== ".md") {
    throw new Error("Provide a relative Markdown filename ending in .md");
  }

  const candidatePath = resolve(baseDirectory, requestedFile);
  if (!isPathContained(baseDirectory, candidatePath)) {
    throw new Error("The requested file is outside the permitted knowledge area");
  }
  if (isExcludedKnowledgePath(area, baseDirectory, candidatePath)) {
    throw new Error("The requested file is excluded from the distributable knowledge area");
  }

  let resolvedFile: string;
  try {
    resolvedFile = await realpath(candidatePath);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      throw new Error(`Knowledge file not found: ${requestedFile}`);
    }
    throw error;
  }

  if (!isPathContained(baseDirectory, resolvedFile)) {
    throw new Error("The requested file resolves outside the permitted knowledge area");
  }
  if (isExcludedKnowledgePath(area, baseDirectory, resolvedFile)) {
    throw new Error("The requested file resolves inside an excluded knowledge area");
  }

  const fileStats = await stat(resolvedFile);
  if (!fileStats.isFile()) {
    throw new Error("The requested path is not a regular file");
  }

  if (fileStats.size > MAX_FILE_BYTES) {
    throw new Error(`Knowledge file exceeds the ${MAX_FILE_BYTES}-byte read limit`);
  }

  const content = await readFile(resolvedFile, "utf8");
  const sourcePath = relative(PROJECT_ROOT, resolvedFile).split(sep).join("/");
  if (!exactReadPaths.has(sourcePath)) {
    throw new Error("The requested file is outside the compiled authority exact-read boundary");
  }
  return `Source: ${sourcePath}\n\n${content}`;
}

async function resolveBenchmarkContract(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0") || isAbsolute(requestedFile)) {
    throw new Error("Provide a repository-relative benchmark contract path");
  }
  if (!/\.ya?ml$/i.test(requestedFile)) {
    throw new Error("Benchmark contracts must end in .yaml or .yml");
  }
  const benchmarkRoot = await realpath(BENCHMARK_ROOT);
  const candidate = resolve(benchmarkRoot, requestedFile);
  if (!isPathContained(benchmarkRoot, candidate)) {
    throw new Error("The requested contract is outside the benchmark directory");
  }
  const resolvedFile = await realpath(candidate);
  if (!isPathContained(benchmarkRoot, resolvedFile)) {
    throw new Error("The requested contract resolves outside the benchmark directory");
  }
  const fileStats = await stat(resolvedFile);
  if (!fileStats.isFile() || fileStats.size > MAX_FILE_BYTES) {
    throw new Error("The requested contract is unavailable or exceeds the file-size limit");
  }
  return resolvedFile;
}

async function resolveCorpusManifest(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0") || isAbsolute(requestedFile)) {
    throw new Error("Provide a path relative to the maintained corpus directory");
  }
  if (!/\.(?:json|ya?ml)$/i.test(requestedFile)) {
    throw new Error("Corpus manifests must end in .json, .yaml, or .yml");
  }
  const corpusRoot = await realpath(CORPUS_ROOT);
  const candidate = resolve(corpusRoot, requestedFile);
  if (!isPathContained(corpusRoot, candidate)) {
    throw new Error("The requested corpus manifest is outside the maintained corpus directory");
  }
  const resolvedFile = await realpath(candidate);
  if (!isPathContained(corpusRoot, resolvedFile)) {
    throw new Error("The requested corpus manifest resolves outside the maintained corpus directory");
  }
  const fileStats = await stat(resolvedFile);
  if (!fileStats.isFile() || fileStats.size > MAX_FILE_BYTES) {
    throw new Error("The requested corpus manifest is unavailable or exceeds the file-size limit");
  }
  return resolvedFile;
}

async function resolveKnowledgeQualityManifest(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0") || isAbsolute(requestedFile)) {
    throw new Error("Provide a path relative to the maintained knowledge-quality benchmark directory");
  }
  if (!/\.(?:json|ya?ml)$/i.test(requestedFile)) {
    throw new Error("Knowledge-quality manifests must end in .json, .yaml, or .yml");
  }
  const benchmarkRoot = await realpath(KNOWLEDGE_QUALITY_ROOT);
  const candidate = resolve(benchmarkRoot, requestedFile);
  if (!isPathContained(benchmarkRoot, candidate)) {
    throw new Error("The requested knowledge-quality manifest is outside the maintained benchmark directory");
  }
  const resolvedFile = await realpath(candidate);
  if (!isPathContained(benchmarkRoot, resolvedFile)) {
    throw new Error("The requested knowledge-quality manifest resolves outside the maintained benchmark directory");
  }
  const fileStats = await stat(resolvedFile);
  if (!fileStats.isFile() || fileStats.size > MAX_FILE_BYTES) {
    throw new Error("The requested knowledge-quality manifest is unavailable or exceeds the file-size limit");
  }
  return resolvedFile;
}

async function resolveSourceRemovalManifest(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0") || isAbsolute(requestedFile)) {
    throw new Error("Provide a path relative to the maintained source-removal benchmark directory");
  }
  if (!/\.(?:json|ya?ml)$/i.test(requestedFile)) {
    throw new Error("Source-removal manifests must end in .json, .yaml, or .yml");
  }
  const benchmarkRoot = await realpath(SOURCE_REMOVAL_ROOT);
  const candidate = resolve(benchmarkRoot, requestedFile);
  if (!isPathContained(benchmarkRoot, candidate)) {
    throw new Error("The requested source-removal manifest is outside the maintained benchmark directory");
  }
  const resolvedFile = await realpath(candidate);
  if (!isPathContained(benchmarkRoot, resolvedFile)) {
    throw new Error("The requested source-removal manifest resolves outside the maintained benchmark directory");
  }
  const fileStats = await stat(resolvedFile);
  if (!fileStats.isFile() || fileStats.size > MAX_FILE_BYTES) {
    throw new Error("The requested source-removal manifest is unavailable or exceeds the file-size limit");
  }
  return resolvedFile;
}

async function resolveBenchmarkAttestations(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0") || isAbsolute(requestedFile)) {
    throw new Error("Provide a repository-relative benchmark attestation path");
  }
  if (!/\.(?:json|ya?ml)$/i.test(requestedFile)) {
    throw new Error("Attestations must end in .json, .yaml, or .yml");
  }
  const benchmarkRoot = await realpath(BENCHMARK_ROOT);
  const candidate = resolve(benchmarkRoot, requestedFile);
  if (!isPathContained(benchmarkRoot, candidate)) {
    throw new Error("The requested attestations are outside the benchmark directory");
  }
  const resolvedFile = await realpath(candidate);
  if (!isPathContained(benchmarkRoot, resolvedFile)) {
    throw new Error("The requested attestations resolve outside the benchmark directory");
  }
  const fileStats = await stat(resolvedFile);
  if (!fileStats.isFile() || fileStats.size > MAX_FILE_BYTES) {
    throw new Error("The requested attestations are unavailable or exceed the file-size limit");
  }
  return resolvedFile;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "An unknown file-reading error occurred";
}

async function configuredAuditRoots(): Promise<string[]> {
  const configuredRoots = process.env.ZTOTHEZ_DESIGN_AUDIT_ROOTS?.split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const roots = configuredRoots?.length ? configuredRoots : [PROJECT_ROOT];
  const resolvedRoots: string[] = [];

  for (const root of roots) {
    const resolvedRoot = await realpath(resolve(root));
    const rootStats = await stat(resolvedRoot);
    if (!rootStats.isDirectory()) {
      throw new Error(`Configured audit root is not a directory: ${root}`);
    }
    resolvedRoots.push(resolvedRoot);
  }

  return resolvedRoots;
}

async function resolveAllowedAuditTarget(requestedTarget: string): Promise<string> {
  if (requestedTarget.includes("\0")) {
    throw new Error("The audit target contains an invalid null byte");
  }

  const roots = await configuredAuditRoots();
  const candidates = isAbsolute(requestedTarget)
    ? [requestedTarget]
    : roots.map((root) => resolve(root, requestedTarget));

  for (const candidate of candidates) {
    let resolvedCandidate: string;
    try {
      resolvedCandidate = await realpath(candidate);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        continue;
      }
      throw error;
    }

    if (roots.some((root) => isPathContained(root, resolvedCandidate))) {
      const candidateStats = await stat(resolvedCandidate);
      if (!candidateStats.isDirectory()) {
        throw new Error("Audit target must be a directory");
      }
      return resolvedCandidate;
    }
  }

  throw new Error(
    "Audit target is unavailable or outside ZTOTHEZ_DESIGN_AUDIT_ROOTS. Configure explicit allowed roots before scanning external repositories.",
  );
}

async function configuredHeuristicReviewRoots(): Promise<string[]> {
  const configuredRoots = process.env.ZTOTHEZ_DESIGN_HEURISTIC_REVIEW_ROOTS?.split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const roots = configuredRoots?.length ? configuredRoots : [PROJECT_ROOT];
  const resolvedRoots: string[] = [];
  for (const root of roots) {
    const resolvedRoot = await realpath(resolve(root));
    if (!(await stat(resolvedRoot)).isDirectory()) {
      throw new Error(`Configured heuristic review root is not a directory: ${root}`);
    }
    resolvedRoots.push(resolvedRoot);
  }
  return resolvedRoots;
}

async function configuredComparisonRoots(): Promise<string[]> {
  const configuredRoots = process.env.ZTOTHEZ_DESIGN_COMPARISON_ROOTS?.split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const roots = configuredRoots?.length ? configuredRoots : [PROJECT_ROOT];
  const resolvedRoots: string[] = [];
  for (const root of roots) {
    const resolvedRoot = await realpath(resolve(root));
    if (!(await stat(resolvedRoot)).isDirectory()) {
      throw new Error(`Configured comparison root is not a directory: ${root}`);
    }
    resolvedRoots.push(resolvedRoot);
  }
  return resolvedRoots;
}

async function resolveAllowedComparisonFile(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0")) {
    throw new Error("The comparison path contains an invalid null byte");
  }
  if (!/\.(?:json|ya?ml)$/i.test(requestedFile)) {
    throw new Error("Comparison files must end in .json, .yaml, or .yml");
  }

  const roots = await configuredComparisonRoots();
  const candidates = isAbsolute(requestedFile)
    ? [requestedFile]
    : roots.map((root) => resolve(root, requestedFile));

  for (const candidate of candidates) {
    let resolvedCandidate: string;
    try {
      resolvedCandidate = await realpath(candidate);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
    if (!roots.some((root) => isPathContained(root, resolvedCandidate))) continue;
    const fileStats = await stat(resolvedCandidate);
    if (!fileStats.isFile()) throw new Error("Comparison path must be a regular file");
    if (fileStats.size > MAX_FILE_BYTES) {
      throw new Error(`Comparison file exceeds the ${MAX_FILE_BYTES}-byte read limit`);
    }
    return resolvedCandidate;
  }

  throw new Error(
    "Comparison file is unavailable or outside ZTOTHEZ_DESIGN_COMPARISON_ROOTS. Configure explicit allowed roots before reading external comparison artifacts.",
  );
}

async function configuredDesignDeliverableRoots(): Promise<string[]> {
  const configuredRoots = process.env.ZTOTHEZ_DESIGN_DELIVERABLE_ROOTS?.split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const roots = configuredRoots?.length ? configuredRoots : [PROJECT_ROOT];
  const resolvedRoots: string[] = [];
  for (const root of roots) {
    const resolvedRoot = await realpath(resolve(root));
    if (!(await stat(resolvedRoot)).isDirectory()) {
      throw new Error(`Configured design deliverable root is not a directory: ${root}`);
    }
    resolvedRoots.push(resolvedRoot);
  }
  return resolvedRoots;
}

async function configuredInterfaceTrustRoots(): Promise<string[]> {
  const configuredRoots = process.env.ZTOTHEZ_DESIGN_TRUST_ROOTS?.split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const roots = configuredRoots?.length ? configuredRoots : [PROJECT_ROOT];
  const resolvedRoots: string[] = [];
  for (const root of roots) {
    const resolvedRoot = await realpath(resolve(root));
    if (!(await stat(resolvedRoot)).isDirectory()) {
      throw new Error(`Configured interface trust root is not a directory: ${root}`);
    }
    resolvedRoots.push(resolvedRoot);
  }
  return resolvedRoots;
}

async function configuredInformationDesignRoots(): Promise<string[]> {
  const configuredRoots = process.env.ZTOTHEZ_DESIGN_INFORMATION_ROOTS?.split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const roots = configuredRoots?.length ? configuredRoots : [PROJECT_ROOT];
  const resolvedRoots: string[] = [];
  for (const root of roots) {
    const resolvedRoot = await realpath(resolve(root));
    if (!(await stat(resolvedRoot)).isDirectory()) {
      throw new Error(`Configured information-design root is not a directory: ${root}`);
    }
    resolvedRoots.push(resolvedRoot);
  }
  return resolvedRoots;
}

async function configuredProductBriefRoots(): Promise<string[]> {
  const configuredRoots = process.env.ZTOTHEZ_DESIGN_BRIEF_ROOTS?.split(delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const roots = configuredRoots?.length ? configuredRoots : [PROJECT_ROOT];
  const resolvedRoots: string[] = [];
  for (const root of roots) {
    const resolvedRoot = await realpath(resolve(root));
    if (!(await stat(resolvedRoot)).isDirectory()) {
      throw new Error(`Configured product design brief root is not a directory: ${root}`);
    }
    resolvedRoots.push(resolvedRoot);
  }
  return resolvedRoots;
}

async function resolveAllowedProductDesignBrief(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0")) {
    throw new Error("The product design brief path contains an invalid null byte");
  }
  if (!/\.(?:json|ya?ml)$/i.test(requestedFile)) {
    throw new Error("Product design briefs must end in .json, .yaml, or .yml");
  }

  const roots = await configuredProductBriefRoots();
  const candidates = isAbsolute(requestedFile)
    ? [requestedFile]
    : roots.map((root) => resolve(root, requestedFile));

  for (const candidate of candidates) {
    let resolvedCandidate: string;
    try {
      resolvedCandidate = await realpath(candidate);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
    if (!roots.some((root) => isPathContained(root, resolvedCandidate))) continue;
    const fileStats = await stat(resolvedCandidate);
    if (!fileStats.isFile()) throw new Error("Product design brief path must be a regular file");
    if (fileStats.size > MAX_FILE_BYTES) {
      throw new Error(`Product design brief exceeds the ${MAX_FILE_BYTES}-byte read limit`);
    }
    return resolvedCandidate;
  }

  throw new Error(
    "Product design brief is unavailable or outside ZTOTHEZ_DESIGN_BRIEF_ROOTS. Configure explicit allowed roots before reading external briefs.",
  );
}

async function resolveAllowedInformationDesignContract(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0")) {
    throw new Error("The information-design path contains an invalid null byte");
  }
  if (!/\.(?:json|ya?ml)$/i.test(requestedFile)) {
    throw new Error("Information-design contracts must end in .json, .yaml, or .yml");
  }

  const roots = await configuredInformationDesignRoots();
  const candidates = isAbsolute(requestedFile)
    ? [requestedFile]
    : roots.map((root) => resolve(root, requestedFile));

  for (const candidate of candidates) {
    let resolvedCandidate: string;
    try {
      resolvedCandidate = await realpath(candidate);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
    if (!roots.some((root) => isPathContained(root, resolvedCandidate))) continue;
    const fileStats = await stat(resolvedCandidate);
    if (!fileStats.isFile()) throw new Error("Information-design path must be a regular file");
    if (fileStats.size > MAX_FILE_BYTES) {
      throw new Error(`Information-design contract exceeds the ${MAX_FILE_BYTES}-byte read limit`);
    }
    return resolvedCandidate;
  }

  throw new Error(
    "Information-design contract is unavailable or outside ZTOTHEZ_DESIGN_INFORMATION_ROOTS. Configure explicit allowed roots before reading external contracts.",
  );
}

async function resolveAllowedInterfaceTrustContract(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0")) {
    throw new Error("The interface trust path contains an invalid null byte");
  }
  if (!/\.(?:json|ya?ml)$/i.test(requestedFile)) {
    throw new Error("Interface trust contracts must end in .json, .yaml, or .yml");
  }

  const roots = await configuredInterfaceTrustRoots();
  const candidates = isAbsolute(requestedFile)
    ? [requestedFile]
    : roots.map((root) => resolve(root, requestedFile));

  for (const candidate of candidates) {
    let resolvedCandidate: string;
    try {
      resolvedCandidate = await realpath(candidate);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
    if (!roots.some((root) => isPathContained(root, resolvedCandidate))) continue;
    const fileStats = await stat(resolvedCandidate);
    if (!fileStats.isFile()) throw new Error("Interface trust path must be a regular file");
    if (fileStats.size > MAX_FILE_BYTES) {
      throw new Error(`Interface trust contract exceeds the ${MAX_FILE_BYTES}-byte read limit`);
    }
    return resolvedCandidate;
  }

  throw new Error(
    "Interface trust contract is unavailable or outside ZTOTHEZ_DESIGN_TRUST_ROOTS. Configure explicit allowed roots before reading external contracts.",
  );
}

async function resolveAllowedDesignDeliverable(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0")) {
    throw new Error("The design deliverable path contains an invalid null byte");
  }
  if (!/\.(?:json|ya?ml)$/i.test(requestedFile)) {
    throw new Error("Design deliverable manifests must end in .json, .yaml, or .yml");
  }

  const roots = await configuredDesignDeliverableRoots();
  const candidates = isAbsolute(requestedFile)
    ? [requestedFile]
    : roots.map((root) => resolve(root, requestedFile));

  for (const candidate of candidates) {
    let resolvedCandidate: string;
    try {
      resolvedCandidate = await realpath(candidate);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
    if (!roots.some((root) => isPathContained(root, resolvedCandidate))) continue;
    const fileStats = await stat(resolvedCandidate);
    if (!fileStats.isFile()) throw new Error("Design deliverable path must be a regular file");
    if (fileStats.size > MAX_FILE_BYTES) {
      throw new Error(`Design deliverable exceeds the ${MAX_FILE_BYTES}-byte read limit`);
    }
    return resolvedCandidate;
  }

  throw new Error(
    "Design deliverable is unavailable or outside ZTOTHEZ_DESIGN_DELIVERABLE_ROOTS. Configure explicit allowed roots before reading external manifests.",
  );
}

async function resolveAllowedHeuristicReview(requestedFile: string): Promise<string> {
  if (requestedFile.includes("\0")) {
    throw new Error("The heuristic review path contains an invalid null byte");
  }
  if (!/\.(?:json|ya?ml)$/i.test(requestedFile)) {
    throw new Error("Heuristic reviews must end in .json, .yaml, or .yml");
  }

  const roots = await configuredHeuristicReviewRoots();
  const candidates = isAbsolute(requestedFile)
    ? [requestedFile]
    : roots.map((root) => resolve(root, requestedFile));

  for (const candidate of candidates) {
    let resolvedCandidate: string;
    try {
      resolvedCandidate = await realpath(candidate);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") continue;
      throw error;
    }
    if (!roots.some((root) => isPathContained(root, resolvedCandidate))) continue;
    const fileStats = await stat(resolvedCandidate);
    if (!fileStats.isFile()) throw new Error("Heuristic review path must be a regular file");
    if (fileStats.size > MAX_FILE_BYTES) {
      throw new Error(`Heuristic review exceeds the ${MAX_FILE_BYTES}-byte read limit`);
    }
    return resolvedCandidate;
  }

  throw new Error(
    "Heuristic review is unavailable or outside ZTOTHEZ_DESIGN_HEURISTIC_REVIEW_ROOTS. Configure explicit allowed roots before reading external review artifacts.",
  );
}

function isAllowedRuntimeUrl(value: string): boolean {
  const url = validateRuntimeUrl(value);
  const configuredOrigins = process.env.ZTOTHEZ_DESIGN_RUNTIME_ORIGINS?.split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => validateRuntimeUrl(entry).origin);

  if (configuredOrigins?.length) {
    return configuredOrigins.includes(url.origin);
  }

  return ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"].includes(url.hostname);
}

function runtimeOutputName(reportName?: string): string {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const suffix = reportName
    ?.toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
  return suffix ? `${timestamp}-${suffix}` : timestamp;
}

async function createRuntimeOutputDirectory(reportName?: string): Promise<string> {
  const root = resolve(
    process.env.ZTOTHEZ_DESIGN_RUNTIME_OUTPUT_ROOT?.trim() || join(PROJECT_ROOT, ".ztothez-design-runtime"),
  );
  await mkdir(root, { recursive: true });
  const resolvedRoot = await realpath(root);
  const outputDirectory = join(resolvedRoot, runtimeOutputName(reportName));
  await mkdir(outputDirectory, { recursive: false });
  return outputDirectory;
}

async function createQualityGateOutputDirectory(reportName?: string): Promise<string> {
  const root = await qualityGateOutputRoot();
  const outputDirectory = join(root, runtimeOutputName(reportName));
  await mkdir(outputDirectory, { recursive: false });
  return outputDirectory;
}

async function qualityGateOutputRoot(): Promise<string> {
  const root = resolve(
    process.env.ZTOTHEZ_DESIGN_QUALITY_GATE_OUTPUT_ROOT?.trim() || join(PROJECT_ROOT, ".ztothez-design-quality-gate"),
  );
  await mkdir(root, { recursive: true });
  return realpath(root);
}

async function resolveQualityGateReportDirectory(name: string): Promise<string> {
  if (!/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(name)) {
    throw new Error("Report directory names may contain only letters, numbers, dots, underscores, and hyphens");
  }
  const root = await qualityGateOutputRoot();
  const directory = await realpath(join(root, name));
  if (!isPathContained(root, directory) || !(await stat(directory)).isDirectory()) {
    throw new Error(`Quality gate report directory is unavailable: ${name}`);
  }
  return directory;
}

function registerKnowledgeTool(
  name: string,
  description: string,
  area: KnowledgeArea,
): void {
  server.registerTool(
    name,
    {
      title: name,
      description,
      inputSchema: fileInputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async ({ file }) => {
      try {
        const text = await readKnowledgeArea(area, file);
        return {
          content: [{ type: "text" as const, text }],
        };
      } catch (error) {
        const message = errorMessage(error);
        console.error(`[${name}] ${message}`);
        return {
          isError: true,
          content: [{ type: "text" as const, text: message }],
        };
      }
    },
  );
}

export const server = new McpServer({
  name: PRODUCT_ID,
  version: VERSION,
});

server.registerTool(
  "search_design_knowledge",
  {
    title: "Search approved design knowledge",
    description:
      "Runs deterministic BM25 retrieval over the explicit approved knowledge scope. Returns ranked source paths, section excerpts, confidence, and an explicit no-match result. SKILL.md is marked authoritative, and legacy archives or local raw research are never indexed.",
    inputSchema: knowledgeSearchInputSchema.shape,
    outputSchema: knowledgeSearchReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async (input) => {
    try {
      const index = await getKnowledgeIndex();
      const report = searchKnowledge(index, input);
      return {
        content: [{ type: "text" as const, text: formatKnowledgeSearchReport(report) }],
        structuredContent: report,
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[search_design_knowledge] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "get_design_engineering_model",
  {
    title: "Get shadow design engineering model",
    description:
      "Returns the V5 shadow ZtotheZ design-engineering model or its validation report. The model is project-owned structured authority-in-progress, remains non-authoritative until V5 qualification, and never reads private research or removed sources.",
    inputSchema: {
      view: z
        .enum(["summary", "validation", "full"])
        .default("summary")
        .describe("Return a compact summary, the validation report, or the full shadow model."),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ view }) => {
    try {
      const model = await loadDesignEngineeringModel(
        "model/ztothez-design-engineering-model.json",
        PROJECT_ROOT,
      );
      const report = await validateDesignEngineeringModel(model, PROJECT_ROOT);
      const summary = {
        version: model.version,
        product: model.product,
        authority: model.authority,
        lifecycle: model.lifecycle,
        cutoverStatus: model.cutoverStatus,
        entityCount: report.entityCount,
        relationshipCount: report.relationshipCount,
        conflictCount: report.conflictCount,
        decisionTraceCount: report.decisionTraceCount,
        categoryCoverage: report.categoryCoverage,
        validationStatus: report.status,
        findingCount: report.findingCount,
      };
      const structuredContent =
        view === "full" ? { summary, model, validation: report } :
          view === "validation" ? report :
            summary;
      const text =
        view === "full" ? JSON.stringify(structuredContent, null, 2) :
          view === "validation" ? formatModelValidationReport(report) :
            [
              "# ZtotheZ Design Engineering Model",
              "",
              `- Version: ${summary.version}`,
              `- Lifecycle: ${summary.lifecycle}`,
              `- Cutover: ${summary.cutoverStatus}`,
              `- Validation: ${summary.validationStatus}`,
              `- Entities: ${summary.entityCount}`,
              `- Relationships: ${summary.relationshipCount}`,
              `- Conflicts: ${summary.conflictCount}`,
              `- Decision traces: ${summary.decisionTraceCount}`,
              "",
              "This model is in shadow mode. `SKILL.md` remains the workflow authority until V5 cutover evidence is accepted.",
            ].join("\n");

      return {
        content: [{ type: "text" as const, text }],
        structuredContent,
        ...(report.status === "pass" ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[get_design_engineering_model] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "get_compiled_authority",
  {
    title: "Get compiled authority boundary",
    description:
      "Returns the V5 compiled authority summary or validation report binding admitted knowledge, retrieval scope, shadow model, and ZTDE rule registry. The artifact is deterministic, shadow-only, and excludes private sources.",
    inputSchema: {
      view: z
        .enum(["summary", "validation", "full"])
        .default("summary")
        .describe("Return a compact summary, the validation report, or the full compiled authority artifact."),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ view }) => {
    try {
      const authority = await getCompiledAuthority();
      const report = {
        version: "1.0" as const,
        status: "pass" as const,
        compilerVersion: authority.compilerVersion,
        authorityPath: authority.authority,
        lifecycle: authority.lifecycle,
        admittedFileCount: authority.knowledge.admittedFileCount,
        retrievalFileCount: authority.knowledge.retrievalFileCount,
        exactReadFileCount: authority.knowledge.exactReadDocuments.length,
        modelEntityCount: authority.model.entityCount,
        ruleCount: authority.ruleRegistry.ruleCount,
        payloadSha256: authority.integrity.payloadSha256,
        findingCount: 0,
        findings: [],
      };
      const summary = {
        version: authority.version,
        compilerVersion: authority.compilerVersion,
        authority: authority.authority,
        lifecycle: authority.lifecycle,
        cutoverStatus: authority.cutoverStatus,
        admittedFileCount: authority.knowledge.admittedFileCount,
        retrievalFileCount: authority.knowledge.retrievalFileCount,
        exactReadFileCount: authority.knowledge.exactReadDocuments.length,
        modelEntityCount: authority.model.entityCount,
        ruleCount: authority.ruleRegistry.ruleCount,
        payloadSha256: authority.integrity.payloadSha256,
        validationStatus: report.status,
        findingCount: report.findingCount,
      };
      const structuredContent =
        view === "full" ? { summary, authority, validation: report } :
          view === "validation" ? report :
            summary;
      const text =
        view === "full" ? JSON.stringify(structuredContent, null, 2) :
          view === "validation" ? formatAuthorityCompilationReport(report) :
            [
              "# ZtotheZ Compiled Authority",
              "",
              `- Compiler: ${summary.compilerVersion}`,
              `- Lifecycle: ${summary.lifecycle}`,
              `- Cutover: ${summary.cutoverStatus}`,
              `- Validation: ${summary.validationStatus}`,
              `- Admitted files: ${summary.admittedFileCount}`,
              `- Retrieval files: ${summary.retrievalFileCount}`,
              `- Exact-read files: ${summary.exactReadFileCount}`,
              `- Model entities: ${summary.modelEntityCount}`,
              `- Registered rules: ${summary.ruleCount}`,
              `- Payload SHA-256: ${summary.payloadSha256}`,
              "",
              "This artifact binds public knowledge, retrieval, exact reads, the shadow model, and rule identities without private-source fallback.",
            ].join("\n");

      return {
        content: [{ type: "text" as const, text }],
        structuredContent,
        ...(report.status === "pass" ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[get_compiled_authority] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "evaluate_corpus_benchmark",
  {
    title: "Evaluate corpus benchmark",
    description:
      "Runs the maintained positive and negative corpus for recommendation relevance, abstention, architectural integrity, task completeness, and anti-slop rejection. Returns case evidence, per-dimension scores, mean reciprocal rank, thresholds, and one deterministic pass or fail decision.",
    inputSchema: {
      manifest: z
        .string()
        .trim()
        .min(1)
        .max(512)
        .optional()
        .describe("Path relative to knowledge-base/benchmarks/corpus. Defaults to corpus.yaml."),
    },
    outputSchema: corpusReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ manifest }) => {
    try {
      const manifestPath = await resolveCorpusManifest(manifest ?? "corpus.yaml");
      const report = await evaluateCorpusBenchmark(manifestPath, PROJECT_ROOT);
      return {
        content: [{ type: "text" as const, text: formatCorpusReport(report) }],
        structuredContent: report,
        ...(report.passed ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[evaluate_corpus_benchmark] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "evaluate_knowledge_quality",
  {
    title: "Evaluate knowledge quality",
    description:
      "Runs the maintained V5 knowledge-quality benchmark for source quality, retrieval quality, rule provenance, conflict precedence, supersession, and shadow-model parity. Returns separated dimension scores and an explicit pass or fail decision.",
    inputSchema: {
      manifest: z
        .string()
        .trim()
        .min(1)
        .max(512)
        .optional()
        .describe("Path relative to knowledge-base/benchmarks/knowledge-quality. Defaults to knowledge-quality.yaml."),
    },
    outputSchema: knowledgeQualityReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ manifest }) => {
    try {
      const manifestPath = await resolveKnowledgeQualityManifest(manifest ?? "knowledge-quality.yaml");
      const report = await evaluateKnowledgeQuality(manifestPath, PROJECT_ROOT);
      return {
        content: [{ type: "text" as const, text: formatKnowledgeQualityReport(report) }],
        structuredContent: report,
        ...(report.passed ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[evaluate_knowledge_quality] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "qualify_source_removal",
  {
    title: "Qualify source removal",
    description:
      "Runs the maintained V5 source-removal qualification for admitted public knowledge, representative query coverage, explicit gaps, and rollback-boundary evidence.",
    inputSchema: {
      manifest: z
        .string()
        .trim()
        .min(1)
        .max(512)
        .optional()
        .describe("Path relative to knowledge-base/benchmarks/source-removal. Defaults to source-removal-qualification.yaml."),
    },
    outputSchema: sourceRemovalQualificationReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ manifest }) => {
    try {
      const manifestPath = await resolveSourceRemovalManifest(manifest ?? "source-removal-qualification.yaml");
      const report = await qualifySourceRemoval(manifestPath, PROJECT_ROOT);
      return {
        content: [{ type: "text" as const, text: formatSourceRemovalQualificationReport(report) }],
        structuredContent: report,
        ...(report.passed ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[qualify_source_removal] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

registerKnowledgeTool(
  "get_architecture_spec",
  "List or read maintained project-owned architecture specifications, evaluations, component boundaries, and product-platform guidance.",
  knowledgeAreas.architecture,
);

server.registerTool(
  "validate_product_contract",
  {
    title: "Validate product contract",
    description:
      "Validates a benchmark product-contract YAML file, its source files, journey profiles, state transitions, and cross-references before design or implementation work begins.",
    inputSchema: {
      contract: z
        .string()
        .trim()
        .min(1)
        .max(512)
        .describe("Path relative to knowledge-base/benchmarks, such as aegisops/product-contract.yaml"),
    },
    outputSchema: contractValidationReportSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ contract }) => {
    try {
      const contractPath = await resolveBenchmarkContract(contract);
      const report = await validateProductContract(contractPath, { projectRoot: PROJECT_ROOT });
      return {
        content: [{ type: "text" as const, text: formatContractValidationReport(report) }],
        structuredContent: report,
        ...(report.passed ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[validate_product_contract] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

registerKnowledgeTool(
  "get_figma_system_rules",
  "List or read maintained project-owned Figma production, visual design, and design-system guidance.",
  knowledgeAreas.figmaAndSystems,
);

registerKnowledgeTool(
  "get_design_intelligence",
  "List or read maintained visual polish, brand, Figma production, asset generation, iconography, presentation, licensing, and visual-accessibility modules.",
  knowledgeAreas.designIntelligence,
);

server.registerTool(
  "validate_design_deliverable",
  {
    title: "Validate design deliverable",
    description:
      "Validates a versioned design-deliverable YAML or JSON manifest for semantic visual bindings, typography, composition, density, states, motion, charts, rendered-evidence and human-review declarations, three-level tokens, Figma structure, brand marks, asset provenance, icon semantics, presentation masters, contrast, and non-color cues. Structural pass and visual release readiness remain separate.",
    inputSchema: {
      manifestFile: z
        .string()
        .trim()
        .min(1)
        .max(4_096)
        .describe(
          "Absolute path or configured-root-relative manifest. External roots must be listed in ZTOTHEZ_DESIGN_DELIVERABLE_ROOTS.",
        ),
    },
    outputSchema: designDeliverableReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ manifestFile }) => {
    try {
      const resolvedFile = await resolveAllowedDesignDeliverable(manifestFile);
      const manifest = await loadDesignDeliverable(resolvedFile);
      const report = validateDesignDeliverable(manifest, resolvedFile);
      return {
        content: [{ type: "text" as const, text: formatDesignDeliverableReport(report) }],
        structuredContent: report,
        ...(report.passed ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[validate_design_deliverable] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "validate_product_design_brief",
  {
    title: "Validate product design brief",
    description:
      "Validates a versioned product design brief for evidence-backed problems, primary audiences, measurable outcomes, critical tasks, truthful data and fallback behavior, applicable interface states, responsive platforms, unresolved assumptions, requirements, and acceptance coverage. A generation-ready result authorizes design planning only.",
    inputSchema: {
      briefFile: z
        .string()
        .trim()
        .min(1)
        .max(4_096)
        .describe(
          "Absolute path or configured-root-relative brief. External roots must be listed in ZTOTHEZ_DESIGN_BRIEF_ROOTS.",
        ),
    },
    outputSchema: productBriefReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ briefFile }) => {
    try {
      const resolvedFile = await resolveAllowedProductDesignBrief(briefFile);
      const brief = await loadProductDesignBrief(resolvedFile);
      const report = validateProductDesignBrief(brief, resolvedFile);
      return {
        content: [{ type: "text" as const, text: formatProductBriefReport(report) }],
        structuredContent: report,
        ...(report.generationReady ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[validate_product_design_brief] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "compile_design_plan",
  {
    title: "Compile design plan",
    description:
      "Compiles a version 1.0 product design brief into a deterministic and fully traceable information architecture, route proposal, component and state boundaries, downstream contract status, semantic token requirements, responsive behavior, asset policy, implementation stages, and verification obligations. Planned or invalid evidence remains provisional or blocked.",
    inputSchema: {
      briefFile: z
        .string()
        .trim()
        .min(1)
        .max(4_096)
        .describe(
          "Absolute path or configured-root-relative brief. The brief and existing downstream contracts must remain within a root listed in ZTOTHEZ_DESIGN_BRIEF_ROOTS.",
        ),
    },
    outputSchema: designPlanSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ briefFile }) => {
    try {
      const resolvedFile = await resolveAllowedProductDesignBrief(briefFile);
      const roots = await configuredProductBriefRoots();
      const projectRoot = roots.find((root) => isPathContained(root, resolvedFile));
      if (!projectRoot) throw new Error("The product design brief has no configured compilation root");
      const brief = await loadProductDesignBrief(resolvedFile);
      const plan = await compileDesignPlan(brief, { briefSourcePath: resolvedFile, projectRoot });
      return {
        content: [{ type: "text" as const, text: formatDesignPlan(plan) }],
        structuredContent: plan,
        ...(plan.status === "blocked" ? { isError: true } : {}),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[compile_design_plan] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "reconcile_design_plan",
  {
    title: "Reconcile design plan decision rules",
    description:
      "Reconciles a validated product brief and compiled design plan with root-owned decision rules. Returns staged readiness, selecting signals, obligations, required states, measurable floors, anti-patterns, proof methods, and explicit limitations. This is read-only and does not claim rendered or human evidence.",
    inputSchema: {
      briefFile: z.string().trim().min(1).max(4_096).describe("Absolute path or configured-root-relative product design brief."),
    },
    outputSchema: planReconciliationReportSchema.shape,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ briefFile }) => {
    try {
      const resolvedFile = await resolveAllowedProductDesignBrief(briefFile);
      const roots = await configuredProductBriefRoots();
      const projectRoot = roots.find((root) => isPathContained(root, resolvedFile));
      if (!projectRoot) throw new Error("The product design brief has no configured compilation root");
      const brief = await loadProductDesignBrief(resolvedFile);
      const plan = await compileDesignPlan(brief, { briefSourcePath: resolvedFile, projectRoot });
      const report = reconcileDesignPlan(brief, plan);
      return { content: [{ type: "text" as const, text: JSON.stringify(report, null, 2) }], structuredContent: report, ...(report.status === "blocked" ? { isError: true } : {}) };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[reconcile_design_plan] ${message}`);
      return { isError: true, content: [{ type: "text" as const, text: message }] };
    }
  },
);

server.registerTool(
  "retrieve_design_decision_rules",
  {
    title: "Retrieve design decision rules",
    description:
      "Retrieves only root-owned decision rules selected by a validated product brief. Returns selecting signals, confidence, obligations, required states, measurable floors, anti-patterns, proof methods, source references, and explicit no-match limitations.",
    inputSchema: {
      briefFile: z.string().trim().min(1).max(4_096).describe("Absolute path or configured-root-relative product design brief."),
    },
    outputSchema: decisionRuleRetrievalReportSchema.shape,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ briefFile }) => {
    try {
      const resolvedFile = await resolveAllowedProductDesignBrief(briefFile);
      const report = retrieveDecisionRuleReport(await loadProductDesignBrief(resolvedFile));
      return { content: [{ type: "text" as const, text: JSON.stringify(report, null, 2) }], structuredContent: report };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[retrieve_design_decision_rules] ${message}`);
      return { isError: true, content: [{ type: "text" as const, text: message }] };
    }
  },
);

server.registerTool(
  "export_design_handoff",
  {
    title: "Export design handoff",
    description: "Creates a deterministic, checksummed handoff containing the validated brief reference, compiled plan status, selected rules, open risks, and next actions. It never embeds private source content or human attestations.",
    inputSchema: { briefFile: z.string().trim().min(1).max(4_096).describe("Absolute path or configured-root-relative product design brief.") },
    outputSchema: handoffSchema.shape,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ briefFile }) => {
    try {
      const resolvedFile = await resolveAllowedProductDesignBrief(briefFile);
      const roots = await configuredProductBriefRoots();
      const projectRoot = roots.find((root) => isPathContained(root, resolvedFile));
      if (!projectRoot) throw new Error("The product design brief has no configured compilation root");
      const brief = await loadProductDesignBrief(resolvedFile);
      const plan = await compileDesignPlan(brief, { briefSourcePath: resolvedFile, projectRoot });
      const handoff = createHandoff(brief, plan, reconcileDesignPlan(brief, plan));
      return { content: [{ type: "text" as const, text: formatHandoff(handoff) }], structuredContent: handoff, ...(handoff.status === "blocked" ? { isError: true } : {}) };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[export_design_handoff] ${message}`);
      return { isError: true, content: [{ type: "text" as const, text: message }] };
    }
  },
);

server.registerTool(
  "evaluate_shadow_cutover",
  {
    title: "Evaluate shadow cutover",
    description:
      "Runs the local V6 shadow comparison against retained V4 qualification and evaluation reports plus an authorized holdout. It qualifies parity without activating V6 authority; V5 remains authoritative until separately approved by the owner.",
    inputSchema: {
      pilotQualification: z.string().trim().min(1).max(512).default("v4-pilots/qualification-report.json"),
      pilotEvaluation: z.string().trim().min(1).max(512).default("v4-pilots/evaluation-report.json"),
      holdout: z.string().trim().min(1).max(512).default(".ztothez-design-benchmarks/runs/v3-holdout-20260830-r6/report.json"),
    },
    outputSchema: shadowEvaluationSchema.shape,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ pilotQualification, pilotEvaluation, holdout }) => {
    try {
      const runtimeRoot = resolve(process.env.ZTOTHEZ_DESIGN_RUNTIME_ROOT?.trim() || join(PROJECT_ROOT, ".ztothez-design-runtime"));
      const holdoutRoot = resolve(process.env.ZTOTHEZ_DESIGN_HOLDOUT_ROOT?.trim() || PROJECT_ROOT);
      const report = await evaluateShadowCutover({ runtimeRoot, holdoutRoot, pilotQualification, pilotEvaluation, holdout });
      return { content: [{ type: "text" as const, text: JSON.stringify(report, null, 2) }], structuredContent: report };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[evaluate_shadow_cutover] ${message}`);
      return { isError: true, content: [{ type: "text" as const, text: message }] };
    }
  },
);

server.registerTool(
  "validate_interface_trust",
  {
    title: "Validate interface trust contract",
    description:
      "Validates a versioned interface-trust YAML or JSON contract for data mode, connection, result origin, freshness, state-source traceability, pre-action disclosure, fallback and stale behavior, disconnected recovery, history and export provenance, and credential-like values. This checks declarations and cannot prove rendered or backend behavior.",
    inputSchema: {
      contractFile: z
        .string()
        .trim()
        .min(1)
        .max(4_096)
        .describe(
          "Absolute path or configured-root-relative contract. External roots must be listed in ZTOTHEZ_DESIGN_TRUST_ROOTS.",
        ),
    },
    outputSchema: interfaceTrustReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ contractFile }) => {
    try {
      const resolvedFile = await resolveAllowedInterfaceTrustContract(contractFile);
      const contract = await loadInterfaceTrustContract(resolvedFile);
      const report = validateInterfaceTrustContract(contract, resolvedFile);
      return {
        content: [{ type: "text" as const, text: formatInterfaceTrustReport(report) }],
        structuredContent: report,
        ...(report.passed ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[validate_interface_trust] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "validate_information_design",
  {
    title: "Validate operational information design",
    description:
      "Validates a versioned operational information-design YAML or JSON contract for source and context traceability, metric decisions, findings, chart purpose, exceptional value states, long labels, large collections, the eight-level hierarchy, non-color cues, and six answer-flow task declarations. This checks declarations and cannot prove rendered behavior or representative-user comprehension.",
    inputSchema: {
      contractFile: z
        .string()
        .trim()
        .min(1)
        .max(4_096)
        .describe(
          "Absolute path or configured-root-relative contract. External roots must be listed in ZTOTHEZ_DESIGN_INFORMATION_ROOTS.",
        ),
    },
    outputSchema: informationDesignReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ contractFile }) => {
    try {
      const resolvedFile = await resolveAllowedInformationDesignContract(contractFile);
      const contract = await loadInformationDesignContract(resolvedFile);
      const report = validateInformationDesignContract(contract, resolvedFile);
      return {
        content: [{ type: "text" as const, text: formatInformationDesignReport(report) }],
        structuredContent: report,
        ...(report.passed ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[validate_information_design] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "evaluate_interface_comparison",
  {
    title: "Evaluate interface comparison",
    description:
      "Validates a versioned anonymous interface-comparison methodology and review. It checks required stages, retained artifacts, claim scope, evidence-level separation, complete human matrices, counterbalancing, category scores, task metrics, and target-versus-comparator decisions. A valid review remains not release-ready until every configured human and benchmark threshold passes.",
    inputSchema: {
      methodologyFile: z
        .string()
        .trim()
        .min(1)
        .max(4_096)
        .describe(
          "Absolute path or configured-root-relative comparison methodology. External roots must be listed in ZTOTHEZ_DESIGN_COMPARISON_ROOTS.",
        ),
      reviewFile: z
        .string()
        .trim()
        .min(1)
        .max(4_096)
        .describe(
          "Absolute path or configured-root-relative comparison review. External roots must be listed in ZTOTHEZ_DESIGN_COMPARISON_ROOTS.",
        ),
    },
    outputSchema: comparisonReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ methodologyFile, reviewFile }) => {
    try {
      const [resolvedMethodology, resolvedReview] = await Promise.all([
        resolveAllowedComparisonFile(methodologyFile),
        resolveAllowedComparisonFile(reviewFile),
      ]);
      const [methodology, review] = await Promise.all([
        loadComparisonMethodology(resolvedMethodology),
        loadComparisonReview(resolvedReview),
      ]);
      const report = await evaluateInterfaceComparison(
        methodology,
        review,
        resolvedMethodology,
        resolvedReview,
      );
      return {
        content: [{ type: "text" as const, text: formatComparisonReport(report) }],
        structuredContent: report,
        ...(report.passed ? {} : { isError: true }),
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[evaluate_interface_comparison] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

registerKnowledgeTool(
  "get_dashboard_pattern",
  "List or read maintained project-owned AI-workspace and operational-dashboard patterns.",
  knowledgeAreas.uxPatterns,
);

registerKnowledgeTool(
  "get_usability_evaluation",
  "List or read maintained project-owned heuristic-evaluation guidance.",
  knowledgeAreas.usabilityEvaluation,
);

server.registerTool(
  "evaluate_heuristic_review",
  {
    title: "Evaluate heuristic review",
    description:
      "Validates a reviewer-provided heuristic-review YAML or JSON artifact, preserves automated, AI-assisted expert, human expert, and representative-user evidence as distinct levels, and derives unapplied acceptance-criterion candidates from open severity 3-4 findings. It never creates human attestations or modifies product contracts.",
    inputSchema: {
      reviewFile: z
        .string()
        .trim()
        .min(1)
        .max(4_096)
        .describe(
          "Absolute path or configured-root-relative review file. External roots must be listed in ZTOTHEZ_DESIGN_HEURISTIC_REVIEW_ROOTS.",
        ),
    },
    outputSchema: heuristicReviewReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ reviewFile }) => {
    try {
      const resolvedFile = await resolveAllowedHeuristicReview(reviewFile);
      const review = await loadHeuristicReview(resolvedFile);
      const report = evaluateHeuristicReview(review, resolvedFile);
      return {
        content: [{ type: "text" as const, text: formatHeuristicReviewReport(report) }],
        structuredContent: report,
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[evaluate_heuristic_review] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

const auditFindingSchema = z.object({
  ruleId: z.string(),
  severity: z.enum(["error", "warning", "info"]),
  confidence: z.enum(["high", "medium", "low"]),
  file: z.string(),
  line: z.number().int().positive().optional(),
  column: z.number().int().positive().optional(),
  message: z.string(),
  evidence: z.array(z.string()),
  remediation: z.string(),
});

const auditReportSchema = {
  version: z.string(),
  target: z.string(),
  generatedAt: z.string(),
  filesScanned: z.number().int().nonnegative(),
  bytesScanned: z.number().int().nonnegative(),
  skippedFiles: z.array(z.object({ file: z.string(), reason: z.string() })),
  findings: z.array(auditFindingSchema),
  summary: z.object({
    errors: z.number().int().nonnegative(),
    warnings: z.number().int().nonnegative(),
    info: z.number().int().nonnegative(),
  }),
  passed: z.boolean(),
  evidenceBoundary: z.object({
    verifierLimitations: z.array(z.string()),
    humanReviewRequired: z.array(z.string()),
  }),
};

server.registerTool(
  "list_portfolio_projects",
  {
    title: "List locally enabled portfolio projects",
    description:
      "Lists project IDs, cohorts, archetypes, adapters, and declared benchmark capabilities from an explicitly enabled local registry. It never exposes source roots or executes project commands.",
    inputSchema: {},
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async () => {
    try {
      const report = await listPortfolioProjectsForMcp();
      return { content: [{ type: "text" as const, text: JSON.stringify(report, null, 2) }], structuredContent: report };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[list_portfolio_projects] ${message}`);
      return { isError: true, content: [{ type: "text" as const, text: message }] };
    }
  },
);

server.registerTool(
  "get_portfolio_benchmark_report",
  {
    title: "Read a completed local portfolio benchmark",
    description:
      "Reads a completed structured benchmark summary from an explicitly enabled private report root. It returns no absolute source paths, cannot start benchmarks, and optionally scopes the result to one project ID.",
    inputSchema: {
      runId: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,127}$/i),
      projectId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/).optional(),
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  async ({ runId, projectId }) => {
    try {
      const report = await readPortfolioReportForMcp(runId, projectId);
      return { content: [{ type: "text" as const, text: JSON.stringify(report, null, 2) }], structuredContent: report };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[get_portfolio_benchmark_report] ${message}`);
      return { isError: true, content: [{ type: "text" as const, text: message }] };
    }
  },
);

server.registerTool(
  "audit_repository_architecture",
  {
    title: "Audit repository architecture",
    description:
      "Read-only static audit for UI source architecture, hard-coded credential literals, undisclosed mock paths, inert or incomplete interactions, unbound operational claims, raw design values, network state handling, accessibility names, and repository verification scripts. This does not prove runtime or visual correctness.",
    inputSchema: {
      targetDirectory: z
        .string()
        .trim()
        .min(1)
        .max(4096)
        .describe(
          "Absolute path or configured-root-relative repository directory. External roots must be listed in ZTOTHEZ_DESIGN_AUDIT_ROOTS.",
        ),
      componentLineWarning: z.number().int().min(100).max(2_000).optional(),
      mixedResponsibilitiesMinLines: z.number().int().min(50).max(2_000).optional(),
    },
    outputSchema: auditReportSchema,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ targetDirectory, componentLineWarning, mixedResponsibilitiesMinLines }) => {
    try {
      const target = await resolveAllowedAuditTarget(targetDirectory);
      const report = await auditRepository(target, {
        ...(componentLineWarning === undefined ? {} : { componentLineWarning }),
        ...(mixedResponsibilitiesMinLines === undefined
          ? {}
          : { mixedResponsibilitiesMinLines }),
      });
      return {
        content: [{ type: "text" as const, text: formatAuditReport(report) }],
        structuredContent: report,
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[audit_repository_architecture] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "verify_ui_runtime",
  {
    title: "Verify UI runtime",
    description:
      "Launches headless Chromium against an already-running UI, captures checksummed base and post-journey responsive screenshots, and checks overflow, clipping, collisions, text and opt-in visual contrast, touch targets, focus visibility and occlusion, keyboard traps and ordering, 200% reflow and text resizing, reduced motion, media, console and network failures, interface trust, chart alternatives, decision hierarchy, clutter, visual claims, and asset metadata. Optional light and dark modes and declarative journeys are rechecked at every configured viewport. It does not start applications or execute repository commands.",
    inputSchema: {
      url: z.string().trim().min(1).max(4_096),
      reportName: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/i).optional(),
      viewports: z.array(runtimeViewportSchema).min(1).max(8).optional(),
      colorSchemes: z.array(z.enum(["light", "dark"])).min(1).max(2).optional(),
      journeys: z
        .array(runtimeJourneySchema)
        .max(10)
        .optional()
        .describe(
          'Declarative UI journeys. Every "checkpoint" step must immediately follow an observable expectation (expectVisible, expectText, expectValue, expectAttribute, expectJson, expectDownload, expectResponse). With interaction.phases: ["primary"], include "start" and "success" checkpoints; with "recovery", include "failure" and "preserved-state". Minimal example: [{"name":"primary-flow","interaction":{"task":"submit-form","phases":["primary"]},"steps":[{"action":"expectVisible","selector":"main"},{"action":"checkpoint","checkpoint":"start"},{"action":"click","selector":"button[type=submit]"},{"action":"expectVisible","selector":"[role=status]"},{"action":"checkpoint","checkpoint":"success"}]}].',
        ),
      expectedNetwork: z.array(runtimeExpectedNetworkSchema).max(20).optional(),
      settleMs: z.number().int().min(0).max(30_000).optional(),
      dynamicSelectors: z.array(z.string().min(1).max(1_024)).max(20).optional(),
    },
    outputSchema: runtimeReportSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  async ({ url, reportName, viewports, colorSchemes, journeys, expectedNetwork, settleMs, dynamicSelectors }) => {
    try {
      if (!isAllowedRuntimeUrl(url)) {
        throw new Error(
          "Runtime URL is not allowed. Loopback origins are enabled by default; configure exact external origins with ZTOTHEZ_DESIGN_RUNTIME_ORIGINS.",
        );
      }
      const outputDirectory = await createRuntimeOutputDirectory(reportName);
      const report = await verifyUiRuntime({
        url,
        outputDirectory,
        ...(viewports ? { viewports } : {}),
        ...(colorSchemes ? { colorSchemes } : {}),
        ...(journeys ? { journeys } : {}),
        ...(expectedNetwork ? { expectedNetwork } : {}),
        ...(settleMs === undefined ? {} : { settleMs }),
        ...(dynamicSelectors ? { dynamicSelectors } : {}),
      });
      return {
        content: [{ type: "text" as const, text: formatRuntimeReport(report) }],
        structuredContent: report,
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[verify_ui_runtime] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "run_design_quality_gate",
  {
    title: "Run ZtotheZ Design Engineering quality gate",
    description:
      "Runs product-contract validation, static architecture auditing, and a selected browser journey profile against an already-running UI, then writes one consolidated pass/fail evidence report. It does not start applications or execute repository commands.",
    inputSchema: {
      contract: z
        .string()
        .trim()
        .min(1)
        .max(512)
        .describe("Path relative to knowledge-base/benchmarks, such as aegisops/product-contract.yaml"),
      targetDirectory: z
        .string()
        .trim()
        .min(1)
        .max(4_096)
        .describe("Repository path allowed by ZTOTHEZ_DESIGN_AUDIT_ROOTS"),
      url: z.string().trim().min(1).max(4_096),
      profile: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
      reportName: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/i).optional(),
      failOn: z.enum(["error", "warning"]).optional(),
      settleMs: z.number().int().min(0).max(30_000).optional(),
      attestations: z
        .string()
        .trim()
        .min(1)
        .max(512)
        .optional()
        .describe("Optional path relative to knowledge-base/benchmarks"),
    },
    outputSchema: qualityGateReportSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
  },
  async ({ contract, targetDirectory, url, profile, reportName, failOn, settleMs, attestations }) => {
    try {
      if (!isAllowedRuntimeUrl(url)) {
        throw new Error(
          "Runtime URL is not allowed. Loopback origins are enabled by default; configure exact external origins with ZTOTHEZ_DESIGN_RUNTIME_ORIGINS.",
        );
      }
      const contractPath = await resolveBenchmarkContract(contract);
      const repository = await resolveAllowedAuditTarget(targetDirectory);
      const attestationsPath = attestations
        ? await resolveBenchmarkAttestations(attestations)
        : undefined;
      const outputDirectory = await createQualityGateOutputDirectory(reportName);
      const report = await runQualityGate({
        contractPath,
        projectRoot: PROJECT_ROOT,
        repository,
        outputDirectory,
        url,
        profile,
        ...(failOn ? { failOn } : {}),
        ...(settleMs === undefined ? {} : { settleMs }),
        ...(attestationsPath ? { attestationsPath } : {}),
      });
      return {
        content: [{ type: "text" as const, text: formatQualityGateReport(report) }],
        structuredContent: report,
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[run_design_quality_gate] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool(
  "aggregate_design_quality_gates",
  {
    title: "Aggregate ZtotheZ Design Engineering quality gates",
    description:
      "Combines previously generated profile quality-gate and acceptance reports into one contract-derived release decision. Every required profile must be present exactly once, complete, and evaluated with the same failure policy.",
    inputSchema: {
      contract: z
        .string()
        .trim()
        .min(1)
        .max(512)
        .describe("Path relative to knowledge-base/benchmarks, such as aegisops/product-contract.yaml"),
      reportDirectories: z
        .array(z.string().regex(/^[a-z0-9][a-z0-9._-]{0,127}$/i))
        .min(1)
        .max(20)
        .describe("Directory names within ZTOTHEZ_DESIGN_QUALITY_GATE_OUTPUT_ROOT"),
      reportName: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/i).optional(),
      failOn: z.enum(["error", "warning"]).optional(),
    },
    outputSchema: aggregateReportSchema.shape,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  async ({ contract, reportDirectories, reportName, failOn }) => {
    try {
      const contractPath = await resolveBenchmarkContract(contract);
      const directories = await Promise.all(
        reportDirectories.map((name) => resolveQualityGateReportDirectory(name)),
      );
      const outputDirectory = await createQualityGateOutputDirectory(
        reportName ? `${reportName}-release` : "release",
      );
      const report = await aggregateQualityGates({
        contractPath,
        projectRoot: PROJECT_ROOT,
        reportDirectories: directories,
        outputDirectory,
        ...(failOn ? { failOn } : {}),
      });
      return {
        content: [{ type: "text" as const, text: formatAggregateReport(report) }],
        structuredContent: report,
      };
    } catch (error) {
      const message = errorMessage(error);
      console.error(`[aggregate_design_quality_gates] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  },
);

server.registerTool("search_decision_rules", {
  title: "Search structured decision rules",
  description: "Rank the local shadow decision library by query and task/platform/product scope. Relevance is not qualification evidence.",
  inputSchema: decisionQuerySchema.shape,
  outputSchema: decisionSearchSchema.shape,
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
}, async (query) => {
  try {
    const library = new DecisionLibrary();
    library.loadFromRepository(PROJECT_ROOT);
    const result = new RuleRetriever(library).search(query);
    return { content: [{ type: "text" as const, text: JSON.stringify(result) }], structuredContent: result };
  } catch {
    console.error('[search_decision_rules] Decision library unavailable');
    return { isError: true, content: [{ type: 'text' as const, text: 'Decision library unavailable or invalid' }] };
  }
});

server.registerTool(
  "evaluate_decision",
  {
    title: "Evaluate decision rules against a target",
    description: "Evaluate supplied signals against shadow decision rules. This does not independently verify a product or authorize cutover.",
    inputSchema: {
      target: z.string().min(1),
      task: z.string().min(1).max(128).optional(),
      platform: z.string().min(1).max(128).optional(),
      product: z.string().min(1).max(128).optional(),
      signals: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional().describe("Signals to trigger rule evaluations"),
    },
    outputSchema: DecisionReportSchema.shape,
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    }
  },
  async ({ target, signals, task, platform, product }) => {
    try {
      const library = new DecisionLibrary();
      library.loadFromRepository(PROJECT_ROOT);

      const engine = new DecisionEngine();
      const applicable = (values: string[], value?: string) => !value || values.includes('*') || values.includes(value);
      const rules = library.getAllRules().filter(rule => applicable(rule.taskApplicability, task)
        && applicable(rule.platformApplicability, platform) && applicable(rule.productApplicability, product));
      const report = engine.evaluate(target, rules, signals || {});

      return {
        content: [{ type: "text" as const, text: JSON.stringify(report, null, 2) }],
        structuredContent: report
      };
    } catch (error) {
      const message = 'Decision library unavailable or invalid';
      console.error(`[evaluate_decision] ${message}`);
      return {
        isError: true,
        content: [{ type: "text" as const, text: message }],
      };
    }
  }
);
