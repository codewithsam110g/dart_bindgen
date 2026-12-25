# Summary: audit `05-closing-01ceeb2`

- **Audit:** of the 26 fixed rows, 16 are fixed and 10 fixed for the reported input but not for a variation of it; 10 new
  findings (0 critical, 0 high, 5 medium, 5 low); recommendation: ship after named fixes.
- **Verification:** all 10 are real (4 agreed, 6 agreed with a qualification). As verified: 3 medium, 7 low. `CL5-001` and
  `CL5-008` reach further than the audit says, `CL5-005` also on Linux with Node 22.
- **The medium ones:** `CL5-001` (a renamed overload hides another export of the same Dart name), `CL5-002` (a barrel loses a
  constant whose name an overload would have had), `CL5-005` (`-w` misses a removed linked folder under a symlinked root).
- **Real packages:** none of the 26 shows any of them.
- **Fix set, agreed with the user on 2026-12-25:** all 10, in HG-12, before `2.0.0`. No further outside audit: the planner
  checks each row, with variations of its own, and CI checks Linux with Node 22.
