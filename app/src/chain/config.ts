import { createPublicClient, http, type Address } from 'viem'
import { sepolia } from 'viem/chains'
import deployments from './deployments.json'

/** Sepolia RPC. Set VITE_SEPOLIA_RPC to an Alchemy/Infura URL for production (the public node rate-limits). */
export const RPC_URL: string = import.meta.env.VITE_SEPOLIA_RPC || 'https://ethereum-sepolia-rpc.publicnode.com'
export const CHAIN = sepolia

interface Deployments {
  chainId: number
  contracts: Record<'Tournament' | 'TrapdoorFloor' | 'HiddenPath' | 'CoverDuel', { address: string; block?: number }> & {
    /** The champion's prize token (optional: the app hides "Claim your cup" until it's deployed). */
    JumbleCup?: { address: string; block?: number }
  }
}

const d = deployments as unknown as Deployments
export const ADDR = {
  tournament: d.contracts.Tournament.address as Address,
  floor: d.contracts.TrapdoorFloor.address as Address,
  path: d.contracts.HiddenPath.address as Address,
  duel: d.contracts.CoverDuel.address as Address,
  cup: (d.contracts.JumbleCup?.address ?? null) as Address | null,
}
/** Earliest block worth scanning for room events. */
export const DEPLOY_BLOCK = BigInt(
  Math.min(...[d.contracts.Tournament, d.contracts.TrapdoorFloor, d.contracts.HiddenPath, d.contracts.CoverDuel].map((c) => c.block ?? 0)),
)

export const publicClient = createPublicClient({ chain: sepolia, transport: http(RPC_URL, { batch: true, retryCount: 4 }) })

/** Seconds since epoch, chain-ish clock (deadlines are block timestamps). */
export const chainNow = () => Date.now() / 1000
