// adapters/migrate.js — legacy → single-file migration (AD-1, A10). Fixtures only:
// nothing here runs at startup, and no legacy data migrates unless the caller passes
// it explicitly — the owner decides (AD-1). Conversion rules:
//   - a structured record in the legacy state wins over the legacy markdown file (the
//     file was only the view); the markdown parser is the fallback for file-only cases;
//   - every migrated entry carries provenance { origin: "legacy", check: "legacy" } —
//     unwaived legacy blocks FOUND (condition 7) and never counts as valid evidence;
//     /case rereview waives them (they still do not count, but stop depressing);
//   - old peer reviews had no content key, so they migrate with reviewedKey "legacy" —
//     condition 5 will not accept them; a fresh review at the current K is required;
//   - old falsifications were open counterexamples: they migrate as outcome "survives";
//   - events keys are excluded (A10) and only counted;
//   - a storage record without a case file goes to needsConfirmation — the file is the
//     archive (AD-1/D4), so its absence is a gap a human confirms;
//   - streak and badges are dropped (D8: display-layer, derived from the ledger at D2).
import { readdir, readFile } from "node:fs/promises"
import { join } from "node:path"
import { saveCase } from "./caseFile.js"
import { chainHeads } from "../core/chain.js"
import { ID_PREFIX, mintId } from "../core/ledger.js"

export const LEGACY_PROVENANCE = Object.freeze({ origin: "legacy", check: "legacy" })

const after = (line, prefix) => line.slice(prefix.length).trim()

// Best-effort parser for the shipped engine's case files: they were the rendered view
// only (renderCase), so this recovers what the view recorded and nothing more.
export function parseLegacyCaseFile(text) {
  const record = { evidence: [], falsifications: [], peerReviews: [], consents: [], replications: [], pendingActions: [] }
  let section = ""
  let verdict = null
  let sci = null
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (line.startsWith("## ")) {
      section = line.slice(3).trim()
      continue
    }
    if (line.startsWith("# ")) record.id = line.slice(2).trim()
    else if (line.startsWith("question: ")) record.question = after(line, "question: ")
    else if (line.startsWith("truthType: ")) record.truthType = after(line, "truthType: ")
    else if (line.startsWith("createdAt: ")) record.createdAt = after(line, "createdAt: ")
    else if (line.startsWith("calibration: ")) {
      const v = after(line, "calibration: ")
      if (v && v !== "pending") record.calibration = v
    } else if (line.startsWith("- ") && section === "Evidence") {
      const parts = line.slice(2).split(" · ")
      const tailAt = parts.findIndex((p) => /^(accessed|version)=/.test(p.trim()))
      const core = tailAt >= 0 ? parts.slice(0, tailAt) : parts
      const e = { source: core[0] ?? "", ref: core[1] ?? "", claim: core.slice(2).join(" · ") }
      for (const p of tailAt >= 0 ? parts.slice(tailAt) : []) {
        const eq = p.indexOf("=")
        const k = p.slice(0, eq)
        let v = p.slice(eq + 1)
        if (k === "accessed") {
          const sp = v.indexOf(" version=")
          if (sp >= 0) {
            e.version = v.slice(sp + " version=".length)
            v = v.slice(0, sp)
          }
          e.accessedAt = v
        }
        if (k === "version") e.version = v
      }
      if (e.ref) record.evidence.push(e)
    } else if (line.startsWith("- ") && section === "Counterexamples") {
      record.falsifications.push({ counterexample: line.slice(2) })
    } else if (line.startsWith("- ") && section === "Peer Review") {
      const m = line.slice(2).match(/^(.+?): (support|challenge|neutral) — ([\s\S]*)$/)
      if (m) record.peerReviews.push({ reviewer: m[1], verdict: m[2], note: m[3] })
    } else if (line.startsWith("- ") && section === "Consents") {
      const m = line.slice(2).match(/^(approve|reject|edit): (.*?)(?: — ([\s\S]*))?$/)
      if (m) record.consents.push({ decision: m[1], action: m[2], note: m[3] })
    } else if (line.startsWith("- ") && section === "Replication") {
      const m = line.slice(2).match(/^(.*?): ([\s\S]*)$/)
      if (m) {
        let result = m[2]
        let independent
        let note
        if (result.includes(" (independent)")) {
          independent = true
          result = result.replaceAll(" (independent)", "")
        }
        const dash = result.indexOf(" — ")
        if (dash >= 0) {
          note = result.slice(dash + 3)
          result = result.slice(0, dash)
        }
        const r = { method: m[1], result }
        if (independent) r.independent = true
        if (note) r.note = note
        record.replications.push(r)
      }
    } else if (section === "Scientific Method") {
      if (line.startsWith("hypothesis: ")) { sci = sci ?? {}; sci.hypothesis = after(line, "hypothesis: ") }
      else if (line.startsWith("prediction: ")) { sci = sci ?? {}; sci.prediction = after(line, "prediction: ") }
      else if (line.startsWith("test: ")) { sci = sci ?? {}; sci.testDesign = after(line, "test: ") }
      else if (line.startsWith("controls: ")) { const v = after(line, "controls: "); if (v && v !== "none") { sci = sci ?? {}; sci.controls = v } }
      else if (line.startsWith("uncertainty: ")) { const v = after(line, "uncertainty: "); if (v && v !== "not stated") { sci = sci ?? {}; sci.uncertainty = v } }
      else if (line.startsWith("alternatives: ")) { const v = after(line, "alternatives: "); if (v && v !== "none") { sci = sci ?? {}; sci.alternatives = v } }
      if (sci) record.scientific = sci
    } else if (section === "Verdict") {
      verdict = verdict ?? {}
      if (line.startsWith("claim: ")) verdict.claim = after(line, "claim: ")
      else if (line.startsWith("confidence: ")) verdict.confidence = Number.parseFloat(after(line, "confidence: "))
      else if (line.startsWith("status: ")) verdict.status = after(line, "status: ")
      else if (line.startsWith("downgradedFrom: ")) verdict.downgradedFrom = after(line, "downgradedFrom: ")
      else if (line.startsWith("missing: ")) verdict.missing = after(line, "missing: ").split(", ").filter(Boolean)
      else if (line.startsWith("falsification: ")) { const v = after(line, "falsification: "); if (v !== "none") verdict.falsificationTest = v }
    }
  }
  if (verdict && verdict.claim && Number.isFinite(verdict.confidence) && verdict.status) record.verdict = verdict
  return record
}

