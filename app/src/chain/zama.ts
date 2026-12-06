import { ZamaSDK } from '@zama-fhe/sdk'
import { sepolia as sepoliaFhe, type FheChain } from '@zama-fhe/sdk/chains'
import { createConfig } from '@zama-fhe/sdk/viem'
import { web } from '@zama-fhe/sdk/web'
import type { Address, Hex } from 'viem'
import { RPC_URL, publicClient } from './config'
import { burnerAccount, burnerWallet } from './session'

/**
 * Zama in the browser: encrypt a move for a game contract, decrypt your own private values
 * (signed silently by the session key), and fetch KMS-signed public decryptions for reveals.
 */
let sdk: ZamaSDK | null = null
let owner: Address | null = null

function get() {
  const acct = burnerAccount()
  if (sdk && owner === acct.address) return sdk
  sdk?.dispose()
  const chain = { ...sepoliaFhe, network: RPC_URL } as const satisfies FheChain
  const config = createConfig({
    chains: [chain],
    publicClient,
    walletClient: burnerWallet(),
    // The worker file is copied to public/ (postinstall) so Vite serves it in dev and build.
    relayers: { [chain.id]: web({ offloadWorker: '/encrypt.worker.js' }) },
  })
  sdk = new ZamaSDK(config)
  owner = acct.address
  return sdk
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Retry relayer calls: it throttles (429) and says "not allowed" until the coprocessor catches up. */
async function retry<T>(fn: () => Promise<T>, tries = 12, first = 2000): Promise<T> {
  let wait = first
  let last: unknown
  for (let i = 0; i < tries; i++) {
    try {
      return await fn()
    } catch (e) {
      last = e
      const msg = String((e as Error)?.message ?? e)
      if (/NotEntitled/i.test((e as Error)?.name ?? '') && i > 4) throw e
      if (/rejected|denied/i.test(msg)) throw e
      await sleep(wait)
      wait = Math.min(8000, wait * 1.4)
    }
  }
  throw last
}

/** Starts the ~50 MB key download early (called from the lobby). */
export async function warmUp() {
  try {
    await get().relayer
  } catch (e) {
    console.warn('zama warm-up failed', e)
  }
}

export async function encryptU8(contract: Address, value: number) {
  const r = await retry(() =>
    get().encrypt({ values: [{ type: 'euint8', value: BigInt(value) }], contractAddress: contract, userAddress: burnerAccount().address }),
  )
  return { handle: r.encryptedValues[0] as Hex, proof: r.inputProof }
}

/** Two euint8 values under one input proof (Game 3: the cover to hide behind and the cover to shoot at). */
export async function encryptU8Pair(contract: Address, a: number, b: number) {
  const r = await retry(() =>
    get().encrypt({
      values: [
        { type: 'euint8', value: BigInt(a) },
        { type: 'euint8', value: BigInt(b) },
      ],
      contractAddress: contract,
      userAddress: burnerAccount().address,
    }),
  )
  return { handles: [r.encryptedValues[0] as Hex, r.encryptedValues[1] as Hex] as const, proof: r.inputProof }
}

export async function encryptBool(contract: Address, value: boolean) {
  const r = await retry(() =>
    get().encrypt({ values: [{ type: 'ebool', value }], contractAddress: contract, userAddress: burnerAccount().address }),
  )
  return { handle: r.encryptedValues[0] as Hex, proof: r.inputProof }
}

/** Decrypt values this session key has been granted (your scan, your column, your sealed move). */
export async function decryptMine(items: { handle: Hex; contract: Address }[]) {
  const r = await retry(() => get().decryption.decryptValues(items.map((i) => ({ encryptedValue: i.handle, contractAddress: i.contract }))))
  return r as Record<string, bigint | boolean | string>
}

/** KMS-signed public decryption (for a reveal and its on-chain finalize). */
export async function decryptPublic(handles: Hex[]) {
  return retry(() => get().decryption.decryptPublicValues(handles), 20)
}
