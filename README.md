# Fastest Phone Normalizer

A make.fun competition entry that normalizes international phone numbers to
canonical E.164 form (`+<country><national number>`) in a single pass over the
input bytes — no regex, no intermediate strings. Invalid or unparseable numbers
are emitted as `INVALID`.

## Usage

```sh
node main.ts
```

The runner reads every `*.in` file from `MAKEFUN_INPUT_DIR` (default `/input`)
and writes the corresponding `*.out` file to `MAKEFUN_OUTPUT_DIR` (default
`/output`). The core logic lives in `impl.mjs` (`normalize()` + `run()`).

## License

MIT — see [LICENSE](LICENSE).
