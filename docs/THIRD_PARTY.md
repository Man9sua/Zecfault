# Third-party notices

The START hover interaction takes inspiration from [Galahhad’s button on Uiverse](https://uiverse.io/Galahhad/ancient-emu-61). ZecFault uses its own character sequence and styles.

The cursor and click effects on the ASCII artwork take inspiration from [Particle Text by React Bits](https://reactbits.dev/text-animations/particle-text). ZecFault animates the individual text characters with its own implementation.

This is an independent developer project. The project license covers original Studio code. External software, specifications and examples retain their own licenses.

* The [ZIP repository](https://github.com/zcash/zips) and [ZIP-321](https://zips.z.cash/zip-0321) supply the payment request examples, including the version-zero asset data. ZIP-321 is MIT licensed.
* [librustzcash address encoding tests](https://github.com/zcash/librustzcash/blob/main/components/zcash_address/src/encoding.rs) and [Unified Address vectors](https://github.com/zcash/librustzcash/blob/main/components/zcash_address/src/kind/unified/address/test_vectors.rs) supply public encoding examples. Copyright (c) 2017-2021 The Electric Coin Company. See the [MIT license](https://github.com/zcash/librustzcash/blob/main/LICENSE-MIT).
* [Zcash test vectors](https://github.com/zcash/zcash-test-vectors) carry Copyright (c) 2018-2021 The Electric Coin Company. See the [MIT license](https://github.com/zcash/zcash-test-vectors/blob/master/LICENSE-MIT). The permission notice and disclaimer in [LICENSE](../LICENSE) also apply to MIT-licensed examples under their respective copyright holders.
* [@elemental-zcash/zaddr_wasm_parser](https://www.npmjs.com/package/@elemental-zcash/zaddr_wasm_parser) wraps Rust zcash_address via wasm-bindgen, published under MIT or Apache-2.0. The project loads the supplied JavaScript bindings and WebAssembly module unchanged.
* The application uses React, React DOM, React Router, TanStack Query, Tailwind CSS, Vite, qrcode, Fastify, Fastify plugins, fastify-type-provider-zod, Zod and Commander. Development tooling includes TypeScript, tsx, Vitest, Playwright, Biome and concurrently. Exact package versions, resolved dependencies, integrity values and declared license metadata are in [package-lock.json](../package-lock.json). Preserve dependency notices when distributing built software or images.
* Public RPC checks used [Tatum](https://docs.tatum.io/reference/rpc-zcash). Research also used [Zcash Devtool](https://github.com/zcash/zcash-devtool), the [lightwallet protocol](https://github.com/zcash/lightwallet-protocol) and the public Testnet service at testnet.zec.rocks. These services and tools are independent of Studio.
* Fontsource supplies local variable fonts licensed under the SIL Open Font License 1.1. The production build includes notices for [Space Grotesk](../apps/web/public/fonts/space-grotesk-LICENSE.txt), [Geist](../apps/web/public/fonts/geist-LICENSE.txt) and [JetBrains Mono](../apps/web/public/fonts/jetbrains-mono-LICENSE.txt).

* The [GitHub mark](https://github.com/primer/octicons/blob/main/icons/mark-github-24.svg) from Primer Octicons links to the project. Copyright (c) 2026 GitHub Inc. The icon is provided under the [MIT license](https://github.com/primer/octicons/blob/main/LICENSE). GitHub retains its trademarks.
* [@noble/hashes](https://github.com/paulmillr/noble-hashes) supplies SHA-256 configuration identifiers in both runtimes. Copyright (c) 2022 Paul Miller. The MIT permission notice and disclaimer in [LICENSE](../LICENSE) apply to these MIT-licensed components.
