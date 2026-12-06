---
status: accepted
---

# Typed amounts are never rewritten

The amount field keeps the **Draft** exactly as typed. A draft that is ambiguous (`1,234`, more than one separator) or that would lose precision (more decimals than the token has, other than zeros) gets an inline error, produces no amount, hides any fee quote and blocks review. A single comma that can only be a decimal point (`0,5`) is read as one for parsing.

Other bridges repair the text while the person types. They disagree on what `1,234` means: LI.FI and Scroll read 1.234, Hop reads 1234. A wrong guess moves a thousand times too much or too little, so the bridge asks instead of guessing.

## Considered options

- Copy LI.FI's `formatInputAmount` unchanged: established behavior, but `1,234` silently becomes 1.234 and extra decimals are cut.
- Adapt it to reject `1,234` only: still drops the second dot in `1.2.3` and cuts nonzero decimals.

Across keeps the typed text and shows a parse error, which is the behavior followed here.
