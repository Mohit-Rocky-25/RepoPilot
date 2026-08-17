# Bidirectional Call Graph Traversal & Blast-Radius Calculation

Algorithmic specification for traversing codebase dependency networks and evaluating change impact blast radiuses in RepoPilot.

## 1. Graph Representation

The repository call graph is modeled as a directed multigraph $G = (V, E)$:
- $V$: Nodes representing functions, classes, and exported modules.
- $E$: Edges representing invocations, instantiations, inheritance, and type references.

## 2. Traversal & Impact Evaluation

- **Forward Propagation (Downstream Dependencies):** Computes all execution paths affected by a mutation in node $v_0$.
- **Backward Propagation (Callers / Invocations):** Discovers all call sites requiring regression verification when an interface signature changes.
- **Cycle Detection:** Tarjan's Strongly Connected Components (SCC) algorithm detects recursion loops and circular module imports.