// Legacy entries in the exact shape the ledger ops produce, all marked legacy.
export function legacyEntries(oldRecord, nowIso) {
  const entries = []
  const counters = {}
  const take = (prefix) => {
    counters[prefix] = (counters[prefix] ?? 0) + 1
    return mintId(entries, prefix)
  }
  const at = oldRecord.createdAt ?? nowIso
  if (oldRecord.scientific?.hypothesis) {
    const s = oldRecord.scientific
    const entry = { id: take(ID_PREFIX.hypothesis), kind: "hypothesis", hypothesis: s.hypothesis, prediction: s.prediction ?? "", at, provenance: LEGACY_PROVENANCE }
    if (s.testDesign) entry.testDesign = s.testDesign
    if (s.controls) entry.controls = s.controls
    if (s.uncertainty) entry.uncertainty = s.uncertainty
    if (s.alternatives) entry.alternatives = s.alternatives
    entries.push(entry)
  }
  for (const e of oldRecord.evidence ?? []) {
    entries.push({ id: take(ID_PREFIX.evidence), kind: "evidence", source: e.source ?? "", ref: e.ref ?? "", claim: e.claim ?? "", at: e.at ?? at, provenance: LEGACY_PROVENANCE })
  }
  if (oldRecord.truthType && oldRecord.truthType !== "unknown") {
    entries.push({ id: take(ID_PREFIX.classification), kind: "classification", truthType: oldRecord.truthType, rationale: oldRecord.classification ?? "migrated without a recorded rationale", at, provenance: LEGACY_PROVENANCE })
  }
  for (const f of oldRecord.falsifications ?? []) {
    entries.push({ id: take(ID_PREFIX.falsify), kind: "falsify", counterexample: f.counterexample ?? "", outcome: "survives", at: f.at ?? at, provenance: LEGACY_PROVENANCE })
  }
  if (oldRecord.verdict) {
    const v = oldRecord.verdict
    const entry = { id: take(ID_PREFIX.verdict), kind: "verdict", claim: v.claim ?? "", confidence: v.confidence, status: v.status, at: v.at ?? at, provenance: LEGACY_PROVENANCE }
    if (v.falsificationTest) entry.falsificationTest = v.falsificationTest
    entries.push(entry)
  }
  for (const r of oldRecord.replications ?? []) {
    const entry = { id: take(ID_PREFIX.replication), kind: "replication", method: r.method ?? "", result: r.result ?? "", at: r.at ?? at, provenance: LEGACY_PROVENANCE }
    if (r.independent !== undefined) entry.independent = r.independent
    if (r.note) entry.note = r.note
    entries.push(entry)
  }
  for (const p of oldRecord.peerReviews ?? []) {
    const entry = {
      id: take(ID_PREFIX.review), kind: "review",
      reviewer: p.reviewer ?? "", verdict: p.verdict ?? "neutral", note: p.note ?? "",
      partial: false, reviewedKey: "legacy",
      at: p.at ?? at, provenance: LEGACY_PROVENANCE,
    }
    if (p.replication) entry.replication = p.replication
    entries.push(entry)
  }
  for (const c of oldRecord.consents ?? []) {
    const entry = { id: take(ID_PREFIX.consent), kind: "consent", action: c.action ?? "", token: c.token ?? "migrated-without-token", decision: c.decision ?? "approve", flow: "model-mediated", at: c.at ?? at }
    if (c.note) entry.note = c.note
    entries.push(entry)
  }
  if (oldRecord.calibration) {
    entries.push({ id: take(ID_PREFIX.calibration), kind: "calibration", decision: oldRecord.calibration, flow: "model-mediated", at })
  }
  return entries
}

