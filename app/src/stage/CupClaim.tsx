import { useEffect, useState } from 'react'
import type { Hex } from 'viem'
import { jumbleCupAbi } from '../chain/abi'
import { ADDR, publicClient } from '../chain/config'
import { txUrl, useLedger } from '../chain/ledger'
import { burnerAccount } from '../chain/session'
import { send } from '../chain/tx'
import { decryptMine } from '../chain/zama'

const ZERO = `0x${'0'.repeat(64)}`
const POLL_MS = 4000
const POLL_TRIES = 60

type Step =
  | { k: 'hidden' }
  | { k: 'ready' }
  | { k: 'claiming' }
  | { k: 'reading'; tx?: Hex }
  | { k: 'owned' }
  | { k: 'shown'; total: bigint; tx?: Hex }
  | { k: 'error'; msg: string; retry: 'claim' | 'read' }

/**
 * "Claim your cup": the champion of an online room mints a secret prize from JumbleCup, an
 * OpenZeppelin ERC7984 confidential token. The contract draws the amount with encrypted randomness
 * and only the champion can decrypt it, so the number appears on this screen and nowhere else.
 * Renders nothing unless a JumbleCup address is configured and the contract says this game wallet
 * won this room (the reveal can play before the final finalize lands, so it keeps asking for a while).
 */
export function CupClaim() {
  const roomId = useLedger((s) => s.roomId)
  const [step, setStep] = useState<Step>({ k: 'hidden' })
  const cup = ADDR.cup

  useEffect(() => {
    if (!cup || roomId === null) return
    let me: `0x${string}`
    try {
      me = burnerAccount().address
    } catch {
      return
    }
    let stop = false
    let tries = 0
    const look = async () => {
      if (stop) return
      try {
        const [can, claimed] = await Promise.all([
          publicClient.readContract({ address: cup, abi: jumbleCupAbi, functionName: 'canClaim', args: [roomId, me] }),
          publicClient.readContract({ address: cup, abi: jumbleCupAbi, functionName: 'claimed', args: [roomId] }),
        ])
        if (stop) return
        if (can) return setStep({ k: 'ready' })
        if (claimed) {
          // Claimed already (a reload, another tab): offer to show the balance if it's ours.
          const bal = await publicClient.readContract({ address: cup, abi: jumbleCupAbi, functionName: 'confidentialBalanceOf', args: [me] })
          if (!stop && bal !== ZERO) setStep({ k: 'owned' })
          return
        }
      } catch {
        // a flaky RPC read: try again on the next tick
      }
      if (++tries < POLL_TRIES) setTimeout(look, POLL_MS)
    }
    void look()
    return () => {
      stop = true
    }
  }, [cup, roomId])

  if (!cup || roomId === null || step.k === 'hidden') return null

  const read = async (tx?: Hex) => {
    setStep({ k: 'reading', tx })
    try {
      const me = burnerAccount().address
      const handle = (await publicClient.readContract({
        address: cup,
        abi: jumbleCupAbi,
        functionName: 'confidentialBalanceOf',
        args: [me],
      })) as Hex
      const clear = await decryptMine([{ handle, contract: cup }])
      setStep({ k: 'shown', total: BigInt(clear[handle] as bigint), tx })
    } catch (e) {
      setStep({ k: 'error', msg: (e as Error)?.message ?? 'Could not decrypt your cups.', retry: 'read' })
    }
  }

  const claim = async () => {
    setStep({ k: 'claiming' })
    try {
      const rc = await send({ address: cup, abi: jumbleCupAbi, functionName: 'claimCup', args: [roomId] })
      await read(rc.transactionHash)
    } catch (e) {
      setStep({ k: 'error', msg: (e as Error)?.message ?? 'The claim failed.', retry: 'claim' })
    }
  }

  return (
    <div className="cup-claim" aria-live="polite">
      {step.k === 'ready' && (
        <>
          <button className="cta" onClick={claim}>
            Claim your cup
          </button>
          <span className="cup-note">A secret prize, encrypted on-chain. Only you will see how many.</span>
        </>
      )}
      {step.k === 'claiming' && <span className="cup-note">Minting your cup on Sepolia…</span>}
      {step.k === 'reading' && <span className="cup-note">Decrypting your prize. Only your key can open it…</span>}
      {step.k === 'owned' && (
        <button className="cta ghost" onClick={() => read()}>
          Reveal my cups
        </button>
      )}
      {step.k === 'shown' && (
        <>
          <span className="cup-total">
            <b>{step.total.toString()}</b> CUP
          </span>
          <span className="cup-note">
            Only you can read this number: on-chain it stays encrypted.
            {step.tx && (
              <>
                {' '}
                <a href={txUrl(step.tx)} target="_blank" rel="noopener noreferrer">
                  See the claim
                </a>
              </>
            )}
          </span>
        </>
      )}
      {step.k === 'error' && (
        <>
          <button className="cta ghost" onClick={step.retry === 'claim' ? claim : () => read()}>
            {step.retry === 'claim' ? 'Try the claim again' : 'Try decrypting again'}
          </button>
          <span className="cup-note net-error">{step.msg}</span>
        </>
      )}
    </div>
  )
}
