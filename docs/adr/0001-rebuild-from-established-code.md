---
status: accepted
---

# Rebuild from established code

Pull requests #42, #44, #45, #46 and #47 were closed and rebuilt from `main`. Most of their code had been written from scratch where an installed library or an established project already did the job, and several source links pointed at code that was never used.

Each part of the bridge now comes from one of three places, in this order: a library the project already installs, used as documented. Code copied or adapted from an established project at a fixed commit, with a comment naming what was taken. Our own code, only where nothing fits, kept small and listed in `docs/donors.md` with the searches that found nothing.

## Consequences

A source link on code that does not come from that source is a defect. A reviewer opens every link and compares it with the code.
