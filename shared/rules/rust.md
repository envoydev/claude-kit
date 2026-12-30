---
paths: ["**/*.rs", "**/Cargo.toml", "**/clippy.toml", "**/deny.toml", "**/rust-toolchain.toml", "**/.cargo/config.toml"]
---

Editing Rust or its Cargo setup - load `rust`: the FIRST action after this rule attaches is that Skill call, before
the NEXT edit lands (a path-scoped rule attaches ON the touch, so it can never precede its own trigger). In a new
crate, load it before the first file is written: a run wrote its whole first draft and loaded the skill after it
(2026-12-30). Name the skill you loaded, or say it was already in context - the receipt is what makes the load happen.
A compaction ends the already-in-context skip. Conventions are the source of truth, not recall.

Skip one-line tweaks.
