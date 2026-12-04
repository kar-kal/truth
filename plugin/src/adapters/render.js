// Human-readable rendering from the projection and the derivation. It is generated on
// demand and never written into the case file, so it cannot go stale.
import { summaryOf } from "../core/schema.js"

const cell = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ")

export function renderCase({ loaded, projection, evaluation }) {
  const lines = []
  lines.push("# " + loaded.id)
  lines.push("")
  lines.push("**Question:** " + loaded.header.question)
  lines.push("")
  lines.push("**Derived status:** " + evaluation.status + " (requested " + evaluation.requested + ")")
  lines.push("**Missing:** " + (evaluation.missing.length ? evaluation.missing.join("; ") : "nothing"))
  lines.push("**Content key K:** " + evaluation.K)
  lines.push("**Chain:** " + loaded.chain.state + " · " + loaded.chain.count + " entries · head " + String(loaded.chain.head).slice(0, 16) + "…")
  if (loaded.chain.brokenAt) lines.push("**Broken at row:** " + loaded.chain.brokenAt)
  lines.push("")

  const section = (title, entries) => {
    if (!entries.length) return
    lines.push("## " + title)
    lines.push("")
    for (const entry of entries) {
      lines.push("- **" + entry.id + "** · " + summaryOf(entry))
    }
    lines.push("")
  }
  section("Classification", projection.classification ? [projection.classification] : [])
  section("Hypothesis and prediction", projection.hypothesis ? [projection.hypothesis] : [])
  section("Evidence", projection.evidence)
  section("Counterexamples", projection.falsify)
  section("Replications", projection.replications)
  section("Verdicts", projection.verdicts)
  section("Peer reviews", projection.reviews)
  section("Calibrations", projection.calibrations)
  section("Consents", projection.consents)
  section("Commands", projection.commands)

  if (projection.evidence.length) {
    lines.push("## Evidence detail")
    lines.push("")
    lines.push("| id | tier | source | ref | claim | check |")
    lines.push("| --- | --- | --- | --- | --- | --- |")
    for (const entry of projection.evidence) {
      lines.push("| " + entry.id + " | " + cell(entry.tier) + " | " + cell(entry.source) + " | " + cell(entry.ref) + " | " + cell(entry.claim) + " | " + cell(entry.provenance?.check) + " |")
    }
    lines.push("")
  }
  return lines.join("\n")
}
