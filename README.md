# DSH Native

English | [中文](README.zh.md)

This independent development fork of [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) adds a [Web workspace](apps/native/README.md) and an [NSH macOS client](apps/nsh/README.md). They share one Cordis root per host. Each client manages its own layouts and selections. The project is experimental and intended for trusted local development.

**[Download the macOS disk image](https://github.com/ptrdlr14/dsh-native/actions/workflows/nsh-macos.yml)** · Apple Silicon, macOS 14+. Open a successful run and download `Cordis-Desktop-DMG`. Extract the artifact and drag Cordis Desktop from the DMG into Applications. This ad hoc signed client requires a separate local host. See [installation and signed OTA updates](apps/nsh/README.md).

## Try a composition

With Node.js ^24.22.3 or >=26.13.1 and pnpm 11.28.5, run these commands from a Git checkout.

```sh
pnpm install --frozen-lockfile
pnpm run build:artifacts
pnpm run research:hybrid --studio
```

Open the printed Studio URL. The [walkthrough](docs/semantic/migration/unified.md) connects product selection to shipping quotes without model credentials. On macOS with NSH 0.10.1, run `pnpm native:nsh` in a second terminal and select the same local port. Run `pnpm native` for the regular host. The instructions below describe the upstream project.

## Upstream project

DeepSeek Harness (`dsh`) is an open-source agent harness developed by [DeepSeek AI](https://deepseek.com).

It is built on an **everything-is-a-plugin** architecture and powered by [Cordis](https://github.com/cordiverse/cordis), whose design is described in [_A Programming Paradigm for Spatiotemporal Composability_](https://arxiv.org/abs/2608.25512).

Documentation: [https://deepseek-harness.github.io/deepseek-harness/](https://deepseek-harness.github.io/deepseek-harness/)

## Developer preview

DeepSeek Harness is in _developer preview_ and iterating rapidly. **THERE WILL BE COMPATIBILITY-BREAKING CHANGES.**

Review the [safety notice](SAFETY.md) before running the project.

## Run

### Run from `npm`

Install `Node.js`, then run:

```sh
npx @deepseek-ai/dsh web
```

The command starts the Web UI at `http://127.0.0.1:3080` by default and opens it in the default browser for a local launch. An SSH launch only prints the host URL because the SSH client or editor owns the local forwarded address. Pass `--no-open` to run the server without opening a browser. See [Web UI guide](docs/user/guide/index.md).

### Run from source

To run from a repository checkout:

```sh
git clone https://github.com/deepseek-ai/deepseek-harness.git
cd deepseek-harness
pnpm install
pnpm run build
pnpm dsh web
```

`pnpm run build` prepares the repository artifacts. `pnpm dsh web` uses those built artifacts without rebuilding.

## Community and support

- Submit feedback or bug reports through [GitHub Discussions](https://github.com/deepseek-ai/deepseek-harness/discussions).
- Add the [`dsh-plugin`](https://github.com/topics/dsh-plugin) topic to your plugin repository for discoverability.
- Join <a href="https://discord.gg/4MrtZUhpxg">DeepSeek Harness Discord community</a>.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

Start with the [development guide](docs/development.md) and [architecture documentation](docs/architecture.md).

`pnpm run dev:web` builds, serves, and rebuilds client bundles on source edits in one terminal, and `make help` lists the matching Make targets for Web and Desktop; the guide's application commands section owns the full table.

For agents, follow [AGENTS.md](AGENTS.md).

## Citation

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```

## License

[MIT](LICENSE)

Third-party dependencies and their licenses are disclosed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