// Migrate the given legacy data into casesDir. Only what is passed in is touched.
export async function migrateLegacy({ legacyDir, legacyState, legacyEventsKeys = [], casesDir, headStore, now, confirmMissingFiles = false }) {
  const nowIso = () => new Date(now()).toISOString()
  const report = {
    migrated: [],
    needsConfirmation: [],
    skippedEvents: legacyEventsKeys.length,
    dropped: { streak: legacyState?.streak ?? null, badges: legacyState?.badges ?? [], pendingActions: true, events: true },
  }
  const storageCases = legacyState?.cases
  const storageIds = new Set(storageCases ? Object.keys(storageCases) : [])
  const fileIds = new Set()
  let names = []
  try {
    names = await readdir(legacyDir)
  } catch {
    names = []
  }
  for (const name of names.filter((n) => n.endsWith(".md")).sort()) {
    const id = name.slice(0, -3)
    if (!/^case-\d{8}-[a-z0-9]+$/.test(id)) continue
    fileIds.add(id)
    let old = storageCases?.[id]
    let source = "storage"
    if (!old) {
      try {
        old = parseLegacyCaseFile(await readFile(join(legacyDir, name), "utf8"))
        source = "file"
      } catch {
        report.needsConfirmation.push({ id, reason: "unparseable case file" })
        continue
      }
    }
    const entries = legacyEntries(old, nowIso())
    const record = { schemaVersion: 1, id, question: old.question ?? "(migrated case)", entries, createdAt: old.createdAt ?? nowIso() }
    await saveCase(casesDir, record)
    const heads = chainHeads(id, record.entries)
    await headStore.set(id, { head: heads[heads.length - 1], count: record.entries.length })
    report.migrated.push({ id, entries: entries.length, source })
  }
  for (const id of storageIds) {
    if (!fileIds.has(id)) report.needsConfirmation.push({ id, reason: "storage record without a case file" })
  }
  if (!confirmMissingFiles) return report
  return report
}
