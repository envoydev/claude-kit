---
name: rust
description: "Load before writing or editing any .rs file or Cargo.toml, clippy.toml or deny.toml, and for Rust CI, MSRV, crate publishing, Tokio async or unsafe code."
user-invocable: false
---

# Rust - the decisions that go wrong in production code

A project's own config and documented style outrank this skill. Baseline: edition 2024, an
explicit `rust-version`, the project's toolchain. Releases come every six weeks, so read
`rustc --version` and the crate's `rust-version` before relying on a feature.

## When to use

- Writing, reviewing or porting Rust: a library's public API, a binary, a workspace.
- Covers the MSRV, lint levels, error types, design picks, Tokio, `unsafe`, tests and the closing
  checks.
- For a crate's API, version or flags, use the documentation tools, not recall.

## MSRV

- An application or an internal crate: `rust-version` is the toolchain it builds with.
- A published library: the oldest release it really supports, N-2 or older, tested in CI on that
  version. A newer value locks out every user on an older toolchain. The newest release is not the
  answer just because it is the one installed.
- The declared value gates the code: below 1.100, no `Result<T, !>` and no `DropGuard`.
- Clippy's `incompatible_msrv` reports a too-new std API but NOT too-new syntax: `Result<T, !>`
  under `rust-version = "1.99"` passes clippy clean. Only a build on that toolchain proves it:
  `cargo +<msrv> check --locked`.
- `cargo +<version>`, or a `rust-toolchain.toml` that names a version, makes rustup install that
  toolchain without asking. Look at `rustup toolchain list` first. On the user's machine, name an
  install in the close, or leave that leg to CI.

Before relying on a feature newer than the MSRV, or following older advice, read
`references/version-gates.md`.

## Lints

Before creating or changing a manifest, a lint table, CI, `deny.toml` or a release, read
`references/project-setup.md`.

- Never set clippy's `all` group to `warn`. It is on already, and the line turns the
  deny-by-default `correctness` lints into warnings: `x == x` then passes `cargo clippy` with
  exit 0. Add `pedantic` and picked restriction lints only.
- Levels live in `[workspace.lints]`. Every member needs `[lints] workspace = true` (Cargo warns
  `missing_lints_inheritance` when it is absent).
- Override with `#[expect(lint, reason = "..")]`, never a bare `#[allow]`: an expectation that
  stops applying warns.
- Never `#![deny(warnings)]` in source (a compiler update breaks the build) and never
  `RUSTFLAGS=-Dwarnings` (it invalidates the build cache). Use `CARGO_BUILD_WARNINGS=deny`
  (1.97+): it gates rustc, clippy, rustdoc and Cargo's own lints. Below 1.97:
  `cargo clippy -- -D warnings` and `RUSTDOCFLAGS=-Dwarnings`.

## Public API

- Every public error enum is `#[non_exhaustive]`. In a published crate turn on clippy's
  `exhaustive_enums`, so each public enum is marked or carries an `#[expect]` that says why its
  set is closed.
- Libraries: a small typed error per module or operation (`thiserror` 2). A widely used public
  crate: a struct with a private kind and accessors. Never `anyhow::Error` or `Box<dyn Error>` in
  a library's public API. Binaries: `anyhow` with `.context(..)` at each layer.
- Panic is for bugs, `Result` for expected failures. `expect("why this cannot fail")` on a proven
  invariant, never a bare `unwrap` outside tests.
- A third-party type in a public signature ties your semver to theirs: expose it only on purpose.
  No `Arc`, `Box` or `RefCell` in public signatures without a need.
- A type that holds a secret has a hand-written redacting `Debug` and a test for it. Every other
  public type derives `Debug`.

## Design picks

- Concrete type, then generics, then `dyn`. A C# interface or DI container does not become
  `Arc<dyn Trait>` everywhere. A closed set is an enum with data, not a trait.
- Ported code drops `Manager`, `Service`, `Factory`, `get_x()` and static-only utility types: name
  the thing, use `Builder`, `x()` and free functions. `Deref` is for smart pointers, never for
  inheritance.
- At a boundary, a newtype with a validating constructor and a private field. Typestate where call
  order matters.
- `.clone()` or `Rc<RefCell<_>>` to quiet the borrow checker means ownership is unclear:
  restructure, use indices into a `Vec`, or an owner task with messages. Write `Arc::clone(&x)`.

## Async (Tokio)

- Plain data takes a `std::sync::Mutex`, its guard dropped before `.await`. `tokio::sync::Mutex`
  only when the guard must span an `.await` (a connection), where an owner task with a channel is
  often better.
- Any `.await` can be the last line that runs, since cancelling drops the future.
- In `loop { select! { .. } }`, each branch is cancel-safe or is a future pinned outside the loop:

  | In a `select!` branch | Calls |
  |---|---|
  | Cancel-safe | channel `recv`, `changed`, `accept`, `read`, `write`, `StreamExt::next` |
  | Loses data | `read_exact`, `read_to_end`, `read_to_string`, `write_all` |
  | Loses its queue place | `Mutex::lock`, `RwLock::read`/`write`, `Semaphore::acquire`, `Notify::notified` |

- Blocking I/O goes to `spawn_blocking` (it cannot be cancelled and holds up runtime shutdown),
  CPU work to `rayon` or a thread pool.
- No detached `tokio::spawn`: `JoinSet`, or `TaskTracker` with a `CancellationToken`. Channels are
  bounded.
- `async fn` in a trait works for static dispatch and is still not dyn-compatible on 1.101. In a
  public trait write `-> impl Future<Output = T> + Send`. For `dyn`, use `async-trait`, which
  allocates per call.

## Unsafe

- `unsafe_code = "forbid"` in every crate that needs none.
- Else: one small module behind a safe API, one operation per block, a `// SAFETY:` comment naming
  the invariant, and `# Safety` docs on each `unsafe fn`.
- `unsafe fn` means misuse can cause undefined behaviour, never 'dangerous'.
- A crate with `unsafe` gets a Miri CI job (`cargo +nightly miri test`). `cargo +nightly` installs
  nightly without asking, so run Miri locally only when `rustup toolchain list` already shows
  nightly. Else CI runs it and the close says `NOT RUN`.
- Miri does not run arbitrary C code, so keep the logic around an FFI call testable without it.

## Tests and performance

- nextest runs no doctests, so `cargo test --doc` is its own step.
- proptest for round-trips and parsers, `cargo-fuzz` (nightly, scheduled) for untrusted input,
  insta for large output.
- Measure a release build with a profiler before tuning a profile, an allocator or
  `#[inline(always)]`.

## Prove it

Before any done word on a Rust change, run these with `CARGO_BUILD_WARNINGS=deny`, and `--locked`
on each command that takes it:

- `cargo fmt --all --check`
- `cargo clippy --workspace --all-targets --all-features`
- the tests, plus the doctests
- `cargo doc --workspace --all-features --no-deps`
- for a published library, the MSRV check
- for `unsafe`, Miri

Quote each result line in the close. A check that did not run, Miri included, is named `NOT RUN`
with the reason.
