# Generate read panels from an ordinary DSH plugin

English | [中文](README.zh.md)

## Run

Build the [Native host](../../README.md) first, then run the following commands from the fork root. During initial setup, the Typert generator compiles the [ordinary service](src/index.ts) and PluginManager installs its bundle offline and enables its Loader entry. An empty reads-demo profile also receives a layout with two independent placements.

```sh
pnpm run semantic:shipping
NATIVE_PORT=5213 pnpm run semantic:lab
```

Open `http://localhost:5213/semantic/studio/`, pair as instructed and select 配送方案对比. In NSH connect to port 5213 and open 运费试算. Enter 3 kg, choose expedited shipping without insurance and run the read. Expect 20 yuan, one day and four charges. Standard shipping with insurance should give 16 yuan and three days. The example uses local tariffs and makes no carrier requests.

Choose `llm/listConfigurableProviders` in the all-views layout or the NSH sidebar to read the existing DSH provider directory through the same path. This makes no model requests. Results belong to the current placement. Run the read again after changing the input.

## Integration and authorization

The host selects global reads with repeated `--semantic-read 'package#namespace/method'` arguments. Ordinary plugins export their generated `./typert` artifact and need no renderer or Semantic resource declaration. The host reuses Typert Loader, RemoteAccess and Gateway. Optional author hints and third-party enhancements still apply.

The option grants invocation to paired interactive Studio and NSH connections. Types cannot establish freedom from side effects. Select only reviewed reads whose entire response is appropriate for that audience. Keep writes, credentials and private configuration out of this option. It adds no methods to Agent tools, preview, board, the regular paired workspace or mobile reader.

Direct unary methods need strict JSON input and output contracts. Automatic forms support closed objects with strings, numbers, integers, booleans and enums. Clients leave unsupported inputs unavailable. Grant withdrawal or dependency removal invalidates existing references. The local launch arguments determine the policy. Layouts store no input values, results or connection references.

## Verification

Run `pnpm run test:generated` for generation, lifecycle, strict input checks, grants, in-flight withdrawal and cold startup. On macOS run `pnpm run test:generated:macos` for native controls, duplication and the built-in directory. The business code lives in [src/index.ts](src/index.ts). [build.mjs](build.mjs) and [prepare.mjs](prepare.mjs) are development and demo tooling excluded from the business package.
