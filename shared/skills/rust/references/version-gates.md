# Rust version gates

A language or std feature is gated by the crate's `rust-version`. A Cargo setting is gated by the
toolchain that builds the workspace.

## Features

| Feature | Needs | Note |
|---|---|---|
| `[lints]` table | 1.74 | toolchain |
| `async fn` in traits | 1.75 | `rust-version` |
| MSRV-aware resolver | 1.84 | toolchain |
| Edition 2024, async closures, `AsyncFn*` | 1.85 | `rust-version` |
| `CARGO_BUILD_WARNINGS`, `build.warnings` | 1.97 | toolchain |
| `Result<T, !>` | 1.100 | `rust-version` |
| `core::mem::DropGuard`, `mem::conjure_zst` | 1.100 | `rust-version` |
| `Allocator` for `Vec` and `Box` | 1.100 | `rust-version` |
| `global-min-publish-age`, `[lints.cargo]` | 1.100 | toolchain |
| `#[optimize(size)]`, `speed`, `none` | 1.101 | `rust-version` |
| `std::sync::SyncView` | 1.101 | `rust-version` |
| `trim-paths` | 1.101 | toolchain; an older Cargo rejects the manifest |

An older Cargo only warns on `[lints.cargo]` and `global-min-publish-age`.

## Older advice

| Older advice | Now |
|---|---|
| `Infallible` as its own type | An alias of `!` since 1.100. Write `!` only where the MSRV allows it, else `Infallible` stays right |
| A hand-written cleanup struct | `DropGuard`, disarmed with `DropGuard::dismiss(guard)` |
| `async-trait` for static dispatch | Native `async fn` in traits |
| `RUSTFLAGS=-Dwarnings` | `CARGO_BUILD_WARNINGS=deny` |
| `cargo-udeps` or `cargo-machete` as a gate | Cargo's own `unused_dependencies` (not for dev-dependencies) |
| `iai-callgrind` | Renamed `gungraun` |
| No `Cargo.lock` in a library | Commit it |
| `static mut` references | Disallowed in edition 2024 |
| A safe `std::env::set_var` | `unsafe` in edition 2024 |
| A plain `extern` block | `unsafe extern` in edition 2024 |
| `#[no_mangle]` | `#[unsafe(no_mangle)]` in edition 2024 |
| `Box::leak` followed by a later free | `Box::into_raw` or `Box::into_non_null` (std docs since 1.99) |

Rows checked 2026-12-30 against <https://blog.rust-lang.org/releases/>. For a newer toolchain, read
the posts after 1.101.
