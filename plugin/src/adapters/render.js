// adapters/render.js — the readable view below the canonical JSON (AD-1). Formatting
// only: no derivation, no I/O beyond what is handed in.
import { contentDigest } from "../core/entries.js"
import { currentK } from "../core/derive.js"

export function renderCaseView(record, derived) {
  const out = []
  out.push("# " + record.id)
  out.push("")
  out.push("Question: " + record.question)
  out.push("Opened: " + record.createdAt)
  if (derived) out.push("Derived status: " + derived.status + (derived.cappedByChain ? " (capped by chain state)" : ""))
  out.push("Content key K: " + currentK(record.entries))
  const by = (kind) => (record.entries ?? []).filter((e) => e.kind === kind)
  const ev = by("evidence")
  if (ev.length) {
    out.push("", "## Evidence")
    for (const e of ev) {
      const tail = [e.accessedAt ? "accessed=" + e.accessedAt : "", e.version ? "version=" + e.version : ""].filter(Boolean).join(" ")
      out.push("- " + e.id + " [" + (e.provenance?.check ?? "?") + "] " + e.source + ": " + e.ref + " — " + e.claim + (tail ? " · " + tail : ""))
    }
  }
  const cx = by("falsify")
  if (cx.length) {
    out.push("", "## Counterexamples")
    for (const x of cx) out.push("- " + x.id + " " + x.outcome + (x.resolves ? " resolves " + x.resolves : "") + " — " + x.counterexample)
  }
  const hyps = by("hypothesis")
  if (hyps.length) {
    const h = hyps[hyps.length - 1]
    out.push("", "## Hypothesis (current)", "", "- " + h.hypothesis, "- Prediction: " + h.prediction)
    if (h.testDesign) out.push("- Test design: " + h.testDesign)
  }
  const verdicts = by("verdict")
  if (verdicts.length) {
    const v = verdicts[verdicts.length - 1]
    out.push("", "## Verdict (current)", "", "- " + v.claim, "- Confidence: " + v.confidence + ", requested: " + v.status, "- Falsification: " + v.falsificationTest)
  }
  const reps = by("replication")
  if (reps.length) {
    out.push("", "## Replications")
    for (const r of reps) out.push("- " + r.id + (r.independent === false ? " (not independent)" : "") + " — " + r.method + ": " + r.result)
  }
  const reviews = by("review")
  if (reviews.length) {
    out.push("", "## Peer reviews")
    for (const r of reviews) {
      const k = String(r.reviewedKey ?? "").slice(0, 10) + "…"
      out.push("- " + r.id + " " + r.reviewer + ": " + r.verdict + (r.partial ? " (partial)" : "") + " on K=" + k + (r.replication ? ", replication " + r.replication.outcome : ""))
    }
  }
  const commands = by("command")
  if (commands.length) {
    out.push("", "## Commands")
    for (const c of commands) out.push("- " + c.id + " " + c.command + (c.waivedIds?.length ? " waived " + c.waivedIds.join(", ") : ""))
  }
  out.push("", "## Entry digests")
  for (const e of record.entries ?? []) out.push("- " + (e.id ?? "–") + " " + contentDigest(e).slice(0, 12))
  return out.filter((l) => l !== undefined).join("\n") + "\n"
}
