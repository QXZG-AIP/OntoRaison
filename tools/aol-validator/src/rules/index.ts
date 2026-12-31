/**
 * Semantic validation rule modules.
 *
 * Importing this module triggers registration of every rule via the
 * `register()` side effect. Port of the trigger style in
 * $PY/src/aol_validator/rules/__init__.py:7-16 (import order preserved;
 * Python's `metrics` is only pulled in through this package init, not
 * __init__.py's submodule list).
 */

// Registration order must match rules/__init__.py:7-16 (Python inserts
// binding_crossref, binding_intra, cardinality, cross_reference, individuals,
// metrics, naming, relationships_, type_consistency) — findings are emitted in this
// order with no downstream sort (M6/M10). Tasks 8/9 mounted their binding
// modules BEFORE ./cardinality.js below, in Python's order: first
// ./bindingCrossref.js (Task 9), then ./bindingIntra.js (Task 8).
import './bindingCrossref.js';
import './bindingIntra.js';
import './cardinality.js';
import './crossReference.js';
import './individuals.js';
import './metrics.js';
import './naming.js';
import './relationships.js';
import './typeConsistency.js';
