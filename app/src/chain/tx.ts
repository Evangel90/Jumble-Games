import { BaseError, ContractFunctionRevertedError, type Abi, type Address } from 'viem'
import { CHAIN, publicClient } from './config'
import { burnerAccount, burnerWallet, friendly, useSession } from './session'

/**
 * Every game transaction goes through here: simulate first (so a revert shows its reason
 * before any gas is spent), send from the session key with explicit EIP-1559 fees, wait for
 * the receipt.
 */
export interface SendArgs {
  address: Address
  abi: Abi | readonly unknown[]
  functionName: string
  args?: readonly unknown[]
}

export class TxError extends Error {
  reason: string | null
  constructor(message: string, reason: string | null) {
    super(message)
    this.reason = reason
  }
}

function revertName(e: unknown): string | null {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError)
    if (r instanceof ContractFunctionRevertedError) return r.data?.errorName ?? r.reason ?? null
  }
  return null
}

export async function send({ address, abi, functionName, args = [] }: SendArgs) {
  const account = burnerAccount()
  try {
    const sim = await publicClient.simulateContract({ account, address, abi: abi as Abi, functionName, args } as never)
    const gas = await publicClient.estimateContractGas({ account, address, abi: abi as Abi, functionName, args } as never)
    const fees = await publicClient.estimateFeesPerGas()
    const hash = await burnerWallet().writeContract({
      ...(sim as { request: object }).request,
      account,
      chain: CHAIN,
      // Generous on purpose: if another player's move lands first, this one becomes the move that
      // resolves the round (several times the estimate). Unused gas isn't charged.
      gas: gas * 2n + 3_000_000n > 15_000_000n ? 15_000_000n : gas * 2n + 3_000_000n,
      maxFeePerGas: fees.maxFeePerGas! * 2n,
      maxPriorityFeePerGas: fees.maxPriorityFeePerGas,
    } as never)
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000 })
    void useSession.getState().refresh()
    if (receipt.status !== 'success') {
      // Mined but reverted (usually a race another browser won): replay it to learn why.
      let reason: string | null = null
      try {
        await publicClient.simulateContract({ account, address, abi: abi as Abi, functionName, args } as never)
      } catch (e) {
        reason = revertName(e)
      }
      throw new TxError(reason ? `Rejected by the contract: ${reason}` : 'The transaction reverted.', reason)
    }
    return receipt
  } catch (e) {
    if (e instanceof TxError) throw e
    const reason = revertName(e)
    throw new TxError(reason ? `Rejected by the contract: ${reason}` : friendly(e), reason)
  }
}

/** Send, but treat "someone else already did it" reverts as success (finalize / advance races). */
export async function sendIdempotent(a: SendArgs, benign: string[]) {
  try {
    return await send(a)
  } catch (e) {
    if (e instanceof TxError && e.reason && benign.includes(e.reason)) return null
    throw e
  }
}
