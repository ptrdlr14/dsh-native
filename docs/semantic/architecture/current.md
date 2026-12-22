# Current system

English | [中文](current.zh.md)

The [visual map](architecture.html) compares four views. The source snapshot is [indexed separately](../evidence/modules.json). All relative paths below start at apps/native.

1. main.mjs imports profile and presenters, which load TypeScript via bridge.mjs before the main guard runs. The sibling entry constructs the root and attaches business services and Native UI.
2. semantic/index.mjs installs RemoteAccess, commands, semantic registry, domain contributions, layout storage, approval and the Agent composer on the same Context. Their installation is imperative and separate from the YAML roster.
3. main.mjs:87–102 adds HTTP upgrade handling, view plugins and fixed examples through the development server. Building the static assets does not run that service.
4. Legacy Native UI reads domain services directly and emits mounting operations. The semantic clients resolve descriptors and maintain their own presentation. They share the business root and can disagree about state if projections differ.

## Data and authority

The example domain store and layouts survive a restart. Active Agent threads and browser selections do not. Profile settings, the composition writer, application pairing and connection refs have different owners. Never use a displayed title or an array index as a durable identity. See [the boundary review](../audit/05-runtime-boundaries.md).
