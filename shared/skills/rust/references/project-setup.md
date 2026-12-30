# Rust project setup - manifest, lints, profile, supply chain, CI

## Contents

- [Workspace manifest](#workspace-manifest)
- [Lint table](#lint-table)
- [Release profile](#release-profile)
- [Supply chain](#supply-chain)
- [CI](#ci)
- [Versions, features and compile time](#versions-features-and-compile-time)

## Workspace manifest

```toml
[workspace]
# Must be written in a virtual workspace: with no root package, no edition implies it.
resolver = "3"
members = ["crates/*"]

[workspace.package]
edition = "2024"
# A published library: the oldest release it supports.
rust-version = "1.99"

[workspace.dependencies]
# An internal path dependency carries a version too when its user is published.
# A member takes it as `my-core.workspace = true`; an entry no member takes is a warning.
my-core = { path = "crates/core", version = "0.1.0" }
thiserror = "2"
```

Set `publish = false` on every crate that is not published.

## Lint table

```toml
[workspace.lints.rust]
# Where one module needs unsafe: "deny" here, plus an #[expect] in that module.
unsafe_code = "forbid"
missing_docs = "warn"
unreachable_pub = "warn"

[workspace.lints.clippy]
pedantic = { level = "warn", priority = -1 }
allow_attributes_without_reason = "warn"
clone_on_ref_ptr = "warn"
undocumented_unsafe_blocks = "warn"
unnecessary_safety_comment = "warn"
map_err_ignore = "warn"
unused_result_ok = "warn"
dbg_macro = "warn"
todo = "warn"
unwrap_used = "warn"
# A published crate keeps this, and leaves pedantic's missing_errors_doc on.
exhaustive_enums = "warn"
```

Each member opts in with `[lints] workspace = true`.

With warnings denied, `missing_docs` also fires on a bin's `main.rs` and on each file in `tests/`.
`unwrap_used` fires on a test helper outside a `#[test]` function, `allow-unwrap-in-tests` or not.
So each such file opens with a `//!` line, and helpers use `expect`.

`clippy.toml`:

```toml
allow-unwrap-in-tests = true
```

Cargo's `unused_dependencies` lint is on by default. It reports only when every target that could
use the dependency is built, and it never covers dev-dependencies.

## Release profile

```toml
[profile.release]
codegen-units = 1
# "fat" where a benchmark shows it pays.
lto = "thin"
debug = "line-tables-only"
```

- Add `panic = "abort"` only where nothing relies on `catch_unwind`.
- Add `overflow-checks = true` where a wrapped integer is a wrong answer.
- `trim-paths = "object"` in a manifest or `.cargo/config.toml` stops every Cargo below 1.101 from
  reading the workspace, the MSRV job included (`feature trim-paths is required`). Write it in the
  profile only where every toolchain is 1.101+. Else set `CARGO_PROFILE_RELEASE_TRIM_PATHS=object`
  on the release build step alone.

## Supply chain

A dependency cooldown in `.cargo/config.toml` (1.100+):

```toml
[registry]
global-min-publish-age = "3 days"
```

- It acts when versions are resolved: a version already in `Cargo.lock` is not checked again.
- A version with no `pubtime` is never held back, and `cargo install` ignores the setting.
- The override for an urgent fix:
  `CARGO_RESOLVER_INCOMPATIBLE_PUBLISH_AGE=allow cargo update <crate> --precise <version>`

`cargo deny check` out of the box only WARNS on an unknown registry or git source and ALLOWS
wildcard versions. Set them in `deny.toml`, with an explicit license list that fits the project:

```toml
[sources]
unknown-registry = "deny"
unknown-git = "deny"

[bans]
wildcards = "deny"
# A path dependency with no version, in `publish = false` crates only.
allow-wildcard-paths = true

[licenses]
allow = ["MIT", "Apache-2.0", "Unicode-3.0"]
```

- Commit `Cargo.lock`, for libraries too. Use `--locked` in CI and release builds.
- `build.rs` and proc macros run on the build machine: review a new one.

## CI

| Check | Command | When |
|---|---|---|
| Format | `cargo fmt --all --check` | PR |
| Lint | `cargo clippy --workspace --all-targets --all-features --locked` | PR |
| Tests | `cargo nextest run --workspace --all-features --locked` | PR |
| Doctests | `cargo test --doc --workspace --all-features --locked` | PR, where a library exists |
| Docs | `cargo doc --workspace --all-features --no-deps --locked` | PR |
| Dependencies | `cargo deny check bans licenses sources` | PR |
| MSRV | `cargo +<msrv> check --locked -p <lib>` | published library |
| Feature sets | `cargo hack check --feature-powerset` | published library with features |
| Semver | `cargo semver-checks` | published library |
| Packaging | `cargo publish --dry-run --locked -p <crate>` | published library |
| Undefined behaviour | `cargo +nightly miri test` | crate with `unsafe` |
| Advisories | `cargo deny check advisories` | schedule, and PR as a check that is not required |
| Fuzz targets, benchmarks | `cargo fuzz run <target>`, `cargo bench` | schedule |

- A published library has the MSRV, semver and doctest steps before its first release.
- The MSRV step names only the library's packages.
- An advisory appears with no commit: as a required check it would block an unrelated PR, and
  only a schedule finds it when nothing changes.
- A `cargo-deny-action` in place of the command is pinned by commit SHA.
- Set `CARGO_BUILD_WARNINGS: deny` as workflow-level env. `--keep-going` collects all failures.
- CI names an exact toolchain, so a new release cannot break an unrelated PR.

## Versions, features and compile time

- Features are additive: a feature never removes an API.
- Before 1.0, a breaking change bumps the minor version.
- For compile time, split crates first. Keep proc-macro-heavy dependencies out of crates that are
  edited often.
