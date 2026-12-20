import { liveAdapter } from "../packages/zcash-adapter/src/index.js";
import { inspector } from "../packages/transaction-inspector/src/index.js";
import { observedTxid, publicError } from "../packages/shared/src/index.js";
try {
  const node = liveAdapter();
  const status = await node.getNetworkStatus();
  console.log(status);
  const tx = await inspector(node).inspect(process.env.ZCASH_TEST_TXID ?? observedTxid);
  if (!tx.rawHex || tx.source !== "LIVE" || !tx.size || tx.status !== "CONFIRMED" || !tx.height)
    throw new Error("Expected a mined transaction with raw bytes");
  const {
    txid,
    version,
    network,
    source,
    height,
    size,
    confirmations,
    classification,
    coinbase,
    sapling,
    orchard,
    ironwood,
  } = tx;
  console.log({
    txid,
    version,
    network,
    source,
    height,
    size,
    confirmations,
    classification,
    coinbase,
    sapling,
    orchard,
    ironwood,
  });
} catch (e) {
  const error = publicError(e);
  console.error("UNAVAILABLE", error.code, error.message);
  process.exitCode = 1;
}
