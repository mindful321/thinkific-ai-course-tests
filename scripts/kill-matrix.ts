/**
 * Kill matrix (milestone 6). Reads MUTANTS="B1,B3,...", runs the baseline twice and then each mutant
 * on its own, and computes kill-matrix.json from reporter JSON. Not built yet: the mutant catalogue
 * needs request shapes captured in live discovery. Until then this only validates its input.
 */
const ids = (process.env.MUTANTS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const bad = ids.filter((id) => !/^[BSC]\d+$/.test(id));
if (bad.length) {
  console.error(`Invalid mutant ids: ${bad.join(', ')} (expected e.g. B1, S2, C3)`);
  process.exit(2);
}
console.error('kill-matrix: not built yet (milestone 6). No kill-matrix.json was written.');
process.exit(1);
